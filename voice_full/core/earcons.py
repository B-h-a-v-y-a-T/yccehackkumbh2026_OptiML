"""Pre-loaded in-memory wake / sleep earcons (16 kHz mono int16 PCM)."""

from __future__ import annotations

import wave
from pathlib import Path

import numpy as np

import config


def synth_chime(freqs: tuple[float, ...], duration_ms: int, gain: float = 0.35) -> bytes:
    sr = config.SAMPLE_RATE
    n = int(sr * duration_ms / 1000)
    t = np.arange(n) / sr
    seg = max(1, n // len(freqs))
    wave_ = np.zeros(n, dtype=np.float64)
    for i, f in enumerate(freqs):
        a, b = i * seg, n if i == len(freqs) - 1 else (i + 1) * seg
        wave_[a:b] = np.sin(2 * np.pi * f * t[a:b])
    # Short raised-cosine attack/release so it never clicks.
    ramp = max(1, int(sr * 0.003))
    env = np.ones(n)
    env[:ramp] = 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, ramp))
    env[-ramp:] = env[:ramp][::-1]
    return (wave_ * env * gain * 32767).astype(np.int16).tobytes()


def wake_chime() -> bytes:
    return synth_chime((1320.0, 1760.0), duration_ms=28)


def sleep_chime() -> bytes:
    return synth_chime((880.0, 587.0), duration_ms=120, gain=0.25)


def write_wav(path: Path, pcm: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(config.SAMPLE_RATE)
        w.writeframes(pcm)


def load_wav_pcm(path: Path) -> bytes | None:
    try:
        with wave.open(str(path), "rb") as w:
            if w.getframerate() != config.SAMPLE_RATE or w.getnchannels() != 1 or w.getsampwidth() != 2:
                return None
            return w.readframes(w.getnframes())
    except (FileNotFoundError, wave.Error, EOFError):
        return None


def load_earcons() -> tuple[bytes, bytes]:
    wake = load_wav_pcm(config.EARCON_DIR / "wake.wav") or wake_chime()
    sleep = load_wav_pcm(config.EARCON_DIR / "sleep.wav") or sleep_chime()
    return wake, sleep
