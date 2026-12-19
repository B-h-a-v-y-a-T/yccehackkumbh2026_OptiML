"""BackgroundNoiseSuppressor: Pipecat adapter over core.noise_suppressor.NoiseGate.

Placement: right after PrivacyWakeWordGate, before the STT service. It only ever
sees audio the wake gate already forwards (ACTIVE_SESSION), so the privacy
invariant is untouched; Voice Lock still scores the raw post-wake audio inside
the gate.

  * Soft-gates classroom background noise (fans, chatter, hall echo) so it
    reaches neither Sarvam STT nor Silero VAD at full level.
  * Picks a Person 4 noise profile (standard_10db / noisy_hall_5db /
    auditorium_0db) from the measured room floor and tightens Silero VAD
    confidence / min_volume live. Never loosens below the tuned config defaults,
    and only re-applies while the student is silent (set_params resets VAD state).
"""

from __future__ import annotations

import time
from typing import Callable

import numpy as np

from loguru import logger
from pipecat.audio.vad.vad_analyzer import VADParams
from pipecat.frames.frames import Frame, InputAudioRawFrame
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor

import config
from core.noise_suppressor import NoiseGate, SuppressorUpdate, rms_to_dbfs
from core.session import VoiceSession


def tightened_vad_params(rec: dict, base: VADParams) -> VADParams:
    """Merge a Person 4 recommendation into the tuned base params (stricter only)."""
    return VADParams(
        confidence=max(base.confidence, float(rec.get("confidence", base.confidence))),
        start_secs=base.start_secs,  # keep the 120 ms start so a crisp "Done" still registers
        stop_secs=base.stop_secs,  # turn-taking timing stays as tuned on main
        min_volume=max(base.min_volume, float(rec.get("min_volume", base.min_volume))),
    )


class BackgroundNoiseSuppressor(FrameProcessor):
    def __init__(
        self,
        session: VoiceSession,
        *,
        vad_analyzer=None,
        gate: NoiseGate | None = None,
        **kwargs,
    ):
        super().__init__(**kwargs)
        self.session = session
        self.gate = gate or NoiseGate()
        self._vad = vad_analyzer if config.NOISE_ADAPTIVE_VAD else None
        self._base_vad: VADParams | None = getattr(vad_analyzer, "params", None) if vad_analyzer else None
        self._pending_vad: VADParams | None = None
        self._is_quiet: Callable[[], bool] = lambda: not (
            session.vad_speaking or session.user_speaking or session.terminator_turn_open
        )
        self._frames_since_stats = 0
        self._peak_rms = 0.0
        self._last_level_log = time.monotonic()
        self.session.noise_stats = self.gate.stats() if self.gate.enabled else {}

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)
        if (
            self.gate.enabled
            and isinstance(frame, InputAudioRawFrame)
            and direction == FrameDirection.DOWNSTREAM
        ):
            self._track_level(frame.audio)
            frame.audio, update = self.gate.process(frame.audio, frame.sample_rate, frame.num_channels)
            if update is not None:
                await self._on_profile_change(update)
            else:
                self._frames_since_stats += 1
                if self._frames_since_stats >= 50:  # ~0.5-1 s: refresh HUD stats cheaply
                    self._frames_since_stats = 0
                    self.session.noise_stats = self.gate.stats()
            self._maybe_apply_vad()
        await self.push_frame(frame, direction)

    def _track_level(self, audio: bytes) -> None:
        """Log the live mic level every ~5 s so a muted/silent mic is obvious in the log."""
        if audio:
            a = np.frombuffer(audio, dtype=np.int16).astype(np.float32)
            if a.size:
                self._peak_rms = max(self._peak_rms, float(np.sqrt(np.mean(a * a))))
        now = time.monotonic()
        if now - self._last_level_log >= 5.0:
            s = self.gate.stats()
            peak_db = rms_to_dbfs(self._peak_rms)
            hint = "  <-- mic silent/muted?" if self._peak_rms < 30 else ""
            logger.info(
                f"mic level: peak {peak_db} dBFS, floor {s['ambient_noise_dbfs']} dBFS, "
                f"profile {s['noise_profile']}, gated {s['noise_suppressed_pct']}%{hint}"
            )
            self._peak_rms = 0.0
            self._last_level_log = now

    async def _on_profile_change(self, update: SuppressorUpdate) -> None:
        logger.info(f"noise profile -> {update.profile} (ambient {update.ambient_dbfs} dBFS)")
        if self._vad is not None and self._base_vad is not None:
            self._pending_vad = tightened_vad_params(update.vad, self._base_vad)
        self.session.noise_stats = self.gate.stats()
        await self.session.emit_telemetry(wake_event=f"NOISE_PROFILE_{update.profile.upper()}")

    def _maybe_apply_vad(self) -> None:
        if self._pending_vad is None or self._vad is None or not self._is_quiet():
            return
        params, self._pending_vad = self._pending_vad, None
        try:
            self._vad.set_params(params)
            logger.info(f"adaptive VAD: confidence={params.confidence} min_volume={params.min_volume}")
        except Exception as e:  # never break audio flow on a tuning failure
            logger.warning(f"adaptive VAD update failed: {e}")
