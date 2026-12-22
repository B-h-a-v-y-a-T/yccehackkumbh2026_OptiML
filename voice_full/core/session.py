"""Shared session state, turn_id fencing and sidecar isolation.

One `VoiceSession` instance is shared by the wake gate, the transcript guard,
the output controller and the latency observer. It is framework-free so every
edge case (rapid double barge-in, stale audio, sidecar timeouts, TTFA) is
unit-testable without Pipecat or network access.
"""

from __future__ import annotations

import asyncio
import threading
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable

from loguru import logger

import config
from core import events
from core.accessibility import AccessibilityConfig
from core.metrics_log import MetricsLogger
from core.terminator_mode import TerminatorDraftBuffer, merge_terminator_keyterms
from core.text_utils import clean_keyterms
from core.voice_lock import VOICEPRINTS, VoiceLockCollector, VoiceLockEngine

EmitFn = Callable[[dict[str, Any]], Awaitable[None]]
AudioFn = Callable[[bytes], Awaitable[None]]


async def _noop_emit(_: dict[str, Any]) -> None:
    return None


async def _noop_audio(_: bytes) -> None:
    return None


@dataclass
class TurnRecord:
    turn_id: int
    transcript: str = ""
    detected_language: str | None = None
    ttfa_ms: float | None = None
    barge_in_ms: float | None = None
    interrupted: bool = False
    written: bool = False


@dataclass
class VoiceSession:
    mode: str = config.MODE
    session_id: str = field(default_factory=lambda: uuid.uuid4().hex[:12])
    session_state: str = events.PRIVACY_STANDBY
    session_epoch: int = 0
    vad_state: str = events.VAD_IDLE
    detected_language: str | None = None
    partial_transcript: str = ""
    final_transcript: str = ""
    cloud_audio_bytes_sent: int = 0
    active_keyterms: list[str] = field(default_factory=list)
    base_keyterms: list[str] = field(default_factory=list)  # active terms without TERMINATOR_KEYTERMS
    last_ttfa_ms: float | None = None
    last_barge_in_ms: float | None = None
    epoch_final_count: int = 0  # meaningful finals since the last wake
    metrics: MetricsLogger = field(default_factory=MetricsLogger)
    # Voice Lock (RAM only): engine + live collector + the attached store token.
    voice_lock: VoiceLockEngine = field(default_factory=VoiceLockEngine)
    voice_collector: VoiceLockCollector | None = None
    voiceprint_token: str | None = None
    # Terminator ("Done") Mode: inclusive turn-taking across long pauses.
    terminator_mode: bool = config.TERMINATOR_MODE_DEFAULT
    terminator_draft: TerminatorDraftBuffer = field(default_factory=TerminatorDraftBuffer)
    terminator_warning: bool = False
    terminator_commit_in_flight: bool = False
    # Calm Mode accessibility flags (core.accessibility). terminator_enabled mirrors terminator_mode.
    accessibility: AccessibilityConfig = field(
        default_factory=lambda: AccessibilityConfig(terminator_enabled=config.TERMINATOR_MODE_DEFAULT)
    )
    # "Take a break Edi" (core.break_mode): always available; keeps all lesson state.
    on_break: bool = False
    # One-shot reply-language pin for a synthetic turn (Next Step), read by ContextShaper.
    pinned_reply_language: str | None = None
    last_stt_language: str | None = None
    vad_speaking: bool = False  # live physical VAD state (separate from turn-level _user_speaking)
    vad_started_at: float = 0.0  # monotonic time of the latest VAD speech start
    last_bye_hint_at: float = 0.0  # local spotter heard "bye" (see TranscriptGuard wake-only)
    # Background-noise suppressor (Person 4): live profile / noise-floor stats for the HUD.
    noise_stats: dict[str, Any] = field(default_factory=dict)

    # --- turn fencing (private) ---
    _turn_id: int = 0
    _lock: threading.Lock = field(default_factory=threading.Lock)
    _user_speaking: bool = False
    _bot_speaking: bool = False
    _response_turn: int = -1  # turn whose TTS audio is currently allowed out
    _ttfa_start: float | None = None
    _ttfa_turn: int = -1
    _interrupt_start: float | None = None
    _interrupted_turn: int = -1
    _records: dict[int, TurnRecord] = field(default_factory=dict)
    _sidecar_task: asyncio.Task | None = None
    _sidecar_turn: int = -1
    _emit: EmitFn = _noop_emit
    _play_audio: AudioFn = _noop_audio
    _flush_hooks: list[Callable[[], Awaitable[None]]] = field(default_factory=list)
    _blocked_turn: int = -1  # turn whose only final was a blocked (non-enrolled) voice
    _allowed_turn: int = -1  # turn that already has an accepted final

    def __post_init__(self) -> None:
        if self.voice_collector is None:
            self.voice_collector = VoiceLockCollector(self.voice_lock)

    # ------------------------------------------------------------- wiring
    def set_emitter(self, fn: EmitFn) -> None:
        self._emit = fn

    def set_audio_player(self, fn: AudioFn) -> None:
        self._play_audio = fn

    async def emit(self, event: dict[str, Any]) -> None:
        try:
            await self._emit(event)
        except Exception as e:  # telemetry must never break voice
            logger.warning(f"emit failed: {e}")

    async def play_audio(self, pcm: bytes) -> None:
        try:
            await self._play_audio(pcm)
        except Exception as e:
            logger.warning(f"earcon playback failed: {e}")

    # ------------------------------------------------------------- properties
    @property
    def turn_id(self) -> int:
        return self._turn_id

    @property
    def bot_speaking(self) -> bool:
        return self._bot_speaking

    @property
    def user_speaking(self) -> bool:
        return self._user_speaking

    @property
    def terminator_turn_open(self) -> bool:
        return self.terminator_mode and self.terminator_draft.is_open

    @property
    def response_pending(self) -> bool:
        """User finished a question and the answer is not audible yet (LLM/TTS
        in flight). Expires after 15 s so a failed request can't wedge turns."""
        start = self._ttfa_start
        return start is not None and (time.perf_counter() - start) < 15.0

    @property
    def busy(self) -> bool:
        return self._bot_speaking or self.response_pending

    @property
    def is_active(self) -> bool:
        return self.session_state == events.ACTIVE_SESSION

    def record(self, turn_id: int | None = None) -> TurnRecord:
        tid = self._turn_id if turn_id is None else turn_id
        rec = self._records.get(tid)
        if rec is None:
            rec = TurnRecord(turn_id=tid)
            self._records[tid] = rec
            # Bound memory: keep only recent turns.
            for old in [k for k in self._records if k < tid - 16]:
                self._records.pop(old, None)
        return rec

    # ------------------------------------------------------------- telemetry
    def telemetry(self, **extra: Any) -> dict[str, Any]:
        fields: dict[str, Any] = dict(
            turn_id=self._turn_id,
            session_state=self.session_state,
            mode=self.mode,
            vad_state=self.vad_state,
            ttfa_ms=self.last_ttfa_ms,
            barge_in_ms=self.last_barge_in_ms,
            detected_language=self.detected_language,
            partial_transcript=self.partial_transcript,
            final_transcript=self.final_transcript,
            cloud_audio_bytes_sent=self.cloud_audio_bytes_sent,
            active_keyterm_count=len(self.active_keyterms),
            voice_lock_enabled=self.voice_lock.is_active_lock,
            voiceprint_enrolled=self.voice_lock.enrolled,
            speaker_score=self.voice_lock.last_score,
            speaker_blocked_count=self.voice_lock.blocked_count,
            terminator_mode=self.terminator_mode,
            terminator_turn_open=self.terminator_turn_open,
            terminator_draft=self.terminator_draft.text if self.terminator_turn_open else "",
            terminator_remaining_s=(
                self.terminator_draft.remaining_seconds(config.TERMINATOR_MAX_TURN_SECONDS)
                if self.terminator_turn_open
                else None
            ),
            terminator_warning=self.terminator_warning if self.terminator_turn_open else False,
        )
        fields.update(self.noise_stats)
        fields.update(extra)
        return events.telemetry_event(**fields)

    async def emit_telemetry(self, **extra: Any) -> None:
        await self.emit(self.telemetry(**extra))

    # ------------------------------------------------------------- keyterms
    def set_active_keyterms(self, terms: list[str]) -> list[str]:
        self.base_keyterms = merge_terminator_keyterms(terms, enabled=False)
        self.active_keyterms = merge_terminator_keyterms(self.base_keyterms, enabled=self.terminator_mode)
        return self.active_keyterms

    # ------------------------------------------------------------- turn fencing
    def set_vad_speaking(self, speaking: bool) -> None:
        """Track physical VAD state separately from turn-level _user_speaking."""
        if speaking and not self.vad_speaking:
            self.vad_started_at = time.monotonic()
        self.vad_speaking = speaking
        if self.terminator_mode and not self._bot_speaking:
            self.vad_state = events.VAD_SPEAKING if speaking else events.VAD_IDLE

    async def on_user_started_speaking(self, now: float | None = None) -> bool:
        """vad.speech_start. Returns True if this was a barge-in (flush required)."""
        now = time.perf_counter() if now is None else now
        with self._lock:
            # In Terminator Mode with an open draft (and bot NOT speaking), resuming
            # after a pause continues the SAME turn: keep turn_id, draft, and transcripts.
            if self.terminator_mode and self.terminator_draft.is_open and not self._bot_speaking:
                self._user_speaking = True
                resuming_draft = True
                barge = False
                prev_turn = self._turn_id
                new_turn = self._turn_id
            else:
                resuming_draft = False
                prev_turn = self._turn_id
                self._turn_id += 1
                new_turn = self._turn_id
                self._user_speaking = True
                # Barge-in = user speech while bot audio is audible. (In-flight LLM/TTS
                # with no audio yet is still fenced below, just not timed as a barge-in.)
                barge = self._bot_speaking
                # Fence: no audio from any older turn may leave from now on.
                self._response_turn = -1
                self._ttfa_start = None
        if resuming_draft:
            self.vad_state = events.VAD_SPEAKING
            await self.emit_telemetry()
            return False
        self.cancel_sidecar()
        self.partial_transcript = ""
        self.final_transcript = ""
        if barge:
            # Only the first interruption of a burst sets the start time; a rapid
            # second barge-in before audio ceased keeps measuring from the first.
            if self._interrupt_start is None:
                self._interrupt_start = now
                self._interrupted_turn = prev_turn
            rec = self.record(prev_turn)
            rec.interrupted = True
            self.vad_state = events.VAD_BARGE_IN
            await self.emit(events.flush_audio_event(new_turn))
            for hook in list(self._flush_hooks):
                try:
                    await hook()
                except Exception as e:
                    logger.warning(f"flush hook failed: {e}")
        else:
            self.vad_state = events.VAD_SPEAKING
        await self.emit_telemetry()
        return barge

    async def on_user_stopped_speaking(self, now: float | None = None) -> None:
        """vad.speech_end: starts the TTFA clock for the current turn."""
        now = time.perf_counter() if now is None else now
        with self._lock:
            self._user_speaking = False
            blocked = self._blocked_turn == self._turn_id
            if blocked:
                # Only a blocked bystander spoke this turn: no answer is coming,
                # so don't mark a response as pending (that would defer VAD).
                self._ttfa_start = None
            else:
                self._ttfa_start = now
                self._ttfa_turn = self._turn_id
                self._response_turn = self._turn_id
        self.vad_state = events.VAD_IDLE if blocked else events.VAD_SILENT
        await self.emit_telemetry()

    def allow_tts_audio(self) -> bool:
        """Fence check for an outgoing TTS audio frame."""
        if self.on_break:
            return False  # on a break: no tutor audio at all
        with self._lock:
            return (not self._user_speaking) and self._response_turn == self._turn_id

    async def on_tts_audio(self, now: float | None = None) -> float | None:
        """First TTS audio frame of a turn -> returns TTFA in ms (else None)."""
        now = time.perf_counter() if now is None else now
        with self._lock:
            if self._ttfa_start is None or self._ttfa_turn != self._turn_id:
                return None
            ttfa = round((now - self._ttfa_start) * 1000, 1)
            self._ttfa_start = None
            turn = self._turn_id
        self.last_ttfa_ms = ttfa
        self.record(turn).ttfa_ms = ttfa
        logger.info(f"[turn {turn}] TTFA {ttfa} ms")
        await self.emit_telemetry()
        return ttfa

    async def report_ttfa(self, ttfa_ms: float) -> None:
        """TTFA measured externally (Pipecat observer on the pipeline clock)."""
        with self._lock:
            turn = self._turn_id
            self._ttfa_start = None
        ttfa_ms = round(ttfa_ms, 1)
        self.last_ttfa_ms = ttfa_ms
        self.record(turn).ttfa_ms = ttfa_ms
        logger.info(f"[turn {turn}] TTFA {ttfa_ms} ms")
        await self.emit_telemetry()

    @property
    def barge_in_pending(self) -> bool:
        return self._interrupt_start is not None

    async def close_barge_in(self, now: float | None = None) -> float | None:
        """Bot audio has been cut (interruption reached the output, or bot stopped)."""
        if self._interrupt_start is None:
            return None
        now = time.perf_counter() if now is None else now
        barge_ms = round((now - self._interrupt_start) * 1000, 1)
        self._interrupt_start = None
        self.last_barge_in_ms = barge_ms
        rec = self.record(self._interrupted_turn)
        rec.barge_in_ms = barge_ms
        logger.info(f"[turn {self._interrupted_turn}] barge-in cutoff {barge_ms} ms")
        self.write_turn(self._interrupted_turn)
        await self.emit_telemetry()
        return barge_ms

    async def on_bot_started_speaking(self) -> None:
        self._bot_speaking = True

    async def on_bot_stopped_speaking(self, now: float | None = None) -> float | None:
        """Audio output ceased. Closes a pending barge-in measurement."""
        self._bot_speaking = False
        barge_ms = None
        if self._interrupt_start is not None:
            barge_ms = await self.close_barge_in(now)
        else:
            # Natural completion of the current turn's response (only once it spoke).
            cur = self._records.get(self._turn_id)
            if cur is not None and cur.ttfa_ms is not None:
                self.write_turn(self._turn_id)
            if not self._user_speaking:
                self.vad_state = events.VAD_IDLE
                await self.emit_telemetry()
        return barge_ms

    def add_flush_hook(self, fn: Callable[[], Awaitable[None]]) -> None:
        self._flush_hooks.append(fn)

    # ------------------------------------------------------------- transcripts
    async def on_partial_transcript(self, text: str) -> None:
        self.partial_transcript = text
        await self.emit_telemetry()

    async def on_final_transcript(self, text: str, language: str | None) -> None:
        self.final_transcript = text
        self.partial_transcript = ""
        self.epoch_final_count += 1
        if language:
            self.detected_language = language
        rec = self.record()
        rec.transcript = (rec.transcript + " " + text).strip() if rec.transcript else text
        rec.detected_language = self.detected_language
        await self.emit_telemetry()

    async def on_terminator_draft_updated(self, full_draft: str, language: str | None = None) -> None:
        """Update live draft preview without advancing turn_id or calling LLM."""
        self.partial_transcript = ""
        self.final_transcript = full_draft
        if language:
            self.detected_language = language
        await self.emit_telemetry()

    # ------------------------------------------------------------- voice lock
    def mark_turn_blocked(self) -> None:
        """A final from a non-enrolled voice was dropped: nothing will answer it."""
        with self._lock:
            if self._allowed_turn == self._turn_id:
                return  # the enrolled speaker already asked something this turn
            self._blocked_turn = self._turn_id
            if self._ttfa_turn == self._turn_id:
                self._ttfa_start = None
            speaking = self._user_speaking
        self.partial_transcript = ""  # never show a blocked voice's words
        if not speaking:
            self.vad_state = events.VAD_IDLE  # UI: not "waiting for the tutor"

    def mark_turn_allowed(self) -> None:
        with self._lock:
            self._allowed_turn = self._turn_id
            if self._blocked_turn == self._turn_id:
                self._blocked_turn = -1

    def attach_voiceprint(self, token: str) -> bool:
        item = VOICEPRINTS.get(token)
        if item is None:
            return False
        embedding, _, self_sim = item
        if self.voiceprint_token and self.voiceprint_token != token:
            VOICEPRINTS.delete(self.voiceprint_token)
        self.voice_lock.attach(embedding, self_sim)
        self.voiceprint_token = token
        VOICEPRINTS.mark_attached(token)
        return True

    def clear_voiceprint(self) -> None:
        """Erase the voiceprint from this session AND the RAM store."""
        self.voice_lock.clear()
        if self.voice_collector is not None:
            self.voice_collector.reset()
        VOICEPRINTS.delete(self.voiceprint_token)
        self.voiceprint_token = None

    # ------------------------------------------------------------- jsonl
    def write_turn(self, turn_id: int, false_trigger_flag: bool = False) -> dict | None:
        rec = self._records.get(turn_id)
        if rec is None or rec.written or not (rec.transcript or rec.ttfa_ms or rec.barge_in_ms):
            return None
        rec.written = True
        try:
            return self.metrics.write_turn(
                session_id=self.session_id,
                turn_id=turn_id,
                mode=self.mode,
                detected_language=rec.detected_language,
                transcript=rec.transcript,
                ttfa_ms=rec.ttfa_ms,
                barge_in_ms=rec.barge_in_ms,
                active_keyterms=self.active_keyterms,
                false_trigger_flag=false_trigger_flag,
                interrupted=rec.interrupted,
            )
        except Exception as e:
            logger.warning(f"metrics write failed: {e}")
            return None

    def log_false_wake(self, reason: str) -> dict | None:
        """A wake that ended without a single real question = false trigger."""
        try:
            return self.metrics.write_turn(
                session_id=self.session_id,
                turn_id=self._turn_id,
                mode=self.mode,
                detected_language=None,
                transcript="",
                ttfa_ms=None,
                barge_in_ms=None,
                active_keyterms=self.active_keyterms,
                false_trigger_flag=True,
                sleep_reason=reason,
            )
        except Exception as e:
            logger.warning(f"metrics write failed: {e}")
            return None

    # ------------------------------------------------------------- sidecar isolation
    def launch_sidecar(self, coro_factory: Callable[[], Awaitable[None]]) -> asyncio.Task:
        """Run Person 2's sidecar detached, under a timeout, bound to this turn_id."""
        self.cancel_sidecar()
        turn = self._turn_id

        async def _guarded() -> None:
            try:
                await asyncio.wait_for(coro_factory(), timeout=config.SIDECAR_TIMEOUT_S)
            except asyncio.CancelledError:
                logger.debug(f"[turn {turn}] sidecar cancelled")
                raise
            except asyncio.TimeoutError:
                logger.warning(f"[turn {turn}] sidecar timed out after {config.SIDECAR_TIMEOUT_S}s")
            except Exception as e:
                logger.warning(f"[turn {turn}] sidecar error (voice unaffected): {e!r}")

        task = asyncio.get_running_loop().create_task(_guarded(), name=f"sidecar-{turn}")
        self._sidecar_task = task
        self._sidecar_turn = turn
        return task

    def cancel_sidecar(self) -> None:
        task = self._sidecar_task
        if task is not None and not task.done():
            task.cancel()
        self._sidecar_task = None

    def clear_terminator_draft(self) -> None:
        self.terminator_draft.clear()
        self.terminator_warning = False
        self.terminator_commit_in_flight = False
        self.last_stt_language = None

    # ------------------------------------------------------------- session lifecycle
    def reset_for_standby(self) -> None:
        self.cancel_sidecar()
        with self._lock:
            self._response_turn = -1
            self._ttfa_start = None
            self._user_speaking = False
        self._interrupt_start = None
        self.vad_speaking = False
        self.clear_terminator_draft()
        self.vad_state = events.VAD_IDLE
        self.partial_transcript = ""
