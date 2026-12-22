"""SarvamWarmTTSService: barge-in without a blocking websocket reconnect.

Root cause this fixes (seen in live logs):
  Pipecat's InterruptibleTTSService handles every barge-in with
  `await self._disconnect(); await self._connect()` *inside* the interruption
  handler. Sarvam has no "cancel" message, so a fresh socket is the only way to
  drop the interrupted answer's audio. On a slow network that handshake took
  >10 s and timed out ("timed out during opening handshake", then a 4 s
  back-off), and while it ran the TTS processor blocked every frame behind it:
  no new answer, no turn frames, no telemetry. The app looked hung, exactly
  when the user barged in with a new question / new language.

What this does instead:
  * keeps one pre-warmed spare socket (handshake + config already done),
  * on barge-in: swaps to the spare instantly, cancels the old receive loop
    (stale audio dies with the old socket, so zero bleed) and closes the old
    socket in the background,
  * re-warms a new spare in the background, and refreshes it before Sarvam's
    idle timeout.
  If no spare is ready, it falls back to a normal connect (Pipecat's own path).
"""

from __future__ import annotations

import asyncio
import json
import time

from loguru import logger
from pipecat.frames.frames import InterruptionFrame
from pipecat.processors.frame_processor import FrameDirection
from pipecat.services.sarvam.tts import SarvamTTSService
from pipecat.services.tts_service import InterruptibleTTSService

try:  # websockets >= 13
    from websockets.protocol import State
except ImportError:  # pragma: no cover
    from websockets.connection import State  # type: ignore

SPARE_MAX_AGE_S = 45.0  # refresh before the server's idle timeout
SPARE_PING_S = 15.0


class SarvamWarmTTSService(SarvamTTSService):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._spare_ws = None
        self._spare_born = 0.0
        self._spare_task: asyncio.Task | None = None
        self._spare_keeper: asyncio.Task | None = None
        self.swaps = 0
        self.fallback_reconnects = 0

    # ------------------------------------------------------------- lifecycle
    async def _connect(self):
        await super()._connect()
        self._warm_spare_soon()
        if self._spare_keeper is None:
            self._spare_keeper = self.create_task(self._keep_spare_fresh(), name="sarvam-tts-spare-keeper")

    async def _disconnect(self):
        if self._spare_keeper is not None:
            await self.cancel_task(self._spare_keeper)
            self._spare_keeper = None
        if self._spare_task is not None:
            await self.cancel_task(self._spare_task)
            self._spare_task = None
        spare, self._spare_ws = self._spare_ws, None
        if spare is not None:
            asyncio.ensure_future(self._close_quietly(spare))
        await super()._disconnect()

    # ------------------------------------------------------------- interruption
    async def _handle_interruption(self, frame: InterruptionFrame, direction: FrameDirection):
        should_swap = self._bot_speaking or self._tts_started
        contexts = [self._tts_contexts[c] for c in self.get_audio_contexts() if c in self._tts_contexts]
        keep_connection = bool(contexts) and all(not c.interruptible for c in contexts)
        self._bot_speaking = False
        self._tts_started = False
        # Skip InterruptibleTTSService's blocking disconnect/connect; keep the
        # rest of the interruption handling (audio contexts, metrics, ...).
        await super(InterruptibleTTSService, self)._handle_interruption(frame, direction)
        if should_swap and not keep_connection:
            await self._swap_socket()

    async def _swap_socket(self) -> None:
        t0 = time.perf_counter()
        old = self._websocket
        if self._receive_task is not None:
            await self.cancel_task(self._receive_task)
            self._receive_task = None
        spare = self._take_spare()
        if spare is not None:
            self._websocket = spare
            self.swaps += 1
        else:
            # No warm socket: Pipecat's normal path (handshake on the critical path).
            self.fallback_reconnects += 1
            self._websocket = None
            await self._connect_websocket()
        if old is not None and old is not self._websocket:
            asyncio.ensure_future(self._close_quietly(old))
        if self._websocket is not None and self._receive_task is None:
            self._receive_task = self.create_task(self._receive_task_handler(self._report_error))
        logger.info(
            f"TTS barge-in socket swap in {(time.perf_counter() - t0) * 1000:.1f} ms "
            f"({'warm spare' if spare is not None else 'cold reconnect'})"
        )
        self._warm_spare_soon()

    # ------------------------------------------------------------- spare management
    def _take_spare(self):
        spare, self._spare_ws = self._spare_ws, None
        if spare is None:
            return None
        if spare.state is not State.OPEN or (time.monotonic() - self._spare_born) > SPARE_MAX_AGE_S:
            asyncio.ensure_future(self._close_quietly(spare))
            return None
        return spare

    def _warm_spare_soon(self) -> None:
        if self._spare_ws is not None or (self._spare_task is not None and not self._spare_task.done()):
            return
        self._spare_task = self.create_task(self._warm_spare(), name="sarvam-tts-warm-spare")

    async def _warm_spare(self) -> None:
        try:
            ws = await self._websocket_connect(
                self._websocket_url,
                additional_headers={"api-subscription-key": self._api_key},
            )
            await ws.send(json.dumps({"type": "config", "data": self._config_payload()}))
            old, self._spare_ws = self._spare_ws, ws
            self._spare_born = time.monotonic()
            if old is not None:
                asyncio.ensure_future(self._close_quietly(old))
            logger.debug("Sarvam TTS spare socket warmed")
        except asyncio.CancelledError:
            raise
        except Exception as e:
            logger.warning(f"Sarvam TTS spare warm-up failed (will retry): {e}")

    async def _keep_spare_fresh(self) -> None:
        while True:
            await asyncio.sleep(SPARE_PING_S)
            try:
                spare = self._spare_ws
                if spare is None or spare.state is not State.OPEN:
                    self._spare_ws = None
                    self._warm_spare_soon()
                elif time.monotonic() - self._spare_born > SPARE_MAX_AGE_S - SPARE_PING_S:
                    self._spare_ws = None
                    asyncio.ensure_future(self._close_quietly(spare))
                    self._warm_spare_soon()
                else:
                    await spare.send(json.dumps({"type": "ping"}))
                    await self._drain(spare)
            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.debug(f"spare keeper: {e}")
                self._spare_ws = None
                self._warm_spare_soon()

    @staticmethod
    async def _drain(ws) -> None:
        """Discard pongs/acks queued on the idle spare so they never surface later."""
        while True:
            try:
                await asyncio.wait_for(ws.recv(), timeout=0.05)
            except (asyncio.TimeoutError, TimeoutError):
                return

    @staticmethod
    async def _close_quietly(ws) -> None:
        try:
            await asyncio.wait_for(ws.close(), timeout=2.0)
        except Exception:
            pass

    def _config_payload(self) -> dict:
        """Same config SarvamTTSService._send_config sends, for the spare socket."""
        s = self._settings
        data = {
            "target_language_code": s.language,
            "speaker": s.voice,
            "speech_sample_rate": self._speech_sample_rate,
            "enable_preprocessing": s.enable_preprocessing,
            "min_buffer_size": s.min_buffer_size,
            "max_chunk_length": s.max_chunk_length,
            "output_audio_codec": self._output_audio_codec,
            "output_audio_bitrate": self._output_audio_bitrate,
            "pace": s.pace,
            "model": s.model,
        }
        if self._config.supports_pitch and s.pitch is not None:
            data["pitch"] = s.pitch
        if self._config.supports_loudness and s.loudness is not None:
            data["loudness"] = s.loudness
        if self._config.supports_temperature and s.temperature is not None:
            data["temperature"] = s.temperature
        if s.dict_id is not None:
            data["dict_id"] = s.dict_id
        return data

    async def _update_settings(self, delta):
        try:
            changed = await super()._update_settings(delta)
        except Exception as e:
            # Settings are already stored on self._settings; only the live config
            # send failed (socket not open yet). The next connect sends them.
            logger.warning(f"TTS settings stored; live config send deferred to next connect: {e}")
            changed = {"deferred": True}
        if changed:
            # Spare was configured with the old settings: re-warm it.
            spare, self._spare_ws = self._spare_ws, None
            if spare is not None:
                asyncio.ensure_future(self._close_quietly(spare))
            self._warm_spare_soon()
        return changed
