import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from core.metrics_log import MetricsLogger  # noqa: E402
from core.session import VoiceSession  # noqa: E402


class EventSink:
    def __init__(self):
        self.events: list[dict] = []
        self.audio: list[bytes] = []

    async def emit(self, ev):
        self.events.append(ev)

    async def play(self, pcm):
        self.audio.append(pcm)

    def of(self, type_):
        return [e for e in self.events if e["type"] == type_]


@pytest.fixture
def sink():
    return EventSink()


@pytest.fixture
def session(tmp_path, sink):
    s = VoiceSession(mode="cloud", metrics=MetricsLogger(tmp_path / "session_metrics.jsonl"))
    s.set_emitter(sink.emit)
    s.set_audio_player(sink.play)
    return s


def pcm_tone(ms: int, amp: float = 0.3, freq: float = 220.0) -> bytes:
    n = int(16000 * ms / 1000)
    t = np.arange(n) / 16000
    return (np.sin(2 * np.pi * freq * t) * amp * 32767).astype(np.int16).tobytes()


def pcm_silence(ms: int) -> bytes:
    return bytes(int(16000 * ms / 1000) * 2)


def pcm_noise(ms: int, amp: float = 0.2, seed: int = 0) -> bytes:
    rng = np.random.default_rng(seed)
    n = int(16000 * ms / 1000)
    return (np.clip(rng.normal(0, amp, n), -1, 1) * 32767).astype(np.int16).tobytes()


class ScriptedSpotter:
    """Fires on the Nth accepted frame(s); records how often KWS ran."""

    def __init__(self, fire_on: set[int] | None = None, keyword="EDI", raise_on: set[int] | None = None):
        self.fire_on = fire_on or set()
        self.raise_on = raise_on or set()
        self.keyword = keyword
        self.calls = 0
        self.resets = 0

    def accept(self, samples):
        self.calls += 1
        if self.calls in self.raise_on:
            raise RuntimeError("onnx boom")
        return self.keyword if self.calls in self.fire_on else None

    def reset(self):
        self.resets += 1
