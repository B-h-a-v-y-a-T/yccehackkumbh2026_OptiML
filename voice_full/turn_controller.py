"""Barge-in engine, transcript guard and TTFA observer (Pipecat adapters).

Pipeline placement:
    transport.input -> PrivacyWakeWordGate -> STT -> TranscriptGuard
      -> user_aggregator -> LLM -> TTS -> OutputController -> transport.output
LatencyObserver is attached to the PipelineWorker (sees every frame hop).
"""

from __future__ import annotations

import asyncio
import re
import time
from dataclasses import dataclass
from typing import Any, Awaitable, Callable

from loguru import logger
from pipecat.frames.frames import (
    BotStartedSpeakingFrame,
    BotStoppedSpeakingFrame,
    CancelFrame,
    DataFrame,
    EndFrame,
    Frame,
    InterimTranscriptionFrame,
    InterruptionFrame,
    LLMContextFrame,
    LLMMessagesAppendFrame,
    OutputAudioRawFrame,
    OutputTransportMessageUrgentFrame,
    TranscriptionFrame,
    TTSAudioRawFrame,
    TTSTextFrame,
    TTSUpdateSettingsFrame,
    UserStartedSpeakingFrame,
    UserStoppedSpeakingFrame,
    VADUserStartedSpeakingFrame,
    VADUserStoppedSpeakingFrame,
)
from pipecat.observers.base_observer import BaseObserver, FramePushed
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor, FrameProcessorSetup
from pipecat.turns.user_start import BaseUserTurnStartStrategy
from pipecat.turns.user_stop import BaseUserTurnStopStrategy
from pipecat.utils.text.word_count import count_spoken_words

import config
from core import accessibility as a11y
from core import break_mode
from core import events
from core.session import VoiceSession
from core.lang_detect import detect_language_evidence, detect_reply_language, reply_directive
from core.terminator_mode import extract_terminator, merge_terminator_keyterms
from core.text_utils import (
    is_filler_only,
    is_meaningful_transcript,
    is_sleep_intent,
    is_wake_only,
    strip_wake_prefix,
)
from hooks import stem_sidecar
from language_router import needs_socket_switch, resolve_tts_language

_DIRECTIVE_RE = re.compile(r"(?:\s*\[(?:Reply language|Tutor mode|Terminator mode):[^\]]*\])+\s*$")
# Per-turn tags are always appended as "\n[Reply language: ...]" (+ "\n[Tutor mode: ...]").
# Cut from the first tag to the end: the Tutor-mode text can itself contain "]"
# (LaTeX in a whiteboard problem), which defeats the regex above and lets stale
# topic / whiteboard hints pile up in the history.
_TAG_START_RE = re.compile(r"\s*\[(?:Reply language|Tutor mode|Terminator mode):", re.IGNORECASE)
# An interrupted turn shorter than this is treated as the first half of the
# same question ("Newton's..." + "...second law") and merged; anything longer
# was a separate question the student abandoned by barging in.
_FRAGMENT_MAX_WORDS = 3


def strip_turn_tags(text: str) -> str:
    m = _TAG_START_RE.search(text)
    if m:
        text = text[: m.start()]
    return _DIRECTIVE_RE.sub("", text).strip()


_TERMINATOR_DIRECTIVE = (
    "[Terminator mode: the student may stutter, repeat words, or pause. "
    "Silently look past repetitions and disfluencies, never comment on them, and reply calmly and warmly.]"
)


@dataclass
class TerminatorCommitSignalFrame(DataFrame):
    """Downstream control signal intercepted directly by TranscriptGuard."""

    reason: str = "manual_button"  # "manual_button" | "max_timeout"


@dataclass
class NextStepSignalFrame(DataFrame):
    """Gate -> guard: the Next Step button (Calm Mode one-step captions)."""


class TerminatorCancelSignalFrame(DataFrame):
    """Downstream control signal intercepted directly by TranscriptGuard to discard draft."""


def lang_str(lang: Any) -> str | None:
    if lang is None:
        return None
    return str(getattr(lang, "value", lang))


class TranscriptGuard(FrameProcessor):
    """Filters noise transcripts, catches sleep intent, fires the isolated sidecar.

    In Terminator ("Done") Mode, holds finalized chunks inside `session.terminator_draft`
    and swallows them before `user_agg`, so it is impossible for the LLM to fire until
    "Done" / Space / 180 s timeout executes one atomic commit.
    """

    def __init__(
        self,
        session: VoiceSession,
        *,
        go_to_sleep: Callable[[str], Awaitable[None]],
        update_keyterms: Callable[[list[str]], Awaitable[list[str]]],
        tts_voice_for_lang: Callable[[str], str | None] | None = None,
        brain: "stem_sidecar.StemBrainBridge | None" = None,
        request_speech_end: Callable[[], Awaitable[None]] | None = None,
        confirm_s: float | None = None,
        max_turn_s: float | None = None,
        warn_before_s: float | None = None,
        commit_final_wait_s: float | None = None,
        enter_break: Callable[[str], Awaitable[None]] | None = None,
        exit_break: Callable[[str], Awaitable[None]] | None = None,
        **kwargs,
    ):
        super().__init__(**kwargs)
        self.session = session
        self.brain = brain or stem_sidecar.StemBrainBridge(session)
        self._go_to_sleep = go_to_sleep
        self._update_keyterms = update_keyterms
        self._tts_voice_for_lang = tts_voice_for_lang
        self._request_speech_end = request_speech_end
        # "Take a break Edi" (PrivacyWakeWordGate.enter_break / exit_break).
        self._enter_break = enter_break
        self._exit_break = exit_break
        self._confirm_s = confirm_s
        self._max_turn_s = max_turn_s
        self._warn_before_s = warn_before_s
        self._commit_final_wait_s = commit_final_wait_s
        self._tts_lang = config.TTS_LANGUAGE
        self._last_epoch_seen = -1
        self.dropped_noise_transcripts = 0
        self.voice_blocked_transcripts = 0

        # Terminator Mode timers & coordination (owned exclusively here).
        self._confirm_task: asyncio.Task | None = None
        self._confirm_started_at: float = 0.0
        self._confirm_source_norm: str = ""
        self._confirm_trigger_norm: str = ""
        self._safety_task: asyncio.Task | None = None
        self._manual_commit_task: asyncio.Task | None = None
        self._final_arrived_event = asyncio.Event()
        self._waiting_for_final = False
        # After a locally spotted "Done" the STT's own (often misheard) final for
        # that word ("And.", "On.", "Done.") arrives late: swallow short chunks.
        self._swallow_short_until = 0.0
        self._draft_turn_opened = False

    def _eff_confirm_s(self) -> float:
        return config.TERMINATOR_CONFIRM_S if self._confirm_s is None else self._confirm_s

    def _eff_max_turn_s(self) -> float:
        return config.TERMINATOR_MAX_TURN_SECONDS if self._max_turn_s is None else self._max_turn_s

    def _eff_warn_before_s(self) -> float:
        return config.TERMINATOR_WARN_BEFORE_SECONDS if self._warn_before_s is None else self._warn_before_s

    def _eff_final_wait_s(self) -> float:
        return config.TERMINATOR_COMMIT_FINAL_WAIT_S if self._commit_final_wait_s is None else self._commit_final_wait_s

    def _spawn_timer(self, coro, name: str) -> asyncio.Task:
        tm = getattr(self, "_task_manager", None)
        if tm is not None:
            return tm.create_task(coro, name)
        return asyncio.get_running_loop().create_task(coro, name=name)

    async def _cancel_timer(self, task: asyncio.Task | None) -> None:
        if task is None or task is asyncio.current_task():
            return
        tm = getattr(self, "_task_manager", None)
        if tm is not None:
            await tm.cancel_task(task)
        elif not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    async def _cancel_confirm(self) -> None:
        t = self._confirm_task
        self._confirm_task = None
        self._confirm_started_at = 0.0
        self._confirm_source_norm = ""
        self._confirm_trigger_norm = ""
        await self._cancel_timer(t)

    def _is_stale_confirm_interim(self, text: str) -> bool:
        """True if an InterimTranscriptionFrame just repeats the trigger/final we already saw."""
        norm = " ".join((text or "").casefold().strip(".,!?:;।॥…-—–\"'“”‘’ ").split())
        if not norm:
            return True
        if self._confirm_trigger_norm and norm == self._confirm_trigger_norm:
            return True
        if self._confirm_source_norm and (
            norm == self._confirm_source_norm or self._confirm_source_norm.startswith(norm)
        ):
            return True
        return False

    async def _cancel_safety(self) -> None:
        t = self._safety_task
        self._safety_task = None
        await self._cancel_timer(t)

    async def _cancel_manual_commit(self) -> None:
        t = self._manual_commit_task
        self._manual_commit_task = None
        await self._cancel_timer(t)

    async def cancel_terminator_timers(self) -> None:
        await self._cancel_confirm()
        await self._cancel_safety()
        await self._cancel_manual_commit()
        self._waiting_for_final = False

    def _ensure_safety_timer(self) -> None:
        if self._safety_task is None or self._safety_task.done():
            self._safety_task = self._spawn_timer(self._safety_timer_loop(), "terminator-safety-timer")

    async def _safety_timer_loop(self) -> None:
        max_s = self._eff_max_turn_s()
        warn_s = min(self._eff_warn_before_s(), max_s)
        try:
            wait_before_warn = max(0.0, max_s - warn_s)
            if wait_before_warn > 0:
                await asyncio.sleep(wait_before_warn)
            if not self.session.terminator_mode:
                return
            if self.session.terminator_draft.is_open:
                self.session.terminator_warning = True
                # Emit initial warning and tick cleanly each second in the final window.
                remaining = warn_s
                while remaining > 0 and self.session.terminator_mode and self.session.terminator_draft.is_open:
                    await self.session.emit_telemetry(
                        wake_event="TERMINATOR_WARNING" if remaining == warn_s else None,
                        terminator_remaining_s=max(1, int(round(remaining))),
                        terminator_warning=True,
                    )
                    step = min(1.0, remaining)
                    await asyncio.sleep(step)
                    remaining -= step
        except asyncio.CancelledError:
            return
        finally:
            self._safety_task = None
        if self.session.terminator_mode and self.session.terminator_draft.is_open:
            await self._commit_terminator_turn(reason="max_timeout")

    async def _confirm_timer_loop(self, reason: str) -> None:
        try:
            await asyncio.sleep(self._eff_confirm_s())
        except asyncio.CancelledError:
            return
        finally:
            self._confirm_task = None
        if self.session.terminator_mode:
            await self._commit_terminator_turn(reason=reason)

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)

        # Control signals pushed by PrivacyWakeWordGate (intercepted directly here).
        if isinstance(frame, TerminatorCommitSignalFrame):
            if self.session.terminator_mode:
                await self._handle_manual_commit(frame.reason)
            return

        if isinstance(frame, TerminatorCancelSignalFrame):
            await self._handle_terminator_cancel()
            return

        if isinstance(frame, NextStepSignalFrame):
            await self.request_next_step()
            return

        if isinstance(frame, (EndFrame, CancelFrame)):
            await self.cancel_terminator_timers()
            await self.push_frame(frame, direction)
            return

        # Real-time physical VAD frames travel UPSTREAM from user_agg -> guard -> stt.
        if isinstance(frame, VADUserStartedSpeakingFrame):
            self.session.set_vad_speaking(True)
            if self.session.terminator_mode:
                # Ignore immediate trailing VAD jitter within 150 ms of confirm start.
                if self._confirm_task is not None and (time.monotonic() - self._confirm_started_at) >= 0.15:
                    await self._cancel_confirm()
                # True barge-in while the bot is audibly speaking (< 300 ms cutoff).
                if self.session.bot_speaking:
                    await self.broadcast_interruption()
                    await self.session.on_user_started_speaking()
                    self._draft_turn_opened = True
                else:
                    await self.session.emit_telemetry()
            await self.push_frame(frame, direction)
            return

        if isinstance(frame, VADUserStoppedSpeakingFrame):
            self.session.set_vad_speaking(False)
            if self.session.terminator_mode and not self.session.bot_speaking:
                await self.session.emit_telemetry()
            await self.push_frame(frame, direction)
            return

        if isinstance(frame, InterimTranscriptionFrame):
            if self.session.on_break:
                return  # on a break: room speech never reaches the draft or user_agg
            if is_meaningful_transcript(frame.text):
                if self.session.terminator_mode:
                    # Input is stopped after "Done" while Edi prepares the answer.
                    if self.session.response_pending and not self.session.bot_speaking:
                        return
                    if self._confirm_task is not None and not self._is_stale_confirm_interim(frame.text):
                        await self._cancel_confirm()
                    await self.session.on_partial_transcript(frame.text)
                    return  # swallow: never feed user_agg in Terminator Mode
                await self.session.on_partial_transcript(frame.text)
                await self.push_frame(frame, direction)
            return

        if isinstance(frame, TranscriptionFrame):
            # Break / resume first: before Walkie-Talkie, Voice Lock and sleep handling,
            # so "Take a break Edi" never needs a "done" and wins over "pause edi" sleep.
            if await self._handle_break_controls(frame.text or ""):
                return
            await self._handle_final(frame, direction)
            return

        await self.push_frame(frame, direction)

    async def _handle_break_controls(self, raw: str) -> bool:
        """True when the final was consumed by break mode (it never goes further)."""
        if self.session.on_break:
            phrase = break_mode.match_resume_phrase(raw)
            if phrase is not None and self._exit_break is not None:
                logger.info(f"break resume phrase: {raw!r} -> {phrase!r}")
                await self._exit_break("voice")
            else:
                self._drop(raw, "on break")
            return True
        if self._enter_break is None:
            return False
        phrase = break_mode.match_break_phrase(raw)
        if phrase is None:
            return False
        logger.info(f"break phrase: {raw!r} -> {phrase!r}")
        await self.cancel_terminator_timers()
        self._draft_turn_opened = False
        await self._enter_break(phrase)
        return True

    async def _update_roadmap(self, text: str, *, next_requested: bool = False) -> None:
        """Calm Mode roadmap: advance / start it for this committed turn (before the LLM)."""
        update = getattr(self.brain, "update_roadmap", None)
        if update is None:
            return
        try:
            ev = update(self.session.turn_id, text, next_requested=next_requested)
        except Exception as e:  # the roadmap must never block a turn
            logger.warning(f"roadmap update failed: {e}")
            return
        if ev is not None:
            logger.info(f"[ROADMAP] topic={ev['topic']} step={ev['current_step_id']} completed={ev['completed']}")
            await self.session.emit(ev)

    async def request_next_step(self) -> None:
        """Next Step button: one synthetic user turn, straight into the LLM.

        Same path as a typed follow-up (LLMMessagesAppendFrame -> user_agg -> LLM
        plus the sidecar), so it never waits for "done" or VAD. An open
        Walkie-Talkie draft is discarded first; a speaking tutor is cut off.
        """
        if self.session.terminator_draft.is_open or (self.session.partial_transcript or "").strip():
            await self._handle_terminator_cancel()
        lang = self.session.detected_language or "en-IN"
        logger.info(f"next step requested (reply_lang={lang}, busy={self.session.busy})")
        if self.session.busy:
            await self.session.on_user_started_speaking()
            await self.broadcast_interruption()
            await asyncio.sleep(0.15)  # let the InterruptionFrame clear the pipeline first
            await self.inject_text_turn(a11y.NEXT_STEP_TEXT, turn_started=True, reply_lang=lang, next_requested=True)
        else:
            await self.inject_text_turn(a11y.NEXT_STEP_TEXT, reply_lang=lang, next_requested=True)

    async def _handle_final(self, frame: TranscriptionFrame, direction: FrameDirection) -> None:
        raw = frame.text or ""
        if self.session.terminator_mode:
            # In Terminator Mode: check sleep -> wake-only -> strip wake -> extract_terminator
            # BEFORE meaningfulness, filler filter, and short-clip voice_lock rejection.
            if is_sleep_intent(raw):
                logger.info(f"sleep intent: {raw!r}")
                await self.cancel_terminator_timers()
                self._draft_turn_opened = False
                await self._go_to_sleep("sleep_intent")
                return
            if is_wake_only(raw):
                if await self._bye_hint_sleep(raw):
                    return
                return self._drop(raw, "wake word only")
            text = strip_wake_prefix(raw).strip()
            await self._handle_terminator_final(frame, text, raw)
            return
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
            if await self._bye_hint_sleep(raw):
                return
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
        await self._update_roadmap(text)
        await self._route_tts_language(reply_lang, text)

        await self.push_frame(frame, direction)
        self._launch_sidecar(text, reply_lang)

    async def _handle_terminator_final(self, frame: TranscriptionFrame, text: str, raw: str) -> None:
        """Hold chunks inside TranscriptGuard; NEVER forward to user_agg until commit."""
        stt_lang = lang_str(frame.language)
        if stt_lang:
            self.session.last_stt_language = stt_lang
        has_draft = self.session.terminator_draft.has_content()
        term = extract_terminator(text, has_existing_draft=has_draft)
        cleaned = term.cleaned_text
        logger.info(
            f"[terminator] final raw={raw!r} cleaned={cleaned!r} matched={term.matched} "
            f"immediate={term.immediate} trigger={term.trigger!r} draft_open={self.session.terminator_draft.is_open}"
        )

        # Short standalone "Done" / "धन" / "हो गया" when a draft is already open bypasses
        # short-clip voice-lock rejection (the enrolled speaker verified on the draft chunks).
        is_standalone_commit = term.matched and not cleaned and has_draft
        if not is_standalone_commit and not await self._speaker_allowed(raw):
            return

        # Input is stopped right after "Done" while Edi is thinking/preparing the reply.
        if self.session.response_pending and not self.session.bot_speaking and not self._waiting_for_final:
            return self._drop(raw, "input stopped after Done (agent executing)")

        # The tail of a locally spotted "Done" (misheard "And." / "On.") is not content.
        if time.monotonic() < self._swallow_short_until and len(cleaned.split()) <= 3:
            if self._waiting_for_final:
                self._final_arrived_event.set()
            return self._drop(raw, "trailing 'Done' after local commit")

        # New speech cancels any pending bare-"done" confirm window.
        await self._cancel_confirm()

        if cleaned and is_meaningful_transcript(cleaned):
            if self.session.busy and is_filler_only(cleaned) and not term.matched:
                return self._drop(raw, "backchannel while busy")
            full_draft = self.session.terminator_draft.append(cleaned)
            self._ensure_safety_timer()
            reply_lang = detect_reply_language(full_draft, stt_lang, prior=self.session.detected_language)
            await self.session.on_terminator_draft_updated(full_draft, reply_lang)
        elif term.matched:
            self.session.partial_transcript = ""
        else:
            if self._waiting_for_final:
                self._final_arrived_event.set()
            return self._drop(raw, "noise/punctuation")

        # If a manual Space/Send button wait is in flight, wake it immediately.
        if self._waiting_for_final:
            self._final_arrived_event.set()
            return

        if term.matched:
            if self.session.terminator_draft.has_content():
                if term.immediate or self._eff_confirm_s() <= 0.0:
                    await self._commit_terminator_turn(reason="terminator")
                else:
                    self._confirm_started_at = time.monotonic()
                    self._confirm_source_norm = " ".join(cleaned.casefold().strip(".,!?:;।॥…-—–\"'“”‘’ ").split())
                    self._confirm_trigger_norm = (term.trigger or "").casefold().strip()
                    self._confirm_task = self._spawn_timer(
                        self._confirm_timer_loop("terminator"), "terminator-confirm-timer"
                    )
            else:
                self._drop(raw, "stray terminator with empty draft")

    async def _handle_manual_commit(self, reason: str) -> None:
        await self._cancel_confirm()
        if reason == "spoken_done":
            self._swallow_short_until = time.monotonic() + 2.5
        if not self.session.vad_speaking and not (self.session.partial_transcript or "").strip():
            await self._commit_terminator_turn(reason=reason)
            return
        await self._cancel_manual_commit()
        self._manual_commit_task = self._spawn_timer(
            self._wait_and_commit(reason), "terminator-manual-commit"
        )

    async def _wait_and_commit(self, reason: str) -> None:
        try:
            self._final_arrived_event.clear()
            self._waiting_for_final = True
            if self._request_speech_end is not None and self.session.vad_speaking:
                try:
                    await self._request_speech_end()
                except Exception as e:
                    logger.warning(f"terminator request_speech_end failed: {e}")
            try:
                await asyncio.wait_for(
                    self._final_arrived_event.wait(),
                    timeout=self._eff_final_wait_s(),
                )
            except asyncio.TimeoutError:
                partial = (self.session.partial_transcript or "").strip()
                if partial:
                    term = extract_terminator(partial)
                    cleaned = term.cleaned_text.strip()
                    # After a spoken "Done" the pending partial IS that word, misheard
                    # ("Okay", "Yeah", "Thank you"): never glue it onto the question.
                    short_tail = reason == "spoken_done" and len(cleaned.split()) <= 3
                    if is_meaningful_transcript(cleaned) and not short_tail:
                        self.session.terminator_draft.append(cleaned)
                    self.session.partial_transcript = ""
            finally:
                self._waiting_for_final = False
        except asyncio.CancelledError:
            self._waiting_for_final = False
            raise
        finally:
            if self._manual_commit_task is asyncio.current_task():
                self._manual_commit_task = None
        await self._commit_terminator_turn(reason=reason)

    async def _handle_terminator_cancel(self) -> None:
        await self.cancel_terminator_timers()
        self._draft_turn_opened = False
        self.session.clear_terminator_draft()
        self.session.partial_transcript = ""
        await self.session.emit_telemetry(wake_event="TERMINATOR_CANCELLED")

    async def _commit_terminator_turn(self, *, reason: str) -> None:
        """Single atomic commit path for spoken 'Done', Space/Send button, and 180 s timeout."""
        await self._cancel_confirm()
        await self._cancel_safety()
        self._waiting_for_final = False
        full_text = self.session.terminator_draft.commit().strip()
        last_stt_lang = self.session.last_stt_language
        self.session.clear_terminator_draft()
        self.session.partial_transcript = ""
        turn_was_opened = self._draft_turn_opened
        self._draft_turn_opened = False

        if not is_meaningful_transcript(full_text):
            logger.info(f"terminator empty commit ({reason}): cleared quietly")
            await self.session.emit_telemetry()
            return

        reply_lang = detect_reply_language(full_text, last_stt_lang, prior=self.session.detected_language)
        logger.info(f"terminator atomic commit ({reason}): {full_text!r} -> reply_lang={reply_lang}")

        self.session.terminator_commit_in_flight = True
        try:
            if not turn_was_opened:
                await self.session.on_user_started_speaking()
            await self.session.on_user_stopped_speaking()
            await self.session.on_final_transcript(full_text, reply_lang)
            mode_ev = self.brain.apply_mode_command(self.session.turn_id, full_text)
            if mode_ev is not None:
                logger.info(f"teaching mode -> {mode_ev['personality']} socratic={mode_ev['socratic']}")
                await self.session.emit(mode_ev)
            await self._update_roadmap(full_text)
            await self._route_tts_language(reply_lang, full_text)
            await self.session.emit_telemetry(
                wake_event="TERMINATOR_COMMITTED",
                terminator_turn_open=False,
                terminator_draft="",
                terminator_remaining_s=None,
                terminator_warning=False,
                partial_transcript="",
                final_transcript=full_text,
            )
            await self.push_frame(
                LLMMessagesAppendFrame(messages=[{"role": "user", "content": full_text}], run_llm=True),
                FrameDirection.DOWNSTREAM,
            )
            self._launch_sidecar(full_text, reply_lang)
        finally:
            self.session.terminator_commit_in_flight = False

    async def inject_text_turn(
        self, text: str, *, turn_started: bool = False, reply_lang: str | None = None, next_requested: bool = False
    ) -> None:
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
        if reply_lang:
            # Pinned (Next Step): keep the conversation's language for this reply.
            self.session.pinned_reply_language = reply_lang
        else:
            reply_lang = detect_reply_language(text, None, prior=self.session.detected_language)
        logger.info(f"text turn: {text!r} -> reply_lang={reply_lang}")
        await self.session.on_final_transcript(text, reply_lang)
        mode_ev = self.brain.apply_mode_command(self.session.turn_id, text)
        if mode_ev is not None:
            await self.session.emit(mode_ev)
        await self._update_roadmap(text, next_requested=next_requested)
        await self._route_tts_language(reply_lang, text)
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

    async def _bye_hint_sleep(self, raw: str) -> bool:
        """STT heard only "Edi" ("AD.") while the local spotter just heard "bye":
        together that is "Bye Edi" with the "bye" lost by the cloud STT."""
        hint = getattr(self.session, "last_bye_hint_at", 0.0)
        if hint and time.monotonic() - hint <= 3.0:
            self.session.last_bye_hint_at = 0.0
            logger.info(f"sleep intent: {raw!r} + local 'bye'")
            await self.cancel_terminator_timers()
            self._draft_turn_opened = False
            await self._go_to_sleep("sleep_intent")
            return True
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
            # Keep TERMINATOR_KEYTERMS pinned at the front whenever Terminator Mode is ON.
            boosted = merge_terminator_keyterms(terms, enabled=self.session.terminator_mode)
            applied = await self._update_keyterms(boosted)
            self.session.base_keyterms = merge_terminator_keyterms(terms, enabled=False)
            self.session.active_keyterms = merge_terminator_keyterms(applied, enabled=self.session.terminator_mode)
            await self.session.emit(events.keyterms_update_event(turn_id, topic, self.session.active_keyterms))
            return self.session.active_keyterms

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
      * resolves consecutive user messages left behind by interrupted turns:
        the student's NEWEST question wins (an abandoned question is dropped,
        only a short fragment of the same question is merged), so the tutor
        never answers the old question or a mix of both after a barge-in,
      * keeps only the last `max_messages` messages (faster, less drift).
    """

    def __init__(
        self,
        session: VoiceSession,
        max_messages: int = 8,
        brain=None,
        **kwargs,
    ):
        super().__init__(**kwargs)
        self.session = session
        self.max_messages = max_messages
        self.brain = brain  # Person 2 bridge: per-turn [Tutor mode: ...] hints
        self._last_lang: str | None = None  # language of the previous reply

    def turn_language(self, merged_user_text: str) -> str:
        """Reply language for the WHOLE user turn (several STT finals get merged):
        newest final if it has evidence, else the merged turn, else last reply's.
        A one-shot pin (Next Step) wins over evidence."""
        pinned = getattr(self.session, "pinned_reply_language", None)
        if pinned:
            self.session.pinned_reply_language = None
            self._last_lang = pinned
            self.session.detected_language = pinned
            return pinned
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

    def shape(self, context) -> str | None:
        msgs = list(context.get_messages())
        out: list = []
        for m in msgs:
            if not isinstance(m, dict) or not isinstance(m.get("content"), str):
                out.append(m)
                continue
            m = dict(m)
            if m.get("role") == "user":
                m["content"] = strip_turn_tags(m["content"])
                if out and isinstance(out[-1], dict) and out[-1].get("role") == "user" and isinstance(out[-1].get("content"), str):
                    prev = out[-1]["content"]
                    if len(prev.split()) <= _FRAGMENT_MAX_WORDS:
                        out[-1] = {**out[-1], "content": f"{prev} {m['content']}".strip()}
                    else:
                        logger.info(f"interrupted question superseded: {prev[:80]!r}")
                        out[-1] = m
                    continue
            elif m.get("role") == "assistant" and not m["content"].strip():
                continue  # empty reply left by an interruption
            out.append(m)
        # Trim, but never start the window on an assistant message.
        if len(out) > self.max_messages:
            out = out[-self.max_messages :]
            while out and isinstance(out[0], dict) and out[0].get("role") == "assistant":
                out.pop(0)
        committed_text: str | None = None
        for i in range(len(out) - 1, -1, -1):
            m = out[i]
            if isinstance(m, dict) and m.get("role") == "user" and isinstance(m.get("content"), str):
                committed_text = m["content"]
                lang = self.turn_language(m["content"])
                logger.info(f"reply language for turn: {lang}")
                tags = reply_directive(lang)
                hints = self.brain.turn_hints(m["content"]) if self.brain is not None else ""
                if hints:
                    tags += "\n" + hints
                if getattr(self.session, "terminator_mode", False):
                    tags += "\n" + _TERMINATOR_DIRECTIVE
                out[i] = {**m, "content": f"{m['content']}\n{tags}"}
                break
        context.set_messages(out)
        return committed_text


class CaptionTap(FrameProcessor):
    """Live tutor captions (Calm Mode one-step captions). Placed after transport.output.

    The output transport forwards each TTSTextFrame once its audio has been played,
    so this sees exactly what the tutor has said, in sync. Every frame is forwarded
    FIRST, so the tap adds no latency and never holds a SystemFrame.

    Emits `tutor_caption` {turn_id, text (all spoken so far this turn), is_final}:
    final on BotStoppedSpeakingFrame, and final + interrupted on InterruptionFrame.
    """

    def __init__(self, session: VoiceSession, **kwargs):
        super().__init__(**kwargs)
        self.session = session
        self._turn: int | None = None
        self._text = ""
        self._final_sent = True

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)
        await self.push_frame(frame, direction)
        try:
            if isinstance(frame, InterruptionFrame):
                await self._finalize(interrupted=True)
                self._turn, self._text = None, ""
            elif isinstance(frame, TTSTextFrame) and direction == FrameDirection.DOWNSTREAM:
                await self._on_text(frame.text)
            elif isinstance(frame, BotStoppedSpeakingFrame) and direction == FrameDirection.DOWNSTREAM:
                await self._finalize()
        except Exception as e:  # captions must never affect the voice
            logger.warning(f"caption tap: {e}")

    async def _on_text(self, text: str | None) -> None:
        chunk = (text or "").strip()
        if not chunk:
            return
        turn = self.session.turn_id
        if self._turn is not None and turn != self._turn:
            await self._finalize()
            self._text = ""
        self._turn = turn
        self._text = f"{self._text} {chunk}".strip()
        self._final_sent = False
        await self.session.emit(a11y.tutor_caption_event(turn, self._text, is_final=False))

    async def _finalize(self, *, interrupted: bool = False) -> None:
        if self._turn is None or self._final_sent:
            return
        self._final_sent = True
        await self.session.emit(
            a11y.tutor_caption_event(self._turn, self._text, is_final=True, interrupted=interrupted)
        )


class GuardedUserTurnStartStrategy(BaseUserTurnStartStrategy):
    """Fast VAD turn start, but noise-proof while an answer is being prepared.

    * In Terminator Mode (ON): ignores VAD and transcripts so ``user_agg`` NEVER
      opens a premature turn while ``TranscriptGuard`` holds the draft.
      (Barge-in while the bot speaks is handled immediately in ``TranscriptGuard``.)
    * In Standard Mode (OFF):
      - Idle, or bot audibly speaking: start on VAD (sub-300 ms barge-in).
      - Answer pending (LLM/TTS in flight, nothing audible yet): wait until the
        transcript has >= `min_words_when_pending` real words.
    """

    def __init__(self, session: VoiceSession, min_words_when_pending: int = 2, **kwargs):
        super().__init__(**kwargs)
        self.session = session
        self.min_words_when_pending = min_words_when_pending

    @property
    def requires_vad(self) -> bool:
        return True

    async def process_frame(self, frame: Frame):
        if self.session.terminator_mode:
            return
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


class AdaptiveUserTurnStopStrategy(BaseUserTurnStopStrategy):
    """Thin wrapper over ``normal_strategy`` with full event forwarding.

    * When ``session.terminator_mode`` is False: delegates 100% to ``normal_strategy``
      and forwards all 5 ``BaseUserTurnStopStrategy`` events to ``self`` (0 ms overhead).
    * When ``session.terminator_mode`` is True: completely inert so ``user_agg``
      can never prematurely stop a turn or fight ``TranscriptGuard``'s atomic commit.
    """

    def __init__(
        self,
        session: VoiceSession,
        normal_strategy: BaseUserTurnStopStrategy,
        **kwargs,
    ):
        super().__init__(**kwargs)
        self.session = session
        self.normal_strategy = normal_strategy

        # Forward every BaseUserTurnStopStrategy event from the wrapped strategy
        # because UserTurnController only attaches handlers to `self`.
        @normal_strategy.event_handler("on_user_turn_stopped")
        async def _fwd_stopped(strategy, params):
            if not self.session.terminator_mode:
                await self.report_user_turn_stopped(
                    enable_user_speaking_frames=params.enable_user_speaking_frames,
                    confirms_speculation=params.confirms_speculation,
                )

        @normal_strategy.event_handler("on_push_frame")
        async def _fwd_push(strategy, frame, direction):
            await self.push_frame(frame, direction)

        @normal_strategy.event_handler("on_broadcast_frame")
        async def _fwd_broadcast(strategy, frame_cls, **bkwargs):
            await self.broadcast_frame(frame_cls, **bkwargs)

        @normal_strategy.event_handler("on_user_turn_inference_triggered")
        async def _fwd_inference(strategy, speculation):
            if not self.session.terminator_mode:
                await self.start_user_turn_speculation(speculation)

        @normal_strategy.event_handler("on_user_turn_speculation_cancelled")
        async def _fwd_spec_cancel(strategy):
            if not self.session.terminator_mode:
                await self.cancel_user_turn_speculation()

    @property
    def requires_vad(self) -> bool:
        return self.normal_strategy.requires_vad

    @property
    def decision_scheduled(self) -> bool:
        if self.session.terminator_mode:
            return False
        return self.normal_strategy.decision_scheduled

    async def setup(self, setup: FrameProcessorSetup):
        await super().setup(setup)
        await self.normal_strategy.setup(setup)

    async def cleanup(self):
        await self.normal_strategy.cleanup()
        await super().cleanup()

    async def handle_user_turn_started(self):
        if self.session.terminator_mode:
            return
        await self.normal_strategy.handle_user_turn_started()

    async def handle_user_turn_stopped(self):
        await self.normal_strategy.handle_user_turn_stopped()

    async def process_frame(self, frame: Frame):
        if self.session.terminator_mode:
            return
        await self.normal_strategy.process_frame(frame)
