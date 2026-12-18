"""Two-state privacy engine: PRIVACY_STANDBY (local KWS only) <-> ACTIVE_SESSION.

Framework-free: `PrivacyWakeWordGate` (Pipecat) is a thin adapter over this.
The invariant that matters most for the demo: in PRIVACY_STANDBY, `process()`
never returns audio to forward, so `cloud_audio_bytes_sent` cannot grow.
"""

from __future__ import annotations

import time
from collections import deque
from dataclasses import dataclass, field
from typing import Protocol

import numpy as np
from loguru import logger

import config
from core import events
from core.session import VoiceSession


class KeywordSpotter(Protocol):
    def accept(self, samples: np.ndarray) -> str | None:
        """Feed float32 [-1, 1] mono samples; return keyword text on detection."""

    def reset(self) -> None: ...


def pcm16_to_float32(pcm: bytes) -> np.ndarray:
    if not pcm:
        return np.zeros(0, dtype=np.float32)
    return np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768.0


def rms(samples: np.ndarray) -> float:
    if samples.size == 0:
        return 0.0
    return float(np.sqrt(np.mean(np.square(samples, dtype=np.float64))))


class RingBuffer:
    """Fixed-length in-RAM PCM ring (never touches disk)."""

    def __init__(self, seconds: float, sample_rate: int = config.SAMPLE_RATE):
        self.capacity = int(seconds * sample_rate) * 2  # bytes (int16)
        self._chunks: deque[tuple[bytes, float]] = deque()  # (pcm, rms)
        self._size = 0

    def push(self, pcm: bytes, level: float) -> None:
        self._chunks.append((pcm, level))
        self._size += len(pcm)
        while self._size > self.capacity and self._chunks:
            old, _ = self._chunks.popleft()
            self._size -= len(old)

    def tail(self, ms: int, sample_rate: int = config.SAMPLE_RATE) -> list[tuple[bytes, float]]:
        want = int(ms * sample_rate / 1000) * 2
        out: list[tuple[bytes, float]] = []
        got = 0
        for pcm, lvl in reversed(self._chunks):
            if got >= want:
                break
            out.append((pcm, lvl))
            got += len(pcm)
        out.reverse()
        return out

    def recent_peak_rms(self, ms: int) -> float:
        return max((lvl for _, lvl in self.tail(ms)), default=0.0)

    def clear(self) -> None:
        self._chunks.clear()
        self._size = 0

    @property
    def size_bytes(self) -> int:
        return self._size


@dataclass
class GateResult:
    forward: list[bytes] = field(default_factory=list)
    woke: bool = False
    keyword: str | None = None
    rejected: str | None = None  # reason a KWS hit was rejected (false-trigger guard)


class WakeEngine:
    def __init__(self, session: VoiceSession, spotter: KeywordSpotter | None):
        self.session = session
        self.spotter = spotter
        self.ring = RingBuffer(config.RING_BUFFER_SECONDS)
        self._last_wake_at = -1e9
        self._last_sound_at = -1e9
        self._last_activity = time.monotonic()
        self.kws_frames_processed = 0
        self.kws_frames_skipped = 0
        self.false_triggers_rejected = 0

    # ------------------------------------------------------------------ state
    @property
    def state(self) -> str:
        return self.session.session_state

    def touch(self, now: float | None = None) -> None:
        self._last_activity = time.monotonic() if now is None else now

    # ------------------------------------------------------------------ audio
    def process(self, pcm: bytes, now: float | None = None) -> GateResult:
        now = time.monotonic() if now is None else now
        if self.session.session_state == events.ACTIVE_SESSION:
            return self._forward([pcm])
        return self._standby(pcm, now)

    def _forward(self, chunks: list[bytes]) -> GateResult:
        # The ONLY place that accounts for audio leaving towards the cloud.
        assert self.session.session_state == events.ACTIVE_SESSION
        for c in chunks:
            self.session.cloud_audio_bytes_sent += len(c)
        return GateResult(forward=chunks)

    def _standby(self, pcm: bytes, now: float) -> GateResult:
        samples = pcm16_to_float32(pcm)
        level = rms(samples)
        self.ring.push(pcm, level)
        if self.spotter is None:
            self.kws_frames_skipped += 1
            return GateResult()
        if level >= config.RMS_FLOOR:
            self._last_sound_at = now
        elif (now - self._last_sound_at) * 1000 > config.KWS_SILENCE_TAIL_MS:
            # Long digital silence: skip (CPU). Short silence right after speech
            # is still fed, or a final "Edi" + pause is never confirmed.
            self.kws_frames_skipped += 1
            return GateResult()
        self.kws_frames_processed += 1
        try:
            hit = self.spotter.accept(samples)
        except Exception as e:  # KWS must never crash the audio path
            logger.warning(f"KWS error: {e}")
            return GateResult()
        if not hit:
            return GateResult()
        # ---- anti-false-trigger guards
        if (now - self._last_wake_at) * 1000 < config.COOLDOWN_MS:
            self.false_triggers_rejected += 1
            return GateResult(rejected="cooldown")
        if self.ring.recent_peak_rms(600) < config.WAKE_MIN_SPEECH_RMS:
            self.false_triggers_rejected += 1
            logger.debug(f"KWS hit '{hit}' rejected: too quiet")
            return GateResult(rejected="low_energy")
        return self.wake(keyword=hit, now=now)

    # ------------------------------------------------------------------ transitions
    def wake(self, keyword: str = "FORCE_WAKE", now: float | None = None) -> GateResult:
        now = time.monotonic() if now is None else now
        if self.session.session_state == events.ACTIVE_SESSION:
            return GateResult()
        self._last_wake_at = now
        self.session.session_state = events.ACTIVE_SESSION
        self.session.session_epoch += 1
        self.session.epoch_final_count = 0
        self.touch(now)
        if self.spotter is not None:
            self.spotter.reset()  # KWS now paused: not fed again until standby
        # One-shot utterance preservation: speech right after the trigger.
        # KWS fires ~100-300 ms after the keyword ends. If the student is STILL
        # talking at the trigger instant ("Edi, Kirchhoff's..."), forward the
        # whole tail so the first word is never clipped (any "Edi" remnant is
        # stripped from the transcript downstream). If the last ~150 ms are
        # quiet ("Edi" + pause), forward nothing and wait cleanly.
        tail = self.ring.tail(config.POST_WAKE_TAIL_MS)
        still_talking = self.ring.recent_peak_rms(150) >= config.POST_WAKE_SPEECH_RMS
        self.ring.clear()
        carry = [pcm for pcm, _ in tail]
        has_speech = still_talking
        logger.info(
            f"WAKE ({keyword}) epoch={self.session.session_epoch} "
            f"carry={'%d ms speech' % config.POST_WAKE_TAIL_MS if has_speech else 'none'}"
        )
        res = self._forward(carry) if (has_speech and keyword != "FORCE_WAKE") else GateResult()
        res.woke = True
        res.keyword = keyword
        return res

    def sleep(self, reason: str = "manual") -> bool:
        if self.session.session_state == events.PRIVACY_STANDBY:
            return False
        if reason == "idle_timeout" and self.session.epoch_final_count == 0:
            self.session.log_false_wake(reason)
        self.session.session_state = events.PRIVACY_STANDBY
        self.session.reset_for_standby()
        self.ring.clear()
        if self.spotter is not None:
            self.spotter.reset()
        logger.info("SLEEP -> PRIVACY_STANDBY (cloud audio blocked)")
        return True

    def idle_expired(self, now: float | None = None) -> bool:
        if self.session.session_state != events.ACTIVE_SESSION:
            return False
        now = time.monotonic() if now is None else now
        if self.session.bot_speaking or self.session.user_speaking or self.session.terminator_turn_open:
            self._last_activity = now
            return False
        return (now - self._last_activity) >= config.IDLE_SLEEP_SECONDS


class SherpaKeywordSpotter:
    """sherpa-onnx zipformer KWS (~3.3 MB, CPU, no API key)."""

    def __init__(self, model_dir=config.KWS_MODEL_DIR):
        import sherpa_onnx  # local import: optional at test time

        d = model_dir

        def pick(*patterns: str) -> str:
            for pat in patterns:
                hits = sorted(d.glob(pat))
                if hits:
                    return str(hits[0])
            raise FileNotFoundError(f"None of {patterns} in {d}. Run `python setup_models.py`.")

        self._kws = sherpa_onnx.KeywordSpotter(
            tokens=pick("tokens.txt"),
            encoder=pick("encoder*.int8.onnx", "encoder*.onnx"),
            decoder=pick("decoder*.onnx"),  # decoder stays fp32 (int8 decoder hurts KWS)
            joiner=pick("joiner*.int8.onnx", "joiner*.onnx"),
            keywords_file=str(config.KWS_KEYWORDS_FILE),
            num_threads=config.KWS_NUM_THREADS,
            keywords_score=config.KWS_KEYWORDS_SCORE,
            keywords_threshold=config.KWS_KEYWORDS_THRESHOLD,
            provider="cpu",
        )
        self._stream = self._kws.create_stream()

    def accept(self, samples: np.ndarray) -> str | None:
        self._stream.accept_waveform(config.SAMPLE_RATE, samples)
        while self._kws.is_ready(self._stream):
            self._kws.decode_stream(self._stream)
            result = self._kws.get_result(self._stream)
            if result:
                self._kws.reset_stream(self._stream)
                return str(result)
        return None

    def reset(self) -> None:
        self._stream = self._kws.create_stream()
