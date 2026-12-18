"""Barge-in engine, transcript guard and TTFA observer (Pipecat adapters).

Pipeline placement:
    transport.input -> PrivacyWakeWordGate -> STT -> TranscriptGuard
      -> user_aggregator -> LLM -> TTS -> OutputController -> transport.output
LatencyObserver is attached to the PipelineWorker (sees every frame hop).
"""

from __future__ import annotations

import re
import time
from typing import Any, Awaitable, Callable

from loguru import logger
from pipecat.frames.frames import (
    BotStartedSpeakingFrame,
    BotStoppedSpeakingFrame,
    Frame,
    InterimTranscriptionFrame,
    InterruptionFrame,
    LLMContextFrame,
    LLMMessagesAppendFrame,
    OutputAudioRawFrame,
    OutputTransportMessageUrgentFrame,
    TranscriptionFrame,
    TTSAudioRawFrame,
    TTSSpeakFrame,
    TTSUpdateSettingsFrame,
    UserStartedSpeakingFrame,
    UserStoppedSpeakingFrame,
    VADUserStartedSpeakingFrame,
)
from pipecat.observers.base_observer import BaseObserver, FramePushed
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
from pipecat.turns.user_start import BaseUserTurnStartStrategy
from pipecat.utils.text.word_count import count_spoken_words

import config
from core import events
from core.session import VoiceSession
from core.lang_detect import detect_language_evidence, detect_reply_language, reply_directive
from core.text_utils import (
    is_filler_only,
    is_meaningful_transcript,
    is_sleep_intent,
    is_wake_only,
    strip_wake_prefix,
)
from hooks import stem_sidecar
from language_router import needs_socket_switch, resolve_tts_language

_DIRECTIVE_RE = re.compile(r"(?:\s*\[(?:Reply language|Tutor mode):[^\]]*\])+\s*$")


def lang_str(lang: Any) -> str | None:
    if lang is None:
        return None
    return str(getattr(lang, "value", lang))


class TranscriptGuard(FrameProcessor):
    """Filters noise transcripts, catches sleep intent, fires the isolated sidecar."""

    def __init__(
        self,
        session: VoiceSession,
        *,
        go_to_sleep: Callable[[str], Awaitable[None]],
        update_keyterms: Callable[[list[str]], Awaitable[list[str]]],
        tts_voice_for_lang: Callable[[str], str | None] | None = None,
        brain: "stem_sidecar.StemBrainBridge | None" = None,
        **kwargs,
    ):
        super().__init__(**kwargs)
        self.session = session
        self.brain = brain or stem_sidecar.StemBrainBridge(session)
        self._go_to_sleep = go_to_sleep
        self._update_keyterms = update_keyterms
        self._tts_voice_for_lang = tts_voice_for_lang
        self._tts_lang = config.TTS_LANGUAGE
        self._last_epoch_seen = -1
        self.dropped_noise_transcripts = 0
        self.voice_blocked_transcripts = 0

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)

        if isinstance(frame, InterimTranscriptionFrame):
            if is_meaningful_transcript(frame.text):
                await self.session.on_partial_transcript(frame.text)
                await self.push_frame(frame, direction)
            return

        if isinstance(frame, TranscriptionFrame):
            await self._handle_final(frame, direction)
            return

        await self.push_frame(frame, direction)

    async def _handle_final(self, frame: TranscriptionFrame, direction: FrameDirection) -> None:
        raw = frame.text or ""
        # Voice Lock first: a bystander must not be able to ask OR to say "bye Edi".
        if not await self._speaker_allowed(raw):
            return
        # Sleep intent is checked before stripping ("bye Edi" must still match).
        if is_sleep_intent(raw):
            logger.info(f"sleep intent: {raw!r}")
            await self._go_to_sleep("sleep_intent")
            return
        # "Edi" said again mid-session ("I ID", "Eddie") is not a question.
        if is_wake_only(raw):
            return self._drop(raw, "wake word only")
        text = strip_wake_prefix(raw).strip()
        frame.text = text
        if not is_meaningful_transcript(text):
            return self._drop(raw, "noise/punctuation")
        # Backchannels ("haan", "hello", "achha") while the tutor is answering
        # must not cancel the answer or pollute the conversation.
        if self.session.busy and is_filler_only(text):
            return self._drop(raw, "backchannel while busy")

        stt_lang = lang_str(frame.language)
        # Fragments with no language evidence ("Ohm's law.", "Okay.") keep the
        # conversation's language instead of flipping to English.
        reply_lang = detect_reply_language(text, stt_lang, prior=self.session.detected_language)
        logger.info(f"final: {text!r} stt_lang={stt_lang} -> reply_lang={reply_lang}")
        await self.session.on_final_transcript(text, reply_lang)
        # Person 2 mode commands ("analogy mode", "socratic on") apply BEFORE the
        # LLM runs, so this very answer already uses the new teaching style.
        mode_ev = self.brain.apply_mode_command(self.session.turn_id, text)
        if mode_ev is not None:
            logger.info(f"teaching mode -> {mode_ev['personality']} socratic={mode_ev['socratic']}")
            await self.session.emit(mode_ev)
        await self._route_tts_language(reply_lang, text)

        # Pre-LLM sub-30 ms Syllabus Guardrail short-circuit
        guard_res = await self.brain.evaluate_guardrail(text, reply_lang)
        if guard_res is not None:
            await self.session.emit(
                events.guardrail_update_event(
                    turn_id=self.session.turn_id,
                    decision=guard_res.decision,
                    score=guard_res.score,
                    source=guard_res.source,
                    latency_ms=guard_res.latency_ms,
                    query=guard_res.query,
                )
            )
            if guard_res.decision == "OUT_OF_CONTEXT":
                logger.info(f"syllabus guardrail blocked turn {self.session.turn_id} ({guard_res.score:.3f}, {guard_res.latency_ms}ms)")
                await self.push_frame(TTSSpeakFrame(text=guard_res.refusal_text), FrameDirection.DOWNSTREAM)
                return

        await self.push_frame(frame, direction)
        self._launch_sidecar(text, reply_lang)

    async def inject_text_turn(self, text: str, *, turn_started: bool = False) -> None:
        """A question that arrived as text (STEMina follow-up chip / starter button).

        Runs it exactly like a spoken final transcript: new turn_id (barge-in
        fence + flush if the tutor is talking), telemetry, Person 2 mode
        commands, TTS language routing, the visual sidecar, and an LLM run.
        """
        text = strip_wake_prefix(text).strip()
        if not is_meaningful_transcript(text):
            return self._drop(text, "empty follow-up")
        # Behave like a short utterance so the turn fence opens for the reply.
        if not turn_started:
            await self.session.on_user_started_speaking()
        await self.session.on_user_stopped_speaking()
        reply_lang = detect_reply_language(text, None, prior=self.session.detected_language)
        logger.info(f"text turn: {text!r} -> reply_lang={reply_lang}")
        await self.session.on_final_transcript(text, reply_lang)
        mode_ev = self.brain.apply_mode_command(self.session.turn_id, text)
        if mode_ev is not None:
            await self.session.emit(mode_ev)
        await self._route_tts_language(reply_lang, text)
        guard_res = await self.brain.evaluate_guardrail(text, reply_lang)
        if guard_res is not None:
            await self.session.emit(
                events.guardrail_update_event(
                    turn_id=self.session.turn_id,
                    decision=guard_res.decision,
                    score=guard_res.score,
                    source=guard_res.source,
                    latency_ms=guard_res.latency_ms,
                    query=guard_res.query,
                )
            )
            if guard_res.decision == "OUT_OF_CONTEXT":
                await self.push_frame(TTSSpeakFrame(text=guard_res.refusal_text), FrameDirection.DOWNSTREAM)
                return
        await self.push_frame(
            LLMMessagesAppendFrame(messages=[{"role": "user", "content": text}], run_llm=True),
            FrameDirection.DOWNSTREAM,
        )
        self._launch_sidecar(text, reply_lang)

    async def _speaker_allowed(self, raw: str) -> bool:
        """My Voice Only: the verification started mid-utterance is normally done
        by now (0 ms wait); waits at most VOICE_LOCK_WAIT_TIMEOUT_S otherwise."""
        lock = self.session.voice_lock
        if not lock.is_active_lock:
            return True
        result = await self.session.voice_collector.result_for_final()
        if result.allowed:
            if result.score is not None:
                logger.info(
                    f"voice lock: matched score={result.score:.2f} (thr {lock.threshold:.2f}, "
                    f"{result.duration_s:.1f}s voiced, adapted x{lock.adapted_updates})"
                )
            else:
                logger.info(f"voice lock: allowed ({result.reason}, {result.duration_s:.1f}s voiced)")
            self.session.mark_turn_allowed()
            await self.session.emit_telemetry(speaker_verified=True, speaker_reason=result.reason)
            return True
        self.voice_blocked_transcripts += 1
        score = result.score if result.score is not None else float("nan")
        self._drop(raw, f"voice_lock mismatch score={score:.2f}")
        logger.info(f"voice lock: blocked non-enrolled voice (score {score:.2f} < {lock.threshold:.2f})")
        # No answer is coming for this turn: don't leave a response "pending".
        self.session.mark_turn_blocked()
        await self.session.emit_telemetry(
            wake_event="VOICE_BLOCKED", speaker_verified=False, speaker_reason=result.reason
        )
        return False

    def _drop(self, text: str, reason: str) -> None:
        self.dropped_noise_transcripts += 1
        logger.info(f"dropped transcript ({reason}): {text!r}")

    async def _route_tts_language(self, detected: str | None, text: str) -> None:
        target = resolve_tts_language(detected, text)
        if not needs_socket_switch(self._tts_lang, target):
            return  # Devanagari+Latin family: same socket, 0 ms switch
        voice = self._tts_voice_for_lang(target) if self._tts_voice_for_lang else None
        if not voice:
            logger.info(f"no v4 voice configured for {target}; staying on {self._tts_lang}")
            return
        logger.info(f"TTS language route {self._tts_lang} -> {target} (voice {voice})")
        self._tts_lang = target
        await self.push_frame(TTSUpdateSettingsFrame(settings={"language": target, "voice": voice}))

    def _launch_sidecar(self, text: str, language: str) -> None:
        turn_id = self.session.turn_id

        async def update_keyterms_fn(terms: list[str], topic: str = "custom") -> list[str]:
            if self.session.turn_id != turn_id:
                return self.session.active_keyterms
            applied = await self._update_keyterms(terms)
            self.session.set_active_keyterms(applied)
            await self.session.emit(events.keyterms_update_event(turn_id, topic, applied))
            return applied

        async def emit_event_fn(ev: dict) -> None:
            if self.session.turn_id != turn_id:
                return  # stale turn: never morph UI for an interrupted question
            await self.session.emit(ev)

        self.session.launch_sidecar(
            lambda: self.brain.on_final_transcript(turn_id, text, language, update_keyterms_fn, emit_event_fn)
        )


class OutputController(FrameProcessor):
    """Last processor before transport.output(): turn fencing + RTVI messages.

    * UserStartedSpeakingFrame -> turn_id += 1, cancel sidecar, flush_audio if barge-in
    * TTSAudioRawFrame from a fenced (older) turn -> dropped (zero stale bleed)
    * BotStarted/Stopped (upstream from transport) -> bot_speaking + barge-in timing
    * Server->client events are pushed as urgent transport messages so they skip
      every queue in the pipeline.
    """

    def __init__(self, session: VoiceSession, **kwargs):
        super().__init__(**kwargs)
        self.session = session
        self.stale_audio_frames_dropped = 0
        self._last_interruption_at = 0.0
        session.set_emitter(self.send_client_event)
        session.set_audio_player(self.play_pcm)

    async def send_client_event(self, event: dict) -> None:
        msg = {"label": "rtvi-ai", "type": "server-message", "data": event}
        await self.push_frame(OutputTransportMessageUrgentFrame(message=msg))

    async def play_pcm(self, pcm: bytes) -> None:
        await self.push_frame(OutputAudioRawFrame(audio=pcm, sample_rate=config.SAMPLE_RATE, num_channels=1))

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)

        if isinstance(frame, TTSAudioRawFrame):
            if not self.session.allow_tts_audio():
                self.stale_audio_frames_dropped += 1
                return
            await self.push_frame(frame, direction)
            return

        if isinstance(frame, UserStartedSpeakingFrame):
            await self.push_frame(frame, direction)
            now = time.perf_counter()
            barge = await self.session.on_user_started_speaking(now=now)
            # The aggregator broadcasts InterruptionFrame just BEFORE this frame,
            # so the transport has usually flushed already: close the measurement
            # at the moment the cut actually happened.
            if barge and now - self._last_interruption_at < 0.5:
                await self.session.close_barge_in(now)
            return

        if isinstance(frame, UserStoppedSpeakingFrame):
            await self.session.on_user_stopped_speaking()
            await self.push_frame(frame, direction)
            return

        if isinstance(frame, InterruptionFrame):
            await self.push_frame(frame, direction)  # transport.output drops its queue now
            self._last_interruption_at = time.perf_counter()
            if self.session.barge_in_pending:
                await self.session.close_barge_in(time.perf_counter())
            return

        if isinstance(frame, BotStartedSpeakingFrame):
            await self.session.on_bot_started_speaking()
        elif isinstance(frame, BotStoppedSpeakingFrame):
            await self.session.on_bot_stopped_speaking(time.perf_counter())

        await self.push_frame(frame, direction)


class LatencyObserver(BaseObserver):
    """TTFA on the pipeline clock: UserStoppedSpeakingFrame -> first TTS audio
    frame actually leaving the OutputController (i.e. post-TTS, post-fence)."""

    def __init__(self, session: VoiceSession, output: OutputController, **kwargs):
        super().__init__(**kwargs)
        self.session = session
        self.output = output
        self._t0_ns: int | None = None
        self._seen_stop_ids: set[int] = set()
        self.samples: list[float] = []

    async def on_push_frame(self, data: FramePushed):
        frame = data.frame
        if isinstance(frame, UserStartedSpeakingFrame):
            self._t0_ns = None
        elif isinstance(frame, UserStoppedSpeakingFrame):
            if frame.id in self._seen_stop_ids:
                return  # same frame seen at a later hop
            self._seen_stop_ids.add(frame.id)
            if len(self._seen_stop_ids) > 256:
                self._seen_stop_ids.clear()
                self._seen_stop_ids.add(frame.id)
            self._t0_ns = data.timestamp
        elif isinstance(frame, TTSAudioRawFrame) and data.source is self.output:
            if self._t0_ns is not None and self.session.is_active:
                ttfa_ms = (data.timestamp - self._t0_ns) / 1e6
                self._t0_ns = None
                self.samples.append(ttfa_ms)
                await self.session.report_ttfa(ttfa_ms)


class ContextShaper(FrameProcessor):
    """Sits between user_aggregator and the LLM. On every LLM run it:
      * appends one explicit reply-language directive to the latest user message
        (older directives are removed, so history stays clean),
      * merges consecutive user messages left behind by interrupted turns,
      * keeps only the last `max_messages` messages (faster, less drift).
    """

    def __init__(self, session: VoiceSession, max_messages: int = 8, brain=None, **kwargs):
        super().__init__(**kwargs)
        self.session = session
        self.max_messages = max_messages
        self.brain = brain  # Person 2 bridge: per-turn [Tutor mode: ...] hints
        self._last_lang: str | None = None  # language of the previous reply

    def turn_language(self, merged_user_text: str) -> str:
        """Reply language for the WHOLE user turn (several STT finals get merged):
        newest final if it has evidence, else the merged turn, else last reply's."""
        lang = (
            detect_language_evidence(self.session.final_transcript or "")
            or detect_language_evidence(merged_user_text)
            or self._last_lang
            or self.session.detected_language
            or "en-IN"
        )
        self._last_lang = lang
        self.session.detected_language = lang
        return lang

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)
        if isinstance(frame, LLMContextFrame) and direction == FrameDirection.DOWNSTREAM:
            try:
                self.shape(frame.context)
            except Exception as e:  # never block the LLM on shaping
                logger.warning(f"context shaping failed: {e}")
        await self.push_frame(frame, direction)

    def shape(self, context) -> None:
        msgs = list(context.get_messages())
        out: list = []
        for m in msgs:
            if not isinstance(m, dict) or not isinstance(m.get("content"), str):
                out.append(m)
                continue
            m = dict(m)
            if m.get("role") == "user":
                m["content"] = _DIRECTIVE_RE.sub("", m["content"]).strip()
                if out and isinstance(out[-1], dict) and out[-1].get("role") == "user" and isinstance(out[-1].get("content"), str):
                    out[-1] = {**out[-1], "content": f"{out[-1]['content']} {m['content']}".strip()}
                    continue
            out.append(m)
        # Trim, but never start the window on an assistant message.
        if len(out) > self.max_messages:
            out = out[-self.max_messages :]
            while out and isinstance(out[0], dict) and out[0].get("role") == "assistant":
                out.pop(0)
        for i in range(len(out) - 1, -1, -1):
            m = out[i]
            if isinstance(m, dict) and m.get("role") == "user" and isinstance(m.get("content"), str):
                lang = self.turn_language(m["content"])
                logger.info(f"reply language for turn: {lang}")
                tags = reply_directive(lang)
                hints = self.brain.turn_hints(m["content"]) if self.brain is not None else ""
                if hints:
                    tags += "\n" + hints
                out[i] = {**m, "content": f"{m['content']}\n{tags}"}
                break
        context.set_messages(out)


class GuardedUserTurnStartStrategy(BaseUserTurnStartStrategy):
    """Fast VAD turn start, but noise-proof while an answer is being prepared.

    * Idle, or bot audibly speaking: start on VAD (sub-300 ms barge-in).
    * Answer pending (LLM/TTS in flight, nothing audible yet): wait until the
      transcript has >= `min_words_when_pending` real words, so a cough,
      "hello" or side-chatter can't cancel the answer (observed in live logs:
      9 LLM requests in 60 s, 1 answer delivered).
    """

    def __init__(self, session: VoiceSession, min_words_when_pending: int = 2, **kwargs):
        super().__init__(**kwargs)
        self.session = session
        self.min_words_when_pending = min_words_when_pending

    @property
    def requires_vad(self) -> bool:
        return True

    async def process_frame(self, frame: Frame):
        if isinstance(frame, VADUserStartedSpeakingFrame):
            if self.session.response_pending and not self.session.bot_speaking:
                logger.debug("VAD start deferred: answer pending, waiting for real words")
                return
            await self.report_user_turn_started()
        elif isinstance(frame, (TranscriptionFrame, InterimTranscriptionFrame)):
            if not self.session.response_pending or self.session.bot_speaking:
                return
            words = count_spoken_words(frame.text or "")
            if words >= self.min_words_when_pending and not is_filler_only(frame.text):
                await self.report_user_turn_started()
            elif isinstance(frame, TranscriptionFrame):
                await self.trigger_reset_aggregation()
