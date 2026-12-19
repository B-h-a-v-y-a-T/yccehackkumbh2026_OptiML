"""Live background-noise suppressor (Person 4 integration)."""

from __future__ import annotations

import numpy as np
import pytest
from pipecat.audio.vad.vad_analyzer import VADParams

from core.noise_suppressor import NoiseGate, rms_to_dbfs
from noise_suppressor import BackgroundNoiseSuppressor, tightened_vad_params

SR = 16000
CHUNK = SR // 50  # 20 ms


def _noise(rms: float, seconds: float, seed: int = 0) -> np.ndarray:
    rng = np.random.default_rng(seed)
    return rng.normal(0.0, rms, int(SR * seconds))


def _tone(rms: float, seconds: float, freq: float = 220.0) -> np.ndarray:
    t = np.arange(int(SR * seconds)) / SR
    return np.sqrt(2) * rms * np.sin(2 * np.pi * freq * t)


def _pcm(x: np.ndarray) -> bytes:
    return np.clip(x, -32768, 32767).astype(np.int16).tobytes()


def _rms(b: bytes) -> float:
    a = np.frombuffer(b, dtype=np.int16).astype(np.float64)
    return float(np.sqrt(np.mean(a * a)))


def _feed(gate: NoiseGate, x: np.ndarray):
    out, updates = [], []
    data = _pcm(x)
    step = CHUNK * 2
    for i in range(0, len(data), step):
        o, u = gate.process(data[i : i + step], SR, 1)
        out.append(o)
        if u:
            updates.append(u)
    return b"".join(out), updates


def test_background_noise_is_attenuated_speech_passes():
    gate = NoiseGate(enabled=True, attenuation_db=24, hangover_ms=200, window_s=4.0)
    _feed(gate, _noise(80, 2.0))  # learn the room
    noisy_out, _ = _feed(gate, _noise(80, 1.0, seed=1))
    assert _rms(noisy_out) < 80 * 0.15  # ~-24 dB
    speech = _tone(3000, 0.6) + _noise(80, 0.6, seed=2)
    speech_out, _ = _feed(gate, speech)
    assert _rms(speech_out) > 0.9 * _rms(_pcm(speech))


def test_hangover_keeps_word_tails():
    gate = NoiseGate(enabled=True, hangover_ms=300)
    _feed(gate, _noise(60, 2.0))
    _feed(gate, _tone(3000, 0.3))
    tail_out, _ = _feed(gate, _noise(60, 0.2, seed=3))  # inside 300 ms hangover
    assert _rms(tail_out) > 40


def test_loud_room_switches_to_auditorium_profile():
    gate = NoiseGate(enabled=True, profile_eval_s=0.5, profile_stable_evals=2)
    _, updates = _feed(gate, _noise(4000, 4.0))  # ~ -18 dBFS floor
    assert updates and updates[-1].profile == "auditorium_0db"
    assert gate.stats()["noise_profile"] == "auditorium_0db"
    assert rms_to_dbfs(gate.tracker.ambient_rms()) > -22


def test_disabled_is_passthrough():
    gate = NoiseGate(enabled=False)
    data = _pcm(_noise(500, 0.1))
    out, upd = gate.process(data, SR, 1)
    assert out == data and upd is None


def test_vad_is_only_ever_tightened():
    base = VADParams(confidence=0.7, start_secs=0.12, stop_secs=0.4, min_volume=0.7)
    quiet = tightened_vad_params({"confidence": 0.55, "min_volume": 0.45}, base)
    assert (quiet.confidence, quiet.min_volume) == (0.7, 0.7)
    loud = tightened_vad_params({"confidence": 0.85, "min_volume": 0.8, "stop_secs": 0.9}, base)
    assert (loud.confidence, loud.min_volume) == (0.85, 0.8)
    assert loud.start_secs == 0.12 and loud.stop_secs == 0.4


class _FakeVAD:
    def __init__(self):
        self.params = VADParams(confidence=0.7, start_secs=0.12, stop_secs=0.4, min_volume=0.7)
        self.calls = []

    def set_params(self, p):
        self.calls.append(p)
        self.params = p


@pytest.mark.asyncio
async def test_adapter_defers_vad_update_until_student_is_silent():
    from core.session import VoiceSession
    from noise_suppressor import SuppressorUpdate

    session = VoiceSession()
    sent = []

    async def emit(ev):
        sent.append(ev)

    session.emit = emit  # type: ignore[assignment]
    vad = _FakeVAD()
    sup = BackgroundNoiseSuppressor(session, vad_analyzer=vad, gate=NoiseGate(enabled=True))
    session.vad_speaking = True
    sup.gate.profile = "auditorium_0db"  # NoiseGate sets this before returning an update
    await sup._on_profile_change(
        SuppressorUpdate(profile="auditorium_0db", ambient_dbfs=-15.0, vad={"confidence": 0.85, "min_volume": 0.8})
    )
    sup._maybe_apply_vad()
    assert vad.calls == []  # mid-speech: never reset VAD state
    session.vad_speaking = False
    sup._maybe_apply_vad()
    assert vad.calls and vad.calls[0].confidence == 0.85
    assert any(e.get("wake_event") == "NOISE_PROFILE_AUDITORIUM_0DB" for e in sent)
    assert session.telemetry()["noise_profile"] == "auditorium_0db"
