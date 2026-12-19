"""PrivacyWakeWordGate: Pipecat adapter over core.wake_engine.WakeEngine.

Placement: immediately after transport.input(), before the STT service.
In PRIVACY_STANDBY no InputAudioRawFrame is pushed downstream, so not a single
audio byte reaches Sarvam until "Edi" is heard locally.
"""

from __future__ import annotations

import asyncio
from typing import Any

from loguru import logger
from pipecat.frames.frames import (
    CancelFrame,
    EndFrame,
    Frame,
    InputAudioRawFrame,
    StartFrame,
)
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor

import config
from core import events
from core.earcons import load_earcons
from core.session import VoiceSession
from core.wake_engine import KeywordSpotter, WakeEngine, pcm16_to_float32, rms

try:
    from pipecat.processors.frameworks.rtvi.frames import RTVIClientMessageFrame
except ImportError:  # pragma: no cover
    RTVIClientMessageFrame = None  # type: ignore[assignment]


def parse_client_action(msg_type: str | None, data: Any) -> str | None:
    """Accept both `{t: "force_wake"}` and `{t: "...", d: {"action": "force_wake"}}`."""
    if isinstance(data, dict) and isinstance(data.get("action"), str):
        return data["action"]
    return msg_type


class PrivacyWakeWordGate(FrameProcessor):
    def __init__(self, session: VoiceSession, spotter: KeywordSpotter | None, **kwargs):
        super().__init__(**kwargs)
        self.session = session
        self.engine = WakeEngine(session, spotter)
        self._wake_pcm, self._sleep_pcm = load_earcons()
        self._idle_task: asyncio.Task | None = None
        self.on_set_mode = None  # optional async callback(mode: str)
        self.on_export_notes = None  # optional async callback(): Person 2 lecture notes
        self.on_follow_up = None  # optional async callback(text: str): UI chip / typed question
        self.on_apply_remediation = None  # optional async callback(payload: dict, speak_first: bool)
        self.on_clear_remediation = None  # optional async callback()
        self.on_set_terminator_mode = None  # optional async callback(enabled: bool): live keyterm boost

    # ------------------------------------------------------------------ lifecycle
    async def _start(self) -> None:
        if self._idle_task is None:
            self._idle_task = self.create_task(self._idle_loop(), name="edi-idle-watch")
        await self.session.emit_telemetry()

    async def _stop(self) -> None:
        if self._idle_task is not None:
            await self.cancel_task(self._idle_task)
            self._idle_task = None

    async def _idle_loop(self) -> None:
        while True:
            await asyncio.sleep(1.0)
            try:
                if self.engine.idle_expired():
                    await self.go_to_sleep(reason="idle_timeout")
            except Exception as e:
                logger.warning(f"idle watcher error: {e}")

    # ------------------------------------------------------------------ frames
    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)

        if isinstance(frame, InputAudioRawFrame):
            await self._handle_audio(frame)
            return  # pushed (or blocked) inside _handle_audio

        if RTVIClientMessageFrame is not None and isinstance(frame, RTVIClientMessageFrame):
            await self.handle_client_action(parse_client_action(frame.type, frame.data), frame.data)

        if isinstance(frame, StartFrame):
            await self.push_frame(frame, direction)
            await self._start()
            return
        if isinstance(frame, (EndFrame, CancelFrame)):
            await self._stop()

        await self.push_frame(frame, direction)

    async def _handle_audio(self, frame: InputAudioRawFrame) -> None:
        if frame.sample_rate != config.SAMPLE_RATE and self.session.session_state == events.PRIVACY_STANDBY:
            logger.warning(f"gate expects 16 kHz audio, got {frame.sample_rate}; KWS may degrade")
        res = self.engine.process(frame.audio)
        if res.woke:
            await self._on_wake(res.keyword or "EDI")
        # Voice Lock: copy forwarded (post-wake) 16 kHz speech into the RAM
        # collector; it verifies in a worker thread while the user still talks.
        # All Voices mode skips this entirely (0 CPU).
        lock_on = (
            res.forward
            and self.session.voice_lock.is_active_lock
            and frame.sample_rate == config.SAMPLE_RATE
            and frame.num_channels == 1
        )
        for chunk in res.forward:
            if lock_on:
                samples = pcm16_to_float32(chunk)
                self.session.voice_collector.feed(samples, rms(samples))
            if chunk is frame.audio:
                await self.push_frame(frame)
            else:
                await self.push_frame(
                    InputAudioRawFrame(audio=chunk, sample_rate=frame.sample_rate, num_channels=frame.num_channels)
                )

    # ------------------------------------------------------------------ transitions
    async def _on_wake(self, keyword: str) -> None:
        # 1) tactile feedback first: local earcon straight to transport output
        await self.session.play_audio(self._wake_pcm)
        # 2) state already flipped by the engine; 3) broadcast
        await self.session.emit_telemetry(wake_event="EDI_DETECTED", wake_keyword=keyword)

    async def force_wake(self) -> None:
        res = self.engine.wake(keyword="FORCE_WAKE")
        if res.woke:
            await self._on_wake("FORCE_WAKE")

    async def go_to_sleep(self, reason: str) -> None:
        if not self.engine.sleep(reason=reason):
            return
        await self.broadcast_interruption()  # cancels in-flight LLM / TTS
        await self.session.play_audio(self._sleep_pcm)
        await self.session.emit_telemetry(wake_event=f"SLEEP_{reason.upper()}")

    async def handle_client_action(self, action: str | None, data: Any = None) -> None:
        if action == "force_wake":
            await self.force_wake()
        elif action == "force_sleep":
            await self.go_to_sleep(reason="force_sleep")
        elif action == "export_notes":
            if self.on_export_notes is not None:
                await self.on_export_notes()
        elif action == "follow_up":
            text = (data or {}).get("text") if isinstance(data, dict) else None
            if isinstance(text, str) and text.strip() and self.on_follow_up is not None:
                await self.on_follow_up(text.strip()[:500])
        elif action == "attach_voiceprint":
            token = (data or {}).get("token") if isinstance(data, dict) else None
            await self._attach_voiceprint(token)
        elif action == "set_voice_lock":
            enabled = (data or {}).get("enabled") if isinstance(data, dict) else None
            await self._set_voice_lock(bool(enabled))
        elif action == "clear_voiceprint":
            self.session.clear_voiceprint()
            logger.info("voice lock: voiceprint deleted from RAM; All Voices mode")
            await self.session.emit_telemetry(wake_event="VOICEPRINT_DELETED")
        elif action == "set_mode":
            mode = (data or {}).get("mode") if isinstance(data, dict) else None
            if mode in ("cloud", "offline") and self.on_set_mode is not None:
                await self.on_set_mode(mode)
        elif action == "apply_remediation":
            # Test Mode -> "Explain in simple words": learning_db remediation payload.
            payload = (data or {}).get("payload") if isinstance(data, dict) else None
            if isinstance(payload, dict) and payload.get("topic") and self.on_apply_remediation is not None:
                await self.on_apply_remediation(payload, bool((data or {}).get("speak_first", False)))
        elif action == "clear_remediation":
            if self.on_clear_remediation is not None:
                await self.on_clear_remediation()
        elif action == "set_terminator_mode":
            enabled = bool((data or {}).get("enabled")) if isinstance(data, dict) else False
            await self._set_terminator_mode(enabled)
        elif action == "terminator_commit":
            await self._terminator_commit()
        elif action == "terminator_cancel":
            await self._terminator_cancel()

    # ------------------------------------------------------------------ terminator mode
    async def _set_terminator_mode(self, enabled: bool) -> None:
        from turn_controller import TerminatorCancelSignalFrame

        self.session.terminator_mode = enabled
        if not enabled:
            self.session.clear_terminator_draft()
            self.session.partial_transcript = ""
            await self.push_frame(TerminatorCancelSignalFrame(), FrameDirection.DOWNSTREAM)
        if self.on_set_terminator_mode is not None:
            try:
                await self.on_set_terminator_mode(enabled)
            except Exception as e:
                logger.warning(f"terminator keyterm boost failed: {e}")
        logger.info(f"terminator mode: {'ON' if enabled else 'OFF'}")
        await self.session.emit_telemetry(
            wake_event="TERMINATOR_MODE_ON" if enabled else "TERMINATOR_MODE_OFF"
        )

    async def _terminator_commit(self) -> None:
        from turn_controller import TerminatorCommitSignalFrame

        if not self.session.terminator_mode:
            return
        await self.push_frame(
            TerminatorCommitSignalFrame(reason="manual_button"),
            FrameDirection.DOWNSTREAM,
        )

    async def _terminator_cancel(self) -> None:
        from turn_controller import TerminatorCancelSignalFrame

        self.session.clear_terminator_draft()
        self.session.partial_transcript = ""
        await self.push_frame(TerminatorCancelSignalFrame(), FrameDirection.DOWNSTREAM)

    # ------------------------------------------------------------------ voice lock
    async def _attach_voiceprint(self, token: Any) -> None:
        if not isinstance(token, str) or not self.session.attach_voiceprint(token):
            logger.warning("voice lock: attach_voiceprint with unknown/expired token")
            await self.session.emit_telemetry(wake_event="VOICEPRINT_NOT_FOUND")
            return
        if not self.session.voice_lock.available:
            await self.session.emit_telemetry(wake_event="VOICE_LOCK_UNAVAILABLE")
            return
        self.session.voice_collector.reset()
        logger.info("voice lock: voiceprint attached; My Voice Only")
        await self.session.emit_telemetry(wake_event="VOICEPRINT_ATTACHED")

    async def _set_voice_lock(self, enabled: bool) -> None:
        lock = self.session.voice_lock
        if enabled and not (lock.enrolled and lock.available):
            await self.session.emit_telemetry(wake_event="VOICE_LOCK_UNAVAILABLE")
            return
        lock.set_enabled(enabled)
        self.session.voice_collector.reset()
        logger.info(f"voice lock: {'My Voice Only' if lock.is_active_lock else 'All Voices'}")
        await self.session.emit_telemetry(wake_event="VOICE_LOCK_ON" if lock.is_active_lock else "VOICE_LOCK_OFF")
