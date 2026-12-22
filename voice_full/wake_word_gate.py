"""PrivacyWakeWordGate: Pipecat adapter over core.wake_engine.WakeEngine.

Placement: immediately after transport.input(), before the STT service.
In PRIVACY_STANDBY no InputAudioRawFrame is pushed downstream, so not a single
audio byte reaches Sarvam until "Edi" is heard locally.
"""

from __future__ import annotations

import asyncio
import time
from dataclasses import replace
from typing import Any

from loguru import logger
from pipecat.frames.frames import (
    CancelFrame,
    EndFrame,
    Frame,
    InputAudioRawFrame,
    LLMUpdateSettingsFrame,
    StartFrame,
    TTSUpdateSettingsFrame,
)
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor

import config
from core import accessibility as a11y
from core import break_mode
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
    def __init__(
        self,
        session: VoiceSession,
        spotter: KeywordSpotter | None,
        command_spotter: Any = None,
        **kwargs,
    ):
        super().__init__(**kwargs)
        self.session = session
        self.engine = WakeEngine(session, spotter)
        # Local "Done" / "Bye Edi" spotter for the ACTIVE session (core.command_spotter).
        self.command_spotter = command_spotter
        self._done_confirm_task: asyncio.Task | None = None
        self._sleep_confirm_task: asyncio.Task | None = None
        self._wake_pcm, self._sleep_pcm = load_earcons()
        self._idle_task: asyncio.Task | None = None
        self.on_set_mode = None  # optional async callback(mode: str)
        self.on_export_notes = None  # optional async callback(): Person 2 lecture notes
        self.on_follow_up = None  # optional async callback(text: str): UI chip / typed question
        self.on_apply_remediation = None  # optional async callback(payload: dict, speak_first: bool)
        self.on_clear_remediation = None  # optional async callback()
        self.on_set_terminator_mode = None  # optional async callback(enabled: bool): live keyterm boost
        # Calm Mode targets, injected by bot.py for cloud services (None -> that part is skipped):
        self.tts_settings_cls = None  # e.g. SarvamTTSService.Settings -> live `pace` update
        self.llm_settings_cls = None  # e.g. SarvamLLMService.Settings -> live system prompt refresh
        self.base_system_prompt: str | None = None  # clean tutor prompt the literal block is added to
        self.roadmap_event_fn = None  # e.g. StemBrainBridge.roadmap_event -> state sent when the flag flips

    # ------------------------------------------------------------------ lifecycle
    async def _start(self) -> None:
        if self._idle_task is None:
            self._idle_task = self.create_task(self._idle_loop(), name="edi-idle-watch")
        await self.session.emit_telemetry()

    async def _stop(self) -> None:
        if self._done_confirm_task is not None:
            await self.cancel_task(self._done_confirm_task)
            self._done_confirm_task = None
        if self._sleep_confirm_task is not None:
            await self.cancel_task(self._sleep_confirm_task)
            self._sleep_confirm_task = None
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
        spot_cmds = (
            res.forward
            and self.command_spotter is not None
            and frame.sample_rate == config.SAMPLE_RATE
            and frame.num_channels == 1
        )
        for chunk in res.forward:
            samples = pcm16_to_float32(chunk) if (lock_on or spot_cmds) else None
            if lock_on:
                self.session.voice_collector.feed(samples, rms(samples))
            if spot_cmds:
                cmd = self.command_spotter.accept(samples)
                if cmd is not None:
                    await self._on_local_command(cmd)
                    if self.session.session_state != events.ACTIVE_SESSION:
                        return  # slept: nothing more goes to the cloud
            if chunk is frame.audio:
                await self.push_frame(frame)
            else:
                await self.push_frame(
                    InputAudioRawFrame(audio=chunk, sample_rate=frame.sample_rate, num_channels=frame.num_channels)
                )

    # ------------------------------------------------------------------ local commands
    async def _on_local_command(self, cmd: str) -> None:
        if cmd == "BYE_HINT":
            self.session.last_bye_hint_at = time.monotonic()
            return
        if cmd == "SLEEP":
            if self._sleep_confirm_task is None or self._sleep_confirm_task.done():
                self._sleep_confirm_task = self.create_task(
                    self._confirm_spoken_sleep(time.monotonic()), name="edi-sleep-confirm"
                )
            return
        if cmd != "DONE" or not self.session.terminator_mode or self.session.bot_speaking:
            return
        has_words = self.session.terminator_draft.has_content() or bool((self.session.partial_transcript or "").strip())
        if not has_words:
            logger.info("local 'Done' ignored: nothing in the draft yet")
            return
        if self._done_confirm_task is not None and not self._done_confirm_task.done():
            return
        self._done_confirm_task = self.create_task(self._confirm_spoken_done(), name="edi-done-confirm")

    async def _wait_for_silence(self, max_speech_s: float = 2.0) -> bool:
        """True once VAD stays quiet CMD_DONE_SILENCE_S after the command; False if
        the student keeps talking (the word was inside a longer sentence)."""
        loop = asyncio.get_running_loop()
        start = loop.time()
        quiet_since: float | None = None
        went_quiet = False
        while True:
            await asyncio.sleep(0.05)
            now = loop.time()
            if self.session.session_state != events.ACTIVE_SESSION:
                return False
            if self.session.vad_speaking:
                if went_quiet or now - start > max_speech_s:
                    return False
                quiet_since = None
                continue
            went_quiet = True
            quiet_since = quiet_since or now
            if now - quiet_since >= config.CMD_DONE_SILENCE_S:
                return True

    async def _confirm_spoken_sleep(self, hit_at: float) -> None:
        try:
            # Standalone and short: "Bye Edi", not "... divide it by eighty".
            speech_len = hit_at - self.session.vad_started_at if self.session.vad_started_at else 0.0
            if not await self._wait_for_silence():
                logger.info("local 'Bye Edi' ignored: speech continued")
                return
            if speech_len > 2.2:
                logger.info(f"local 'Bye Edi' ignored: inside a longer utterance ({speech_len:.1f}s)")
                return
            logger.info("sleep intent (local spotter): 'Bye Edi'")
            await self.go_to_sleep(reason="sleep_intent")
        finally:
            if self._sleep_confirm_task is asyncio.current_task():
                self._sleep_confirm_task = None

    async def _confirm_spoken_done(self) -> None:
        """Commit only if the student stops right after "Done" (it ended the sentence)."""
        from turn_controller import TerminatorCommitSignalFrame

        try:
            if not await self._wait_for_silence():
                logger.info("local 'Done' cancelled: student kept talking")
                return
            if not self.session.terminator_mode:
                return
            logger.info("local 'Done' confirmed: committing the draft")
            await self.push_frame(TerminatorCommitSignalFrame(reason="spoken_done"), FrameDirection.DOWNSTREAM)
        finally:
            if self._done_confirm_task is asyncio.current_task():
                self._done_confirm_task = None

    # ------------------------------------------------------------------ transitions
    async def _on_wake(self, keyword: str) -> None:
        # 1) tactile feedback first: local earcon straight to transport output
        await self.session.play_audio(self._wake_pcm)
        # 2) state already flipped by the engine; 3) broadcast
        await self.session.emit_telemetry(wake_event="EDI_DETECTED", wake_keyword=keyword)
        # A long break may have idled into standby: "Hey Edi" heard by the local
        # KWS is then also the resume command.
        if self.session.on_break and keyword != "FORCE_WAKE":
            await self.exit_break(resumed_by="voice_wake")

    # ------------------------------------------------------------------ break mode
    async def enter_break(self, triggered_by: str) -> None:
        """"Take a break Edi": stop the tutor now, keep every bit of lesson state."""
        if self.session.on_break:
            return
        # Set first: the TTS fence (allow_tts_audio) drops any tutor audio from here on.
        self.session.on_break = True
        self.session.cancel_sidecar()
        await self.broadcast_interruption()  # cancels in-flight LLM / TTS, flushes output
        # Clear a half-spoken Walkie-Talkie draft (and its timers in TranscriptGuard).
        await self._terminator_cancel()
        logger.info(f"[BREAK_MODE] on_break=True triggered_by={triggered_by}")
        await self.session.emit(break_mode.break_state_event(self.session.turn_id, True, triggered_by))
        await self.session.emit_telemetry(wake_event="BREAK_ON")

    async def exit_break(self, resumed_by: str) -> None:
        if not self.session.on_break:
            return
        self.session.on_break = False
        if self.session.session_state != events.ACTIVE_SESSION:
            await self.force_wake()  # never left in standby after a resume
        self.engine.touch()  # fresh idle window
        logger.info(f"[BREAK_MODE] on_break=False resumed_by={resumed_by}")
        await self.session.emit(break_mode.break_state_event(self.session.turn_id, False, resumed_by))
        await self.session.emit_telemetry(wake_event="BREAK_OFF")

    async def request_next_step(self) -> None:
        """Next Step button: advance now, even in Walkie-Talkie mode (no "done", no VAD wait)."""
        from turn_controller import NextStepSignalFrame

        if self.session.on_break:
            await self.exit_break(resumed_by="next_step")
        if self.session.session_state != events.ACTIVE_SESSION:
            await self.force_wake()
        await self.push_frame(NextStepSignalFrame(), FrameDirection.DOWNSTREAM)

    async def force_wake(self) -> None:
        res = self.engine.wake(keyword="FORCE_WAKE")
        if res.woke:
            await self._on_wake("FORCE_WAKE")

    async def go_to_sleep(self, reason: str) -> None:
        if not self.engine.sleep(reason=reason):
            return
        if self.command_spotter is not None:
            self.command_spotter.reset()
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
        elif action in ("set_terminator_mode", "set_turn_mode"):
            # Legacy single toggle (set_turn_mode is accepted as an alias).
            enabled = bool((data or {}).get("enabled")) if isinstance(data, dict) else False
            await self._set_terminator_mode(enabled)
        elif action == a11y.ACTION:
            await self.apply_accessibility_config(data)
        elif action == "trigger_break":
            await self.enter_break(triggered_by="ui")
        elif action == "resume_from_break":
            await self.exit_break(resumed_by="ui")
        elif action == a11y.NEXT_STEP_ACTION:
            await self.request_next_step()
        elif action == "terminator_commit":
            await self._terminator_commit()
        elif action == "terminator_cancel":
            await self._terminator_cancel()

    # ------------------------------------------------------------------ terminator mode
    async def _set_terminator_mode(self, enabled: bool) -> None:
        from turn_controller import TerminatorCancelSignalFrame

        self.session.terminator_mode = enabled
        # Keep the Calm Mode flags in step when the legacy toggle is used.
        self.session.accessibility = replace(self.session.accessibility, terminator_enabled=enabled)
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

    # ------------------------------------------------------------------ calm mode (accessibility)
    async def apply_accessibility_config(self, data: Any) -> a11y.AccessibilityConfig:
        """Apply one `set_accessibility_config` message: terminator, TTS pace, literal prompt."""
        prev = self.session.accessibility
        cfg = a11y.AccessibilityConfig.from_payload(data, previous=prev)
        # Walkie-Talkie: reuse the legacy toggle path (draft clear + keyterm boost),
        # only when the state really changes so a re-send never drops an open draft.
        if cfg.terminator_enabled != self.session.terminator_mode:
            await self._set_terminator_mode(cfg.terminator_enabled)
        self.session.accessibility = cfg

        if self.tts_settings_cls is not None:
            await self.push_frame(
                TTSUpdateSettingsFrame(delta=self.tts_settings_cls(pace=cfg.tts_pace)),
                FrameDirection.DOWNSTREAM,
            )
        if self.llm_settings_cls is not None and self.base_system_prompt:
            await self.push_frame(
                LLMUpdateSettingsFrame(
                    delta=self.llm_settings_cls(
                        system_instruction=a11y.build_system_prompt(self.base_system_prompt, cfg)
                    )
                ),
                FrameDirection.DOWNSTREAM,
            )
        logger.info(cfg.log_line())
        await self.session.emit(a11y.accessibility_update_event(self.session.turn_id, cfg))
        if cfg.roadmap_enabled != prev.roadmap_enabled and self.roadmap_event_fn is not None:
            await self.session.emit(self.roadmap_event_fn(self.session.turn_id))
        return cfg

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
