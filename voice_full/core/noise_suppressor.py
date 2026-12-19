"""Live background-noise suppressor (framework-free core).

Brings Person 4's offline noise-resilience work (``fallback_eval/``) into the
live voice pipeline:

* ``AmbientNoiseTracker`` keeps a rolling estimate of the room's noise floor
  using the same low-percentile frame-RMS method as
  ``fallback_eval.offline_fallback.estimate_ambient_noise_dbfs``.
* ``NoiseGate`` soft-gates audio: 20 ms sub-frames that stay below
  ``max(profile.min_rms, ambient_rms * profile.margin)`` (Person 4's adaptive
  speech-activity threshold) are attenuated by ``NOISE_GATE_ATTENUATION_DB``.
  Speech opens the gate instantly; a hangover keeps it open across short
  pauses so word tails and a crisp "Done" are never clipped.
* ``recommend_vad_params`` / ``NOISE_PROFILES`` come straight from
  ``fallback_eval`` and pick the noise profile (standard / noisy hall /
  auditorium) used to tighten Silero VAD live.
"""

from __future__ import annotations

import math
import sys
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

import config

# fallback_eval/ lives at the repo root (one level above voice_full/).
_REPO_ROOT = Path(__file__).resolve().parents[2]
if str(_REPO_ROOT) not in sys.path:
    sys.path.append(str(_REPO_ROOT))

try:  # Person 4 drop-in package (stdlib-only).
    from fallback_eval.offline_fallback import NOISE_PROFILES, recommend_vad_params
except Exception:  # pragma: no cover - keep the live bot running without it
    NOISE_PROFILES = {
        "standard_10db": {"min_rms": 250.0, "margin_db": 5.0},
        "noisy_hall_5db": {"min_rms": 600.0, "margin_db": 5.5},
        "auditorium_0db": {"min_rms": 1100.0, "margin_db": 6.0},
    }

    def recommend_vad_params(ambient_noise_dbfs: float) -> dict[str, Any]:
        dbfs = float(ambient_noise_dbfs)
        if dbfs <= -34.0:
            return {"profile": "standard_10db", "ambient_noise_dbfs": round(dbfs, 2),
                    "confidence": 0.55, "min_volume": 0.45, "min_words": 1, "stop_secs": 0.30}
        if dbfs <= -22.0:
            return {"profile": "noisy_hall_5db", "ambient_noise_dbfs": round(dbfs, 2),
                    "confidence": 0.72, "min_volume": 0.65, "min_words": 2, "stop_secs": 0.35}
        return {"profile": "auditorium_0db", "ambient_noise_dbfs": round(dbfs, 2),
                "confidence": 0.85, "min_volume": 0.80, "min_words": 3, "stop_secs": 0.40}


PCM16_MAX = 32767.0
SUBFRAME_MS = 20


def rms_to_dbfs(rms: float) -> float:
    return round(max(-96.0, min(0.0, 20.0 * math.log10(max(rms, 1e-3) / PCM16_MAX))), 2)


class AmbientNoiseTracker:
    """Rolling noise floor: low percentile of recent 20 ms frame RMS values."""

    def __init__(self, window_s: float, percentile_pct: float = 20.0, warmup_s: float = 0.8):
        self._rms: deque[float] = deque(maxlen=max(10, int(window_s * 1000 / SUBFRAME_MS)))
        self._percentile = percentile_pct
        self._warmup_frames = max(1, int(warmup_s * 1000 / SUBFRAME_MS))

    def add(self, rms: float) -> None:
        self._rms.append(rms)

    @property
    def ready(self) -> bool:
        return len(self._rms) >= self._warmup_frames

    def ambient_rms(self) -> float:
        if not self._rms:
            return 0.0
        return float(np.percentile(np.fromiter(self._rms, dtype=np.float64), self._percentile))

    def ambient_dbfs(self) -> float:
        return rms_to_dbfs(self.ambient_rms())


@dataclass
class SuppressorUpdate:
    """Returned by ``NoiseGate.process`` when the noise profile changed."""

    profile: str
    ambient_dbfs: float
    vad: dict[str, Any] = field(default_factory=dict)


class NoiseGate:
    """Adaptive soft noise gate with profile tracking. Works on int16 PCM bytes."""

    def __init__(
        self,
        *,
        enabled: bool = config.NOISE_SUPPRESSOR_ENABLED,
        attenuation_db: float = config.NOISE_GATE_ATTENUATION_DB,
        hangover_ms: int = config.NOISE_GATE_HANGOVER_MS,
        window_s: float = config.NOISE_FLOOR_WINDOW_S,
        profile_eval_s: float = 1.0,
        profile_stable_evals: int = 2,
    ):
        self.enabled = enabled
        self.tracker = AmbientNoiseTracker(window_s)
        self.floor_gain = 10.0 ** (-abs(attenuation_db) / 20.0)
        self.hangover_frames = max(1, int(hangover_ms / SUBFRAME_MS))
        self.profile = "standard_10db"
        self.vad_params: dict[str, Any] = recommend_vad_params(-60.0)
        self.gate_open = True
        self._hold = 0
        self._gain = 1.0
        self._eval_every = max(1, int(profile_eval_s * 1000 / SUBFRAME_MS))
        self._since_eval = 0
        self._stable_needed = max(1, profile_stable_evals)
        self._candidate: str | None = None
        self._candidate_count = 0
        self.suppressed_frames = 0
        self.total_frames = 0

    def threshold_rms(self) -> float:
        cfg = NOISE_PROFILES.get(self.profile, NOISE_PROFILES["standard_10db"])
        margin = 10.0 ** (cfg["margin_db"] / 20.0)
        return max(cfg["min_rms"], self.tracker.ambient_rms() * margin)

    def reset(self) -> None:
        """Re-open the gate (e.g. on sleep/wake); keep the learnt noise floor."""
        self._hold = 0
        self.gate_open = True
        self._gain = 1.0

    def _evaluate_profile(self) -> SuppressorUpdate | None:
        rec = recommend_vad_params(self.tracker.ambient_dbfs())
        prof = str(rec["profile"])
        if prof == self.profile:
            self._candidate, self._candidate_count = None, 0
            return None
        if prof != self._candidate:
            self._candidate, self._candidate_count = prof, 0
        self._candidate_count += 1
        if self._candidate_count < self._stable_needed:
            return None
        self.profile, self.vad_params = prof, rec
        self._candidate, self._candidate_count = None, 0
        return SuppressorUpdate(profile=prof, ambient_dbfs=float(rec["ambient_noise_dbfs"]), vad=rec)

    def process(self, audio: bytes, sample_rate: int, num_channels: int = 1) -> tuple[bytes, SuppressorUpdate | None]:
        """Gate one chunk of interleaved int16 PCM. Returns (audio, profile_update)."""
        if not self.enabled or not audio:
            return audio, None
        samples = np.frombuffer(audio, dtype=np.int16)
        if samples.size == 0 or num_channels < 1:
            return audio, None
        sub = max(1, int(sample_rate * SUBFRAME_MS / 1000)) * num_channels
        out = samples.astype(np.float32)
        update: SuppressorUpdate | None = None
        for start in range(0, samples.size, sub):
            seg = out[start : start + sub]
            rms = float(np.sqrt(np.mean(seg * seg))) if seg.size else 0.0
            self.tracker.add(rms)
            self.total_frames += 1
            if not self.tracker.ready:
                continue  # warm-up: pass through untouched while we learn the room
            if rms >= self.threshold_rms():
                self._hold = self.hangover_frames
            elif self._hold > 0:
                self._hold -= 1
            self.gate_open = self._hold > 0
            target = 1.0 if self.gate_open else self.floor_gain
            if not self.gate_open:
                self.suppressed_frames += 1
            if target != self._gain or self._gain != 1.0:
                # Linear ramp across the sub-frame: no clicks at gate edges.
                ramp = np.linspace(self._gain, target, num=seg.size, endpoint=True, dtype=np.float32)
                out[start : start + sub] = seg * ramp
                self._gain = target
            self._since_eval += 1
            if self._since_eval >= self._eval_every:
                self._since_eval = 0
                update = self._evaluate_profile() or update
        np.clip(out, -32768, 32767, out=out)
        return out.astype(np.int16).tobytes(), update

    def stats(self) -> dict[str, Any]:
        return {
            "noise_profile": self.profile,
            "ambient_noise_dbfs": self.tracker.ambient_dbfs() if self.tracker.ready else None,
            "noise_gate_open": self.gate_open,
            "noise_suppressed_pct": round(100.0 * self.suppressed_frames / max(1, self.total_frames), 1),
        }
