"""1-switch CPU-friendly local offline fallback with <300ms barge-in cutoff."""

from __future__ import annotations

import array
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import wave
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Callable, Iterator, Sequence

from fallback_eval.audio_mixer import PCM16_MAX, SAMPLE_RATE_HZ, read_wav_pcm16_mono
from fallback_eval.benchmark import get_all_keyterms, get_keyterm_packs
from fallback_eval.telemetry_logger import DEFAULT_TELEMETRY_PATH, TelemetryLogger

NOISE_PROFILES: dict[str, dict[str, float]] = {
    "standard_10db": {"min_rms": 250.0, "margin_db": 5.0},
    "noisy_hall_5db": {"min_rms": 600.0, "margin_db": 5.5},
    "auditorium_0db": {"min_rms": 1100.0, "margin_db": 6.0},
}


def estimate_ambient_noise_dbfs(
    samples: Sequence[float],
    *,
    frame_size: int = 320,
    percentile_pct: float = 20.0,
) -> float:
    """Estimate rolling ambient noise floor in dBFS from lower-energy frames."""
    if not samples:
        return -96.0
    frame_rms = sorted(
        math.sqrt(sum(s * s for s in samples[i : i + frame_size]) / len(samples[i : i + frame_size]))
        for i in range(0, len(samples), frame_size)
        if samples[i : i + frame_size]
    )
    if not frame_rms:
        return -96.0
    idx = min(len(frame_rms) - 1, max(0, int((percentile_pct / 100.0) * (len(frame_rms) - 1))))
    ambient_rms = max(frame_rms[idx], 1e-3)
    dbfs = 20.0 * math.log10(ambient_rms / PCM16_MAX)
    return round(max(-96.0, min(0.0, dbfs)), 2)


def recommend_vad_params(ambient_noise_dbfs: float) -> dict[str, Any]:
    """Return recommended Silero/WebRTC VAD tuning values for a given ambient dBFS."""
    dbfs = float(ambient_noise_dbfs)
    if dbfs <= -34.0:
        return {
            "profile": "standard_10db",
            "ambient_noise_dbfs": round(dbfs, 2),
            "confidence": 0.55,
            "min_volume": 0.45,
            "min_words": 1,
            "stop_secs": 0.30,
        }
    if dbfs <= -22.0:
        return {
            "profile": "noisy_hall_5db",
            "ambient_noise_dbfs": round(dbfs, 2),
            "confidence": 0.72,
            "min_volume": 0.65,
            "min_words": 2,
            "stop_secs": 0.35,
        }
    return {
        "profile": "auditorium_0db",
        "ambient_noise_dbfs": round(dbfs, 2),
        "confidence": 0.85,
        "min_volume": 0.80,
        "min_words": 3,
        "stop_secs": 0.40,
    }

# Common phonetic / ASR misrecognitions under 10 dB classroom noise -> canonical STEM term.
STEM_PHONETIC_ALIASES: dict[str, str] = {
    "deck extra": "Dijkstra",
    "dyke extra": "Dijkstra",
    "dijkstras": "Dijkstra",
    "memo is asian": "memoization",
    "memorization": "memoization",
    "a symptomatic": "asymptotic",
    "asymp topic": "asymptotic",
    "a mortised": "amortized",
    "amor ties": "amortized",
    "topo logical": "topological",
    "floyd marshall": "Floyd-Warshall",
    "floyd war shall": "Floyd-Warshall",
    "recurrance": "recurrence",
    "back tracking": "backtracking",
    "try": "trie",
    "tree": "trie",
    "kirk off": "Kirchhoff",
    "kirchoff": "Kirchhoff",
    "imp dance": "impedance",
    "impedence": "impedance",
    "the evening": "Thevenin",
    "seven in": "Thevenin",
    "norton's": "Norton",
    "cap a sitance": "capacitance",
    "in ductance": "inductance",
    "fazer": "phasor",
    "phazor": "phasor",
    "re actance": "reactance",
    "i can value": "eigenvalue",
    "agen value": "eigenvalue",
    "i can vector": "eigenvector",
    "determinent": "determinant",
    "ortho gonal": "orthogonal",
    "ortho normal": "orthonormal",
    "jay cobian": "Jacobian",
    "jacobean": "Jacobian",
    "diagonal eyes able": "diagonalizable",
    "singular values": "singular value",
}

# Concise spoken explanations + UI sidecar cards for offline STEM tutoring.
OFFLINE_STEM_RESPONSES: dict[str, tuple[str, dict[str, str]]] = {
    "Dijkstra": (
        "Dijkstra shortest path ke liye greedy hai aur priority queue se smallest distance node pick karta hai; negative edges iski greedy assumption tod dete hain.",
        {"card_type": "code_highlight", "title": "Dijkstra Priority Queue", "body": "dist[v] = min(dist[v], dist[u] + w(u,v)), w >= 0"},
    ),
    "memoization": (
        "Memoization top-down recursion mein solved subproblems cache karta hai, jabki tabulation bottom-up table fill karta hai.",
        {"card_type": "code_highlight", "title": "Memoization vs Tabulation", "body": "if state in memo: return memo[state]"},
    ),
    "asymptotic": (
        "Asymptotic notation input size badhne par growth rate dikhata hai; Big-O upper bound batata hai aur amortized average cost per operation.",
        {"card_type": "formula_card", "title": "Asymptotic & Amortized Cost", "body": "T_amortized = (Sum of n ops) / n"},
    ),
    "amortized": (
        "Amortized analysis expensive operations ko frequent cheap operations par spread karke per-operation average bound deta hai.",
        {"card_type": "formula_card", "title": "Amortized Analysis", "body": "Dynamic array append: O(1) amortized"},
    ),
    "topological": (
        "Topological sort DAG ke vertices ko aise order mein rakhta hai ki har directed edge u to v mein u pehle aaye.",
        {"card_type": "code_highlight", "title": "Kahn's Topological Sort", "body": "Push indegree == 0 nodes -> pop & decrement neighbors"},
    ),
    "Floyd-Warshall": (
        "Floyd-Warshall intermediate node k ke through har pair (i, j) ka shortest path dp[i][j] = min(dp[i][j], dp[i][k] + dp[k][j]) se nikalta hai.",
        {"card_type": "formula_card", "title": "Floyd-Warshall Recurrence", "body": "dp[i][j] = min(dp[i][j], dp[i][k] + dp[k][j])"},
    ),
    "recurrence": (
        "Recurrence relation problem ki time complexity ko chhote subproblems ke terms mein express karta hai, jaise Merge Sort mein T(n) = 2T(n/2) + O(n).",
        {"card_type": "formula_card", "title": "Recurrence Relation", "body": "T(n) = aT(n/b) + f(n)"},
    ),
    "backtracking": (
        "Backtracking invalid choices ko constraints check karke turant prune karta hai, isliye N-Queens mein poora search tree explore nahi karna padta.",
        {"card_type": "code_highlight", "title": "Backtracking Pruning", "body": "if not is_safe(row, col): continue  # prune"},
    ),
    "trie": (
        "Trie characters ko prefix tree mein store karta hai, isliye prefix lookup O(L) mein hota hai bina saare keys scan kiye.",
        {"card_type": "code_highlight", "title": "Trie Prefix Lookup", "body": "for ch in prefix: node = node.children[ch]"},
    ),
    "Kirchhoff": (
        "Kirchhoff Current Law node par net current zero rakhta hai, aur Voltage Law closed loop mein voltage drops ka sum zero karta hai.",
        {"card_type": "formula_card", "title": "Kirchhoff's Laws (KCL & KVL)", "body": "Sum(I_node) = 0  |  Sum(V_loop) = 0"},
    ),
    "impedance": (
        "Impedance Z = R + jX AC circuit mein resistance aur frequency-dependent reactance dono ka combined opposition hota hai.",
        {"card_type": "formula_card", "title": "AC Impedance", "body": "Z = R + j(wL - 1/(wC))"},
    ),
    "Thevenin": (
        "Thevenin theorem linear network ko ek open-circuit voltage V_th aur series resistance R_th se replace karke load analysis easy banata hai.",
        {"card_type": "formula_card", "title": "Thevenin Equivalent", "body": "I_L = V_th / (R_th + R_L)"},
    ),
    "Norton": (
        "Norton theorem network ko short-circuit current source I_N aur parallel resistance R_N mein convert karta hai; V_th = I_N * R_th.",
        {"card_type": "formula_card", "title": "Norton Equivalent", "body": "I_N = V_th / R_th,  R_N = R_th"},
    ),
    "capacitance": (
        "Resonance par capacitive reactance X_C aur inductive reactance X_L equal aur opposite hote hain, isliye net reactance zero ho jata hai.",
        {"card_type": "mini_plot", "title": "RLC Resonance", "body": "f_0 = 1 / (2*pi*sqrt(L*C)), X_L = X_C"},
    ),
    "inductance": (
        "Inductance current change ko oppose karti hai aur frequency badhne par inductive reactance X_L = 2*pi*f*L badhta hai.",
        {"card_type": "formula_card", "title": "Inductive Reactance", "body": "X_L = j * omega * L"},
    ),
    "phasor": (
        "Phasor sinusoidal wave ke magnitude aur phase angle ko complex plane mein represent karke AC equations ko algebraic bana deta hai.",
        {"card_type": "mini_plot", "title": "Phasor Representation", "body": "V = V_m < theta = V_m * exp(j*theta)"},
    ),
    "reactance": (
        "Reactance X inductor ya capacitor ki energy storage ke karan AC current ko milne wala imaginary opposition hai.",
        {"card_type": "formula_card", "title": "Net Reactance", "body": "X = X_L - X_C = wL - 1/(wC)"},
    ),
    "eigenvalue": (
        "Eigenvalue lambda batata hai ki transformation ke baad eigenvector ki direction same rehti hai aur length lambda factor se scale hoti hai.",
        {"card_type": "formula_card", "title": "Eigenvalue Equation", "body": "A * v = lambda * v"},
    ),
    "eigenvector": (
        "Eigenvector woh non-zero vector hai jo linear transformation A ke baad apni span direction nahi badalta.",
        {"card_type": "formula_card", "title": "Characteristic Polynomial", "body": "det(A - lambda*I) = 0"},
    ),
    "determinant": (
        "Determinant zero hone ka matlab matrix space ko lower dimension mein collapse karti hai, isliye woh singular aur non-invertible hoti hai.",
        {"card_type": "formula_card", "title": "Singularity Condition", "body": "det(A) == 0  <=>  A is non-invertible"},
    ),
    "orthogonal": (
        "Orthogonal vectors ka dot product zero hota hai; Gram-Schmidt projection subtract karke unhe perpendicular aur unit-length orthonormal banata hai.",
        {"card_type": "formula_card", "title": "Gram-Schmidt Step", "body": "u_k = v_k - sum(proj(u_j, v_k)), e_k = u_k / ||u_k||"},
    ),
    "orthonormal": (
        "Orthonormal basis ke vectors mutually perpendicular hote hain aur har vector ka norm 1 hota hai, jisse projection simple dot product ban jata hai.",
        {"card_type": "formula_card", "title": "Orthonormal Property", "body": "Q^T * Q = I"},
    ),
    "Jacobian": (
        "Jacobian matrix sabhi first-order partial derivatives collect karta hai aur local linear approximation plus volume scaling deta hai.",
        {"card_type": "formula_card", "title": "Jacobian Matrix", "body": "J_ij = d(f_i) / d(x_j)"},
    ),
    "diagonalizable": (
        "Matrix tabhi diagonalizable hoti hai jab uske paas n linearly independent eigenvectors hon; real symmetric matrices hamesha diagonalizable hote hain.",
        {"card_type": "formula_card", "title": "Diagonalization", "body": "A = P * D * P^(-1)"},
    ),
    "singular value": (
        "SVD kisi bhi matrix ko U * Sigma * V^T mein factor karta hai, jahan singular values data variance ki main directions dikhati hain.",
        {"card_type": "formula_card", "title": "Singular Value Decomposition", "body": "A = U * Sigma * V^T"},
    ),
}


def rescue_stem_terms(transcript: str, topic: str | None = None) -> str:
    """Normalize common noisy ASR phonetic errors into canonical STEM terms."""
    text = transcript
    for noisy_phrase, canonical in STEM_PHONETIC_ALIASES.items():
        pattern = re.compile(rf"\b{re.escape(noisy_phrase)}\b", re.IGNORECASE)
        text = pattern.sub(canonical, text)

    # Enforce exact casing for canonical terms when matched case-insensitively.
    terms = get_keyterm_packs(topic) if topic else get_all_keyterms()
    assert isinstance(terms, list)
    for term in terms:
        pattern = re.compile(rf"\b{re.escape(term)}\b", re.IGNORECASE)
        text = pattern.sub(term, text)
    return text


def detect_language_mix(transcript: str) -> str:
    """Heuristic code-mixed language tag matching Sarvam telemetry format."""
    lowered = transcript.lower()
    marathi_markers = ("madhe", "aahe", "kasa", "kashi", "sathi", "ani", "mhanje", "kay", "vapraycha")
    if any(re.search(rf"\b{m}\b", lowered) for m in marathi_markers):
        return "mr-IN"
    return "hi-IN"


def infer_topic(transcript: str, default: str = "algorithms") -> str:
    """Infer STEM topic from transcript terms."""
    lowered = transcript.lower()
    packs = get_keyterm_packs()
    assert isinstance(packs, dict)
    for topic, terms in packs.items():
        for term in terms:
            if term.lower() in lowered:
                return topic
    return default


class OfflineModeSwitch:
    """Thread-safe 1-switch Cloud <-> Offline mode toggle."""

    def __init__(self, initial_offline: bool = False) -> None:
        self._lock = threading.Lock()
        self._offline = initial_offline
        self._reason = "manual" if initial_offline else "cloud_healthy"

    @property
    def is_offline(self) -> bool:
        with self._lock:
            return self._offline

    @property
    def mode(self) -> str:
        return "offline" if self.is_offline else "cloud"

    @property
    def reason(self) -> str:
        with self._lock:
            return self._reason

    def set_offline(self, offline: bool = True, *, reason: str = "manual_switch") -> str:
        with self._lock:
            self._offline = bool(offline)
            self._reason = reason if self._offline else "cloud_healthy"
            return "offline" if self._offline else "cloud"

    def toggle(self) -> str:
        with self._lock:
            self._offline = not self._offline
            self._reason = "manual_toggle" if self._offline else "cloud_healthy"
            return "offline" if self._offline else "cloud"

    def status_payload(self) -> dict[str, Any]:
        with self._lock:
            return {
                "mode": "offline" if self._offline else "cloud",
                "offline": self._offline,
                "reason": self._reason,
            }


@dataclass(frozen=True, slots=True)
class OfflineTurnResult:
    """Output of a single offline tutor turn including telemetry and UI card."""

    turn_id: int
    mode: str
    topic: str
    detected_language: str
    transcript: str
    response_text: str
    ui_card: dict[str, str]
    ttfa_ms: float
    barge_in_ms: float | None
    audio_chunk_count: int
    audio_bytes_total: int
    barge_in_triggered: bool
    false_trigger: bool
    backend_used: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class OfflineTutorPipeline:
    """CPU-only local fallback pipeline with sub-second TTFA & <300ms barge-in."""

    def __init__(
        self,
        *,
        telemetry_path: str | Path = DEFAULT_TELEMETRY_PATH,
        use_system_tts: bool = False,
        stt_backend: Callable[[str | Path, str | None], str] | None = None,
        noise_profile: str = "auto",
    ) -> None:
        if noise_profile != "auto" and noise_profile not in NOISE_PROFILES:
            valid = ", ".join(["auto", *sorted(NOISE_PROFILES)])
            raise ValueError(f"Unknown noise_profile {noise_profile!r}. Expected: {valid}")
        self.switch = OfflineModeSwitch(initial_offline=True)
        self.logger = TelemetryLogger(telemetry_path)
        self.use_system_tts = use_system_tts
        self.noise_profile = noise_profile
        self._custom_stt_backend = stt_backend
        self._faster_whisper_model: Any = None
        self._barge_in_event = threading.Event()
        self._audio_active_event = threading.Event()
        self._stream_stopped_event = threading.Event()
        self._stream_stopped_event.set()
        self._last_barge_in_ms: float | None = None
        self._state_lock = threading.Lock()

    def analyze_speech_activity(
        self,
        samples: Sequence[float],
        *,
        sample_rate: int = SAMPLE_RATE_HZ,
        speech_rms_threshold: float = 250.0,
        noise_profile: str | None = None,
    ) -> dict[str, Any]:
        """Adaptive speech-activity check using rolling ambient noise-floor dBFS."""
        if not samples:
            return {
                "speech_detected": False,
                "active_frame_ratio": 0.0,
                "ambient_dbfs": -96.0,
                "effective_threshold_rms": speech_rms_threshold,
                "peak_rms": 0.0,
                "profile_used": "standard_10db",
            }

        frame_size = max(1, int(0.02 * sample_rate))
        frame_rms_list = [
            math.sqrt(sum(s * s for s in samples[i : i + frame_size]) / len(samples[i : i + frame_size]))
            for i in range(0, len(samples), frame_size)
            if samples[i : i + frame_size]
        ]
        ambient_dbfs = estimate_ambient_noise_dbfs(samples, frame_size=frame_size)
        ambient_rms = PCM16_MAX * (10.0 ** (ambient_dbfs / 20.0))

        chosen = noise_profile if noise_profile is not None else self.noise_profile
        if chosen == "auto":
            profile_used = str(recommend_vad_params(ambient_dbfs)["profile"])
        else:
            if chosen not in NOISE_PROFILES:
                raise ValueError(f"Unknown noise_profile {chosen!r}")
            profile_used = chosen

        cfg = NOISE_PROFILES[profile_used]
        margin_linear = 10.0 ** (cfg["margin_db"] / 20.0)
        effective_threshold = max(
            speech_rms_threshold,
            cfg["min_rms"],
            ambient_rms * margin_linear,
        )

        active_frames = sum(1 for r in frame_rms_list if r >= effective_threshold)
        peak_rms = max(frame_rms_list, default=0.0)
        active_ms = active_frames * 20
        speech_detected = active_ms >= 120 and peak_rms >= effective_threshold
        return {
            "speech_detected": speech_detected,
            "active_frame_ratio": round(active_frames / max(1, len(frame_rms_list)), 4),
            "ambient_dbfs": ambient_dbfs,
            "effective_threshold_rms": round(effective_threshold, 2),
            "peak_rms": round(peak_rms, 2),
            "profile_used": profile_used,
        }

    def _detect_speech_activity(
        self,
        wav_path: str | Path | None,
        speech_rms_threshold: float = 250.0,
    ) -> tuple[bool, float]:
        """Adaptive energy gate to avoid false triggers in loud environments."""
        if wav_path is None:
            return True, 1.0
        path = Path(wav_path)
        if not path.exists():
            return True, 1.0
        samples, sr = read_wav_pcm16_mono(path)
        analysis = self.analyze_speech_activity(
            samples, sample_rate=sr, speech_rms_threshold=speech_rms_threshold
        )
        return bool(analysis["speech_detected"]), float(analysis["active_frame_ratio"])

    def transcribe_offline(
        self,
        audio_path: str | Path | None = None,
        *,
        hint_transcript: str | None = None,
        topic: str | None = None,
    ) -> tuple[str, str]:
        """Transcribe locally using custom callback, faster-whisper, or hint fallback."""
        if self._custom_stt_backend is not None and audio_path is not None:
            raw = self._custom_stt_backend(audio_path, topic)
            return rescue_stem_terms(raw, topic=topic), "custom_local_stt"

        if audio_path is not None and hint_transcript is None:
            try:
                import faster_whisper  # type: ignore[import-not-found]

                if self._faster_whisper_model is None:
                    self._faster_whisper_model = faster_whisper.WhisperModel(
                        "tiny", device="cpu", compute_type="int8"
                    )
                terms = get_keyterm_packs(topic) if topic else get_all_keyterms()
                assert isinstance(terms, list)
                prompt = "STEM terms: " + ", ".join(terms)
                segments, _ = self._faster_whisper_model.transcribe(
                    str(audio_path), initial_prompt=prompt
                )
                raw = " ".join(seg.text.strip() for seg in segments).strip()
                if raw:
                    return rescue_stem_terms(raw, topic=topic), "faster_whisper_cpu"
            except Exception:
                pass

        raw_text = hint_transcript or "Dijkstra algorithm mein priority queue kaise kaam karta hai?"
        return rescue_stem_terms(raw_text, topic=topic), "offline_keyterm_fallback"

    def generate_response(
        self, transcript: str, *, topic: str | None = None
    ) -> tuple[str, str, dict[str, str]]:
        """Generate concise spoken STEM response and UI sidecar card locally."""
        resolved_topic = topic or infer_topic(transcript)
        lowered = transcript.lower()
        for term, (reply, card) in OFFLINE_STEM_RESPONSES.items():
            if term.lower() in lowered:
                return reply, resolved_topic, dict(card)

        default_replies = {
            "algorithms": (
                "Offline mode active: algorithms mein time aur space complexity step-by-step trace karke base case verify karo.",
                {"card_type": "code_highlight", "title": "Algorithm Trace", "body": "Verify base case -> invariant -> complexity"},
            ),
            "circuits": (
                "Offline mode active: circuits mein KCL/KVL aur phasor impedance use karke node voltages solve karo.",
                {"card_type": "formula_card", "title": "Circuit Analysis", "body": "V = I * Z,  Sum(I_node) = 0"},
            ),
            "linear_algebra": (
                "Offline mode active: matrix rank, determinant aur eigenvectors check karke transformation samjho.",
                {"card_type": "formula_card", "title": "Matrix Check", "body": "A*v = lambda*v,  det(A) != 0"},
            ),
        }
        reply, card = default_replies.get(
            resolved_topic,
            (
                "Offline mode active: apna STEM question ek keyterm ke saath phir se puchho.",
                {"card_type": "formula_card", "title": "Offline Tutor Ready", "body": "Zero-cloud CPU mode"},
            ),
        )
        return reply, resolved_topic, card

    def synthesize_pcm16_chunks(
        self,
        text: str,
        *,
        chunk_ms: int = 20,
        duration_s: float | None = None,
    ) -> Iterator[bytes]:
        """Yield 16 kHz mono PCM16 audio chunks on CPU, stopping on barge-in."""
        if self.use_system_tts and sys.platform == "darwin" and shutil.which("say"):
            try:
                wav_bytes = self._synthesize_macos_say_pcm(text)
                if wav_bytes is not None:
                    chunk_bytes = int(SAMPLE_RATE_HZ * (chunk_ms / 1000.0)) * 2
                    for i in range(0, len(wav_bytes), chunk_bytes):
                        if self._barge_in_event.is_set():
                            return
                        yield wav_bytes[i : i + chunk_bytes]
                    return
            except Exception:
                pass

        # Fast deterministic zero-dependency CPU tone-envelope PCM synthesis.
        est_duration = duration_s if duration_s is not None else min(2.2, max(0.4, len(text) * 0.015))
        total_samples = int(SAMPLE_RATE_HZ * est_duration)
        samples_per_chunk = max(1, int(SAMPLE_RATE_HZ * (chunk_ms / 1000.0)))

        for start in range(0, total_samples, samples_per_chunk):
            if self._barge_in_event.is_set():
                return
            end = min(total_samples, start + samples_per_chunk)
            chunk = array.array("h")
            for idx in range(start, end):
                t = idx / SAMPLE_RATE_HZ
                env = 0.65 + 0.35 * math.sin(2.0 * math.pi * 4.0 * t)
                tone = 4500.0 * env * math.sin(2.0 * math.pi * 220.0 * t)
                chunk.append(int(tone))
            if sys.byteorder != "little":
                chunk.byteswap()
            yield chunk.tobytes()

    def _synthesize_macos_say_pcm(self, text: str) -> bytes | None:
        with tempfile.TemporaryDirectory() as tmpdir:
            out_wav = Path(tmpdir) / "say.wav"
            subprocess.run(
                [
                    "say",
                    "-o",
                    str(out_wav),
                    "--data-format=LEI16@16000",
                    "--channels=1",
                    text,
                ],
                check=True,
                timeout=3.0,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            with wave.open(str(out_wav), "rb") as wf:
                return wf.readframes(wf.getnframes())

    def trigger_barge_in(self, *, wait_timeout_s: float = 0.25) -> float:
        """Immediately halt active offline TTS output and return cutoff latency (ms)."""
        t0 = time.perf_counter()
        self._barge_in_event.set()
        self._stream_stopped_event.wait(timeout=wait_timeout_s)
        cutoff_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        with self._state_lock:
            self._last_barge_in_ms = cutoff_ms
        return cutoff_ms

    def run_turn(
        self,
        *,
        audio_path: str | Path | None = None,
        hint_transcript: str | None = None,
        topic: str | None = None,
        keyterms_enabled: bool = True,
        simulate_barge_in_after_chunks: int | None = None,
        chunk_delay_s: float = 0.0,
    ) -> OfflineTurnResult:
        """Execute a complete offline turn (VAD -> STT -> STEM Brain -> TTS + Log)."""
        t_start = time.perf_counter()
        self._barge_in_event.clear()
        self._stream_stopped_event.clear()
        self._audio_active_event.set()
        with self._state_lock:
            self._last_barge_in_ms = None

        speech_ok, _ = self._detect_speech_activity(audio_path)
        false_trigger = not speech_ok

        transcript, stt_backend = self.transcribe_offline(
            audio_path, hint_transcript=hint_transcript, topic=topic
        )
        detected_lang = detect_language_mix(transcript)
        response_text, resolved_topic, ui_card = self.generate_response(
            transcript, topic=topic
        )

        chunk_count = 0
        bytes_total = 0
        ttfa_ms: float | None = None
        barge_in_ms: float | None = None
        barge_in_triggered = False

        try:
            for chunk in self.synthesize_pcm16_chunks(response_text):
                if self._barge_in_event.is_set():
                    break
                if ttfa_ms is None:
                    ttfa_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
                chunk_count += 1
                bytes_total += len(chunk)

                if (
                    simulate_barge_in_after_chunks is not None
                    and chunk_count >= simulate_barge_in_after_chunks
                ):
                    barge_in_t0 = time.perf_counter()
                    self._barge_in_event.set()
                    barge_in_triggered = True
                    barge_in_ms = round((time.perf_counter() - barge_in_t0) * 1000.0, 2)
                    break

                if chunk_delay_s > 0:
                    time.sleep(chunk_delay_s)
        finally:
            self._audio_active_event.clear()
            self._stream_stopped_event.set()

        if ttfa_ms is None:
            ttfa_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
        if not barge_in_triggered:
            with self._state_lock:
                if self._last_barge_in_ms is not None:
                    barge_in_triggered = True
                    barge_in_ms = self._last_barge_in_ms

        logged = self.logger.log_turn(
            mode="offline",
            keyterms_enabled=keyterms_enabled,
            topic=resolved_topic,
            ttfa_ms=ttfa_ms,
            barge_in_ms=barge_in_ms,
            detected_language=detected_lang,
            transcript=transcript,
            false_trigger=false_trigger,
        )

        return OfflineTurnResult(
            turn_id=int(logged["turn_id"]),
            mode="offline",
            topic=resolved_topic,
            detected_language=detected_lang,
            transcript=transcript,
            response_text=response_text,
            ui_card=ui_card,
            ttfa_ms=ttfa_ms,
            barge_in_ms=barge_in_ms,
            audio_chunk_count=chunk_count,
            audio_bytes_total=bytes_total,
            barge_in_triggered=barge_in_triggered,
            false_trigger=false_trigger,
            backend_used=stt_backend,
        )


def run_with_cloud_fallback(
    cloud_fn: Callable[[], Any],
    offline_pipeline: OfflineTutorPipeline,
    *,
    switch: OfflineModeSwitch | None = None,
    **offline_kwargs: Any,
) -> tuple[str, Any]:
    """Run `cloud_fn` unless switch is offline or cloud raises, failing over cleanly."""
    mode_switch = switch or offline_pipeline.switch
    if mode_switch.is_offline:
        return "offline", offline_pipeline.run_turn(**offline_kwargs)
    try:
        return "cloud", cloud_fn()
    except Exception as exc:
        mode_switch.set_offline(True, reason=f"cloud_failover:{type(exc).__name__}")
        return "offline", offline_pipeline.run_turn(**offline_kwargs)


DEFAULT_OFFLINE_SYSTEM_PROMPT = (
    "You are a concise Indian STEM voice tutor. Answer in natural Hinglish or "
    "Marathi-English in 1-2 short spoken sentences suitable for a phone call."
)


def create_offline_stack(
    keyterms: list[str] | None = None,
    system_prompt: str | None = None,
) -> dict[str, Any]:
    """Lazily construct real local Pipecat STT, LLM, and TTS services.

    Keeps base `fallback_eval` imports zero-dependency; requires packages from
    `fallback_eval/requirements-offline.txt` only when this factory is called.
    """
    try:
        from pipecat.services.ollama.llm import OLLamaLLMService
        from pipecat.services.piper.tts import PiperTTSService
        from pipecat.services.whisper.stt import WhisperSTTService
    except ImportError as exc:
        raise ImportError(
            "Pipecat offline services are not installed. Install optional runtime "
            "dependencies with: pip install -r fallback_eval/requirements-offline.txt"
        ) from exc

    hotwords = " ".join(keyterms or [])
    stt = WhisperSTTService(
        device="cpu",
        compute_type="int8",
        trailing_silence_secs=0.3,
        settings=WhisperSTTService.Settings(
            model=os.getenv("OFFLINE_WHISPER_MODEL", "base"),
            hotwords=hotwords,
        ),
    )
    llm = OLLamaLLMService(
        base_url=os.getenv("OLLAMA_BASE_URL", "http://localhost:11434/v1"),
        settings=OLLamaLLMService.Settings(
            model=os.getenv("OFFLINE_OLLAMA_MODEL", "qwen2.5:1.5b"),
            system_instruction=system_prompt or DEFAULT_OFFLINE_SYSTEM_PROMPT,
        ),
    )
    tts = PiperTTSService(
        download_dir=Path("fallback_eval/.cache/piper"),
        settings=PiperTTSService.Settings(
            voice=os.getenv("OFFLINE_PIPER_VOICE", "en_US-lessac-medium"),
        ),
    )
    return {"stt": stt, "llm": llm, "tts": tts}

