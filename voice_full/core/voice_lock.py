"""Voice Lock: local speaker verification ("My Voice Only" vs "All Voices").

Framework-free (no Pipecat imports) so every rule is unit-testable with a
scripted embedder. Privacy invariants:

* Enrollment audio is turned into ONE L2-normalised float32 vector and the PCM
  is dropped immediately. Nothing here ever touches disk, SQLite or the
  metrics JSONL.
* Voiceprints live only in RAM (`VoiceprintStore`), keyed by an ephemeral
  random token, and are zeroed when deleted, on disconnect, or after a TTL.
* All inference runs on the local CPU via sherpa-onnx. No cloud calls.
"""

from __future__ import annotations

import asyncio
import base64
import secrets
import threading
import time
from collections import deque
from dataclasses import dataclass
from typing import Protocol

import numpy as np
from loguru import logger

import config

MIN_ENROLL_CLIP_S = 1.2
MAX_ENROLL_CLIP_S = 10.0
MAX_ENROLL_CLIPS = 3
SELF_SIMILARITY_WARN = 0.40
SHORT_THRESHOLD_DROP = 0.08  # 0.30-0.55 s clips: a little more lenient
RECENT_THRESHOLD_DROP = 0.06  # < 0.85 s right after a verified turn
TOO_SHORT_S = 0.30


# ---------------------------------------------------------------- embedders
class SpeakerEmbedder(Protocol):
    def extract(self, samples: np.ndarray, sample_rate: int = 16000) -> np.ndarray:
        """Return an L2-normalised 1-D float32 speaker embedding."""


def l2_normalize(vec: np.ndarray) -> np.ndarray:
    vec = np.asarray(vec, dtype=np.float32).reshape(-1)
    return (vec / (np.linalg.norm(vec) + 1e-8)).astype(np.float32)


class SherpaSpeakerEmbedder:
    """sherpa-onnx ERes2Net speaker embedding extractor (CPU, local)."""

    def __init__(self, model_path=None, num_threads: int | None = None):
        import sherpa_onnx

        path = model_path or config.SPEAKER_MODEL_PATH
        if not path.exists():
            raise FileNotFoundError(f"speaker model missing: {path}")
        cfg = sherpa_onnx.SpeakerEmbeddingExtractorConfig(
            model=str(path),
            num_threads=num_threads or config.SPEAKER_NUM_THREADS,
            provider="cpu",
        )
        if not cfg.validate():
            raise ValueError(f"invalid speaker model config for {path}")
        self._extractor = sherpa_onnx.SpeakerEmbeddingExtractor(cfg)
        self._lock = threading.Lock()  # one extractor, shared across sessions
        self.dim = int(self._extractor.dim)

    def extract(self, samples: np.ndarray, sample_rate: int = 16000) -> np.ndarray:
        samples = np.ascontiguousarray(samples, dtype=np.float32)
        with self._lock:
            stream = self._extractor.create_stream()
            stream.accept_waveform(sample_rate, samples)
            stream.input_finished()
            if not self._extractor.is_ready(stream):
                raise ValueError("audio too short for a speaker embedding")
            vec = np.array(self._extractor.compute(stream), dtype=np.float32)
        return l2_normalize(vec)


def load_embedder() -> SherpaSpeakerEmbedder | None:
    """Load the speaker model once. Missing model -> None (All Voices only)."""
    try:
        emb = SherpaSpeakerEmbedder()
        logger.info(f"voice lock: speaker model loaded (dim={emb.dim}, local CPU)")
        return emb
    except FileNotFoundError:
        logger.warning(
            f"voice lock unavailable: {config.SPEAKER_MODEL_PATH.name} not found. "
            "Run `python setup_models.py`. Continuing in All Voices mode."
        )
    except Exception as e:
        logger.warning(f"voice lock unavailable ({e!r}); continuing in All Voices mode")
    return None


# ---------------------------------------------------------------- helpers
def cosine_similarity(a: np.ndarray, b: np.ndarray) -> float:
    a, b = l2_normalize(a), l2_normalize(b)
    return float(np.clip(np.dot(a, b), -1.0, 1.0))


def _rms(samples: np.ndarray) -> float:
    if samples.size == 0:
        return 0.0
    return float(np.sqrt(np.mean(np.square(samples, dtype=np.float64))))


def trim_silence(samples: np.ndarray, sample_rate: int = 16000, frame_ms: int = 30) -> np.ndarray:
    """Keep only voiced frames (energy relative to the clip's own loud part).
    Countdown silence / breaths otherwise dilute the speaker embedding."""
    n = int(sample_rate * frame_ms / 1000)
    if samples.size < n * 4:
        return samples
    frames = samples[: samples.size // n * n].reshape(-1, n)
    energy = np.sqrt(np.mean(np.square(frames, dtype=np.float64), axis=1))
    floor = max(config.VOICE_LOCK_ENROLL_MIN_RMS * 0.5, 0.2 * float(np.percentile(energy, 95)))
    keep = energy >= floor
    # Keep one frame of context on both sides of each voiced run.
    keep = keep | np.roll(keep, 1) | np.roll(keep, -1)
    out = frames[keep].reshape(-1)
    return out.astype(np.float32) if out.size >= int(0.5 * sample_rate) else samples


def check_clip_quality(samples: np.ndarray, sample_rate: int = 16000) -> tuple[bool, str]:
    duration = len(samples) / float(sample_rate)
    if duration < MIN_ENROLL_CLIP_S:
        return False, f"Clip too short ({duration:.1f} s). Please speak for about 3 seconds."
    if duration > MAX_ENROLL_CLIP_S:
        return False, f"Clip too long ({duration:.1f} s). Keep each sample under {MAX_ENROLL_CLIP_S:.0f} seconds."
    if _rms(samples) < config.VOICE_LOCK_ENROLL_MIN_RMS:
        return False, "Clip too quiet. Move closer to the mic and speak at a normal volume."
    return True, "ok"


def decode_pcm16_b64(data: str, max_seconds: float = MAX_ENROLL_CLIP_S + 1.0, sample_rate: int = 16000) -> np.ndarray:
    """base64 little-endian int16 mono PCM -> float32 [-1, 1]."""
    if not isinstance(data, str) or not data:
        raise ValueError("empty audio clip")
    if len(data) > int(max_seconds * sample_rate * 2 * 4 / 3) + 16:
        raise ValueError("audio clip too large")
    try:
        raw = base64.b64decode(data, validate=True)
    except Exception as e:
        raise ValueError("audio clip is not valid base64") from e
    if len(raw) % 2:
        raw = raw[:-1]
    return np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0


def compute_voiceprint(
    embedder: SpeakerEmbedder, clips: list[np.ndarray], sample_rate: int = 16000
) -> tuple[np.ndarray, dict]:
    """1-3 clips -> (L2-normalised centroid, info). Raises ValueError with a
    user-facing message on bad input. Callers drop the PCM right after."""
    if not clips:
        raise ValueError("No voice samples received.")
    if len(clips) > MAX_ENROLL_CLIPS:
        raise ValueError(f"At most {MAX_ENROLL_CLIPS} voice samples are allowed.")
    for i, clip in enumerate(clips, 1):
        ok, msg = check_clip_quality(clip, sample_rate)
        if not ok:
            raise ValueError(f"Sample {i}: {msg}")
    embs = [l2_normalize(embedder.extract(trim_silence(c, sample_rate), sample_rate)) for c in clips]
    pairs = [cosine_similarity(embs[i], embs[j]) for i in range(len(embs)) for j in range(i + 1, len(embs))]
    self_sim = round(float(np.mean(pairs)), 3) if pairs else 1.0
    centroid = l2_normalize(np.mean(np.stack(embs), axis=0))
    for e in embs:
        e.fill(0.0)
    info = {"enrolled": True, "clips_used": len(clips), "self_similarity": self_sim, "dim": int(centroid.size)}
    if pairs and self_sim < SELF_SIMILARITY_WARN:
        info["warning"] = "The two samples sound quite different. Re-record in a quieter spot for better accuracy."
    return centroid, info


# ---------------------------------------------------------------- engine
@dataclass
class VerificationResult:
    allowed: bool
    score: float | None
    reason: str
    duration_s: float


class VoiceLockEngine:
    """Per-session speaker lock. `enabled` = My Voice Only; False = All Voices."""

    def __init__(self, embedder: SpeakerEmbedder | None = None, threshold: float | None = None):
        self.embedder = embedder
        self.threshold = config.VOICE_LOCK_THRESHOLD if threshold is None else threshold
        self.enabled = False
        self.enrolled_embedding: np.ndarray | None = None
        self._anchor: np.ndarray | None = None  # as enrolled; adaptation never drifts far from it
        self.adapted_updates = 0
        self.self_similarity: float | None = None
        self.last_score: float | None = None
        self.last_verified: bool | None = None
        self.last_verified_at: float = 0.0
        self.blocked_count = 0
        self._lock = threading.Lock()

    # ------------------------------------------------------------ state
    @property
    def available(self) -> bool:
        return self.embedder is not None

    @property
    def enrolled(self) -> bool:
        return self.enrolled_embedding is not None

    @property
    def is_active_lock(self) -> bool:
        return self.enabled and self.enrolled and self.available

    def attach(self, embedding: np.ndarray, self_similarity: float | None = None) -> None:
        """Load a voiceprint computed elsewhere (the enroll endpoint) and lock."""
        with self._lock:
            self._wipe()
            self.enrolled_embedding = l2_normalize(embedding).copy()
            self._anchor = self.enrolled_embedding.copy()
            self.self_similarity = self_similarity
            self.enabled = True

    def set_enabled(self, enabled: bool) -> bool:
        """Toggle My Voice Only / All Voices. Locking needs a voiceprint."""
        self.enabled = bool(enabled) and self.enrolled
        return self.enabled

    def enroll_clips(self, clips: list[np.ndarray], sample_rate: int = 16000) -> dict:
        if self.embedder is None:
            raise RuntimeError("speaker model not loaded")
        centroid, info = compute_voiceprint(self.embedder, clips, sample_rate)
        self.attach(centroid, info["self_similarity"])
        return info

    def clear(self) -> None:
        with self._lock:
            self._wipe()

    def _wipe(self) -> None:
        for vec in (self.enrolled_embedding, self._anchor):
            if vec is not None:
                vec.fill(0.0)
        self.enrolled_embedding = None
        self._anchor = None
        self.adapted_updates = 0
        self.self_similarity = None
        self.enabled = False
        self.last_score = None
        self.last_verified = None
        self.last_verified_at = 0.0
        self.blocked_count = 0

    # ------------------------------------------------------------ verification
    def score(self, samples: np.ndarray, sample_rate: int = 16000) -> tuple[float, np.ndarray] | None:
        """Cosine score of one audio window vs the voiceprint. No side effects
        (safe to run for many overlapping windows in worker threads)."""
        enrolled = self.enrolled_embedding
        if enrolled is None or self.embedder is None or len(samples) < int(TOO_SHORT_S * sample_rate):
            return None
        try:
            emb = self.embedder.extract(samples, sample_rate)
        except Exception as e:
            logger.debug(f"voice lock: embedding skipped ({e})")
            return None
        return round(cosine_similarity(emb, enrolled), 3), emb

    def decide(
        self,
        scored: list[tuple[float, np.ndarray]],
        duration_s: float,
        now: float | None = None,
    ) -> VerificationResult:
        """One decision per spoken turn from the scores of its windows."""
        now = time.monotonic() if now is None else now
        duration = round(duration_s, 3)
        if not self.is_active_lock:
            return VerificationResult(True, None, "all_voices_mode", duration)
        recently = self.last_verified_at > 0 and (now - self.last_verified_at) <= config.VOICE_LOCK_RECENT_GRACE_S
        if duration < config.VOICE_LOCK_MIN_VERIFY_S:
            if scored:
                # A scorable short clip is always judged by its score (a little more
                # leniently), never waved through just because the owner spoke recently.
                thr = self.threshold - SHORT_THRESHOLD_DROP - (RECENT_THRESHOLD_DROP if recently else 0.0)
            elif recently:
                return VerificationResult(True, None, "short_grace", duration)
            elif config.VOICE_LOCK_STRICT:
                # No measurable voice at all: in strict mode that is not a pass
                # (quiet / distant bystanders used to slip through as "too_short").
                self.last_verified = False
                self.blocked_count += 1
                return VerificationResult(False, None, "unverified_short_blocked", duration)
            else:
                return VerificationResult(True, None, "too_short", duration)
        else:
            if not scored:
                if config.VOICE_LOCK_STRICT:
                    self.last_verified = False
                    self.blocked_count += 1
                    return VerificationResult(False, None, "unverified_blocked", duration)
                return VerificationResult(True, None, "verify_error", duration)
            thr = self.threshold - (RECENT_THRESHOLD_DROP if recently and duration < 0.85 else 0.0)

        best_score, best_emb = max(scored, key=lambda x: x[0])
        with self._lock:
            if self.enrolled_embedding is None:  # cleared while we computed
                return VerificationResult(True, None, "all_voices_mode", duration)
            self.last_score = best_score
            if best_score >= thr:
                self.last_verified = True
                self.last_verified_at = now
                if best_score >= self.threshold + config.VOICE_LOCK_ADAPT_MARGIN:
                    self._adapt(best_emb)
                return VerificationResult(True, best_score, "matched", duration)
            self.last_verified = False
            self.blocked_count += 1
            return VerificationResult(False, best_score, "speaker_mismatch", duration)

    def _adapt(self, emb: np.ndarray) -> None:
        """Nudge the voiceprint toward the live call channel (RAM only).
        Bounded: never moves below VOICE_LOCK_ADAPT_MIN_ANCHOR cosine to the
        enrolled voice, so it cannot drift to another speaker."""
        if not config.VOICE_LOCK_ADAPT or self._anchor is None or self.enrolled_embedding is None:
            return
        rate = config.VOICE_LOCK_ADAPT_RATE
        cand = l2_normalize((1.0 - rate) * self.enrolled_embedding + rate * l2_normalize(emb))
        if cosine_similarity(cand, self._anchor) < config.VOICE_LOCK_ADAPT_MIN_ANCHOR:
            return
        self.enrolled_embedding = cand  # swap, don't write into a vector worker threads may be reading
        self.adapted_updates += 1

    def verify(self, samples: np.ndarray, sample_rate: int = 16000, now: float | None = None) -> VerificationResult:
        """Score + decide for a single clip."""
        now = time.monotonic() if now is None else now
        duration = len(samples) / float(sample_rate)
        if not self.is_active_lock:
            return VerificationResult(True, None, "all_voices_mode", round(duration, 3))
        if duration < TOO_SHORT_S:
            return self.decide([], duration, now)  # too short to embed: grace or strict block
        scored = self.score(samples, sample_rate)
        return self.decide([scored] if scored else [], duration, now)


# ---------------------------------------------------------------- RAM store
class VoiceprintStore:
    """Thread-safe RAM-only token -> voiceprint map. Never persisted."""

    def __init__(self):
        self._items: dict[str, tuple[np.ndarray, float, float | None]] = {}
        self._attached: set[str] = set()
        self._lock = threading.Lock()

    def put(self, embedding: np.ndarray, self_similarity: float | None = None, now: float | None = None) -> str:
        token = secrets.token_urlsafe(16)
        with self._lock:
            self._items[token] = (l2_normalize(embedding).copy(), time.monotonic() if now is None else now, self_similarity)
        return token

    def get(self, token: str | None) -> tuple[np.ndarray, float, float | None] | None:
        if not token:
            return None
        with self._lock:
            return self._items.get(token)

    def mark_attached(self, token: str) -> None:
        with self._lock:
            if token in self._items:
                self._attached.add(token)

    def pop(self, token: str | None) -> tuple[np.ndarray, float, float | None] | None:
        if not token:
            return None
        with self._lock:
            self._attached.discard(token)
            return self._items.pop(token, None)

    def delete(self, token: str | None) -> bool:
        item = self.pop(token)
        if item is None:
            return False
        item[0].fill(0.0)
        return True

    def prune_expired(self, ttl_s: float = 1800.0, now: float | None = None) -> int:
        """Drop tokens that were never attached to a call and are older than ttl_s."""
        now = time.monotonic() if now is None else now
        with self._lock:
            stale = [t for t, (_, created, _) in self._items.items() if t not in self._attached and now - created > ttl_s]
        return sum(self.delete(t) for t in stale)

    def __len__(self) -> int:
        with self._lock:
            return len(self._items)

    def __contains__(self, token: object) -> bool:
        with self._lock:
            return token in self._items


VOICEPRINTS = VoiceprintStore()  # process-wide, shared by the HTTP endpoints and live sessions


# ---------------------------------------------------------------- live collector
@dataclass
class _Window:
    t_end: float  # monotonic time the window's last audio arrived
    task: asyncio.Future


class VoiceLockCollector:
    """Scores the live call audio in overlapping windows WHILE the user talks,
    so each STT final can be judged from its own audio with ~0 ms extra wait.

    * Voiced = chunk energy above max(SPEECH_RMS, NOISE_RATIO x noise floor),
      the floor being a low percentile of recent levels, so room noise /
      auto-gain hiss doesn't count as speech.
    * Every HOP_S of new voiced audio, the latest WINDOW_S of voiced audio is
      scored in a worker thread (only one in flight).
    * A final is judged from the windows that ended since the previous final;
      a short turn with no window yet gets one scored on the spot.
    Audio is kept only in a few-seconds RAM ring.
    """

    def __init__(
        self,
        engine: VoiceLockEngine,
        *,
        sample_rate: int = 16000,
        sample_s: float | None = None,
        window_s: float | None = None,
        hop_s: float | None = None,
        speech_rms: float | None = None,
        noise_ratio: float | None = None,
        ring_s: float = 6.0,
    ):
        self.engine = engine
        self.sample_rate = sample_rate
        self.first_samples = int((config.VOICE_LOCK_SAMPLE_S if sample_s is None else sample_s) * sample_rate)
        self.window_samples = int((config.VOICE_LOCK_WINDOW_S if window_s is None else window_s) * sample_rate)
        self.hop_samples = int((config.VOICE_LOCK_HOP_S if hop_s is None else hop_s) * sample_rate)
        self.speech_rms = config.VOICE_LOCK_SPEECH_RMS if speech_rms is None else speech_rms
        self.noise_ratio = config.VOICE_LOCK_NOISE_RATIO if noise_ratio is None else noise_ratio
        self.ring_samples = int(ring_s * sample_rate)
        self.noise_floor: float | None = None
        self._levels: deque[float] = deque(maxlen=150)  # ~3 s of 20 ms chunks
        self._ring: deque[np.ndarray] = deque()
        self._ring_len = 0
        self._since_final = 0  # voiced samples since the last final (turn length)
        self._since_window = 0  # voiced samples since the last scored window
        self._windows: deque[_Window] = deque(maxlen=24)
        self._inflight: asyncio.Future | None = None
        self._last_final_at = 0.0

    # ------------------------------------------------------------ feeding
    def _is_voiced(self, level: float) -> bool:
        """Noise floor = 20th percentile of the last ~3 s of chunk levels. Speech
        has pauses between words, so the low percentile stays at room noise
        even while someone talks; steady noise / auto-gain hiss never counts."""
        self._levels.append(level)
        if len(self._levels) < 25:
            nf = self.speech_rms  # warm-up: only clearly loud audio counts
        else:
            nf = float(np.percentile(self._levels, 20))
        self.noise_floor = nf
        return level >= max(self.speech_rms, nf * self.noise_ratio)

    def feed(self, samples: np.ndarray, level: float, now: float | None = None) -> None:
        if not self.engine.is_active_lock:
            return
        now = time.monotonic() if now is None else now
        if not self._is_voiced(level):
            return
        chunk = np.array(samples, dtype=np.float32, copy=True)
        self._ring.append(chunk)
        self._ring_len += len(chunk)
        while self._ring_len - len(self._ring[0]) >= self.ring_samples:
            self._ring_len -= len(self._ring.popleft())
        self._since_final += len(chunk)
        self._since_window += len(chunk)
        ready = self._since_final >= self.first_samples and self._since_window >= self.hop_samples
        if ready and (self._inflight is None or self._inflight.done()):
            self._launch(min(self.window_samples, self._since_final), now)

    def _tail(self, n: int) -> np.ndarray:
        out: list[np.ndarray] = []
        got = 0
        for c in reversed(self._ring):
            if got >= n:
                break
            out.append(c)
            got += len(c)
        if not out:
            return np.zeros(0, dtype=np.float32)
        return np.concatenate(out[::-1])[-n:]

    def _launch(self, n: int, now: float) -> asyncio.Future:
        samples = self._tail(n)
        self._since_window = 0
        loop = asyncio.get_running_loop()
        task = loop.create_task(asyncio.to_thread(self.engine.score, samples, self.sample_rate))
        self._inflight = task
        self._windows.append(_Window(now, task))
        return task

    def reset(self) -> None:
        for w in self._windows:
            if not w.task.done():
                w.task.cancel()
        self._windows.clear()
        self._ring.clear()
        self._ring_len = self._since_final = self._since_window = 0
        self._inflight = None

    # ------------------------------------------------------------ decision
    async def result_for_final(self, timeout: float | None = None, now: float | None = None) -> VerificationResult:
        if not self.engine.is_active_lock:
            return VerificationResult(True, None, "all_voices_mode", 0.0)
        timeout = config.VOICE_LOCK_WAIT_TIMEOUT_S if timeout is None else timeout
        now = time.monotonic() if now is None else now
        duration = self._since_final / self.sample_rate
        windows = [w for w in self._windows if w.t_end >= self._last_final_at]
        if not windows and self._since_final >= int(TOO_SHORT_S * self.sample_rate):
            windows = [_Window(now, self._launch(min(self.window_samples, self._since_final), now))]
        self._last_final_at = now
        self._since_final = 0
        if not windows:
            # Nothing voiced since the last final: judge like a very short turn.
            return self.engine.decide([], 0.0, now)

        pending = [w.task for w in windows if not w.task.done()]
        if pending:
            done, _ = await asyncio.wait([asyncio.shield(t) for t in pending], timeout=timeout)
            if not done and not any(w.task.done() for w in windows):
                if config.VOICE_LOCK_STRICT and duration >= config.VOICE_LOCK_MIN_VERIFY_S:
                    logger.warning(f"voice lock: no score within {timeout}s; blocking turn (strict)")
                    self.engine.blocked_count += 1
                    return VerificationResult(False, None, "verify_timeout_blocked", round(duration, 3))
                logger.warning(f"voice lock: no score within {timeout}s; allowing short turn")
                return VerificationResult(True, None, "verify_timeout", round(duration, 3))
        scored = []
        for w in windows:
            if w.task.done() and not w.task.cancelled() and w.task.exception() is None and w.task.result():
                scored.append(w.task.result())
        return self.engine.decide(scored, duration, now)
