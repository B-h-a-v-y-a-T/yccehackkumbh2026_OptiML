"""SarvamLiveKeytermSTTService: live mid-session keyterm swaps, zero reconnect.

Sarvam's realtime socket accepts `{"event": "config.update", "keyterms": [...]}`
mid-stream. This subclass:
  * cleans terms (dedupe, strip, <=64 chars, <=50 terms),
  * caches them in settings so any automatic reconnect re-opens with them,
  * sends the update on the live socket without closing it,
  * routes keyterm-only STTUpdateSettingsFrames through the same path.
"""

from __future__ import annotations

import asyncio
import time
from typing import Any, Awaitable, Callable

from loguru import logger
from pipecat.frames.frames import (
    CancelFrame,
    EndFrame,
    Frame,
    StartFrame,
    STTUpdateSettingsFrame,
    VADUserStoppedSpeakingFrame,
)
from pipecat.processors.frame_processor import FrameDirection
from pipecat.services.sarvam.stt import SarvamRealtimeSTTService

import config
from core.text_utils import clean_keyterms

_TERMINATOR_KEEPALIVE_INTERVAL_S = 20.0


class SarvamLiveKeytermSTTService(SarvamRealtimeSTTService):
    def __init__(
        self,
        *args,
        on_event: Callable[[str, dict], Awaitable[None]] | None = None,
        session: Any = None,
        **kwargs,
    ):
        super().__init__(*args, **kwargs)
        initial = self._settings.keyterms
        self._active_keyterms: list[str] = clean_keyterms(initial if isinstance(initial, list) else [])
        self._on_event = on_event
        self._session = session
        self._terminator_ping_task: asyncio.Task | None = None
        self.last_keyterm_dispatch_ms: float | None = None
        # Pre-roll delay line (manual endpointing): local VAD confirms speech
        # ~0.2-0.35 s after it begins, and Sarvam ignores audio that reached it
        # before `speech_start`, which clipped the first word ("Explain" ->
        # "plain", "Bye Edi" -> "AD"). Audio is still streamed continuously, just
        # STT_PREROLL_MS late, so `speech_start` always precedes the onset; the
        # line is flushed on speech end, so final-transcript latency is unchanged.
        self._preroll = bytearray()

    @property
    def active_keyterms(self) -> list[str]:
        return list(self._active_keyterms)

    async def update_keyterms_live(self, keyterms: list[str]) -> list[str]:
        clean = clean_keyterms(keyterms)
        self._active_keyterms = clean
        # Cache in settings: _query_params() reads this on any reconnect.
        try:
            self._settings.keyterms = list(clean)
        except Exception:
            pass
        if not self._is_websocket_open():
            logger.info(f"STT socket not open; {len(clean)} keyterms cached for reconnect")
            return clean
        t0 = time.perf_counter()
        try:
            await self._send_json({"event": "config.update", "keyterms": clean})
            self.last_keyterm_dispatch_ms = round((time.perf_counter() - t0) * 1000, 2)
            logger.info(f"keyterms live-updated ({len(clean)} terms) in {self.last_keyterm_dispatch_ms} ms, no reconnect")
        except Exception as e:  # closed / reconnecting socket: never crash
            logger.warning(f"keyterm live update failed (cached for reconnect): {e}")
            await self._notify("stt_keyterm_update_failed", {"error": str(e)})
        return clean

    def _preroll_bytes(self) -> int:
        if self._endpointing != "manual" or config.STT_PREROLL_MS <= 0:
            return 0
        rate = self.sample_rate or config.SAMPLE_RATE
        return int(rate * config.STT_PREROLL_MS / 1000) * 2  # mono int16

    def _drain_preroll(self) -> None:
        """Move delayed audio into the parent's send buffer (before speech_end)."""
        if self._preroll:
            self._audio_buffer.extend(self._preroll)
            self._preroll.clear()

    async def run_stt(self, audio: bytes):
        limit = self._preroll_bytes()
        if not limit or not audio:
            async for f in super().run_stt(audio):
                yield f
            return
        self._preroll.extend(audio)
        overflow = len(self._preroll) - limit
        if overflow <= 0:
            yield None
            return
        release = bytes(self._preroll[:overflow])
        del self._preroll[:overflow]
        async for f in super().run_stt(release):
            yield f

    async def force_speech_end(self) -> None:
        """Signal Sarvam to finalize an open manual-endpointing utterance now."""
        if (
            self._endpointing == "manual"
            and getattr(self, "_manual_turn_open", False)
            and self._is_websocket_open()
        ):
            self._manual_turn_open = False
            try:
                self._drain_preroll()
                await self._flush_audio_buffer()
                await self._send_json({"event": "speech_end"})
            except Exception as e:
                logger.warning(f"Sarvam force speech_end failed: {e}")

    async def _terminator_keepalive_loop(self) -> None:
        """Prevent Sarvam's 60 s idle socket drop while a Terminator Mode turn is open."""
        while True:
            await asyncio.sleep(_TERMINATOR_KEEPALIVE_INTERVAL_S)
            try:
                if (
                    self._session is not None
                    and self._session.terminator_turn_open
                    and self._is_websocket_open()
                ):
                    await self._send_json({"event": "ping"})
            except Exception as e:
                logger.debug(f"Sarvam terminator keepalive failed: {e}")

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        if isinstance(frame, VADUserStoppedSpeakingFrame):
            self._drain_preroll()  # the parent flushes _audio_buffer, then sends speech_end
        if isinstance(frame, StartFrame) and self._terminator_ping_task is None:
            self._terminator_ping_task = self.create_task(
                self._terminator_keepalive_loop(), name="sarvam-terminator-keepalive"
            )
        elif isinstance(frame, (EndFrame, CancelFrame)) and self._terminator_ping_task is not None:
            await self.cancel_task(self._terminator_ping_task)
            self._terminator_ping_task = None
        if isinstance(frame, STTUpdateSettingsFrame) and (frame.service is None or frame.service is self):
            terms = self._extract_keyterms_only(frame)
            if terms is not None:
                await self.update_keyterms_live(terms)
                return  # consumed: no destructive reconnect path
        await super().process_frame(frame, direction)

    @staticmethod
    def _extract_keyterms_only(frame: STTUpdateSettingsFrame) -> list[str] | None:
        settings: dict[str, Any] = dict(frame.settings or {})
        delta = frame.delta
        if delta is not None:
            given = {}
            for name in ("keyterms", "model", "language", "mode", "stream_type", "prompt"):
                val = getattr(delta, name, None)
                if val is not None and type(val).__name__ != "NotGiven":
                    given[name] = val
            settings.update(given)
        if set(settings) == {"keyterms"} and isinstance(settings["keyterms"], list):
            return settings["keyterms"]
        return None

    async def _reconnect_websocket(self, attempt_number: int) -> bool:
        logger.warning(f"Sarvam STT reconnect attempt {attempt_number} (keyterms preserved: {len(self._active_keyterms)})")
        await self._notify("stt_reconnect", {"attempt": attempt_number})
        return await super()._reconnect_websocket(attempt_number)

    async def _notify(self, kind: str, payload: dict) -> None:
        if self._on_event is None:
            return
        try:
            await self._on_event(kind, payload)
        except Exception:
            pass
