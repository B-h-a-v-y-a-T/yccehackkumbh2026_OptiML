"""Sub-30 ms Pre-LLM Syllabus Guardrail & NCERT/ExamBench Retriever.

Loads the local FAISS index (`knowledge_base/index/syllabus.faiss`), metadata
(`syllabus_meta.json`), and `intfloat/multilingual-e5-small` ONCE at startup so
each turn evaluates in ~10-22 ms with zero extra LLM calls.
"""

from __future__ import annotations

import json
import os
import re
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

try:
    import faiss  # type: ignore[import-untyped]
except ImportError:  # pragma: no cover - optional in stripped test envs
    faiss = None  # type: ignore[assignment]
import numpy as np

DecisionType = Literal["IN_CONTEXT", "BORDERLINE", "OUT_OF_CONTEXT", "ALLOW_CONTROL"]

_VOICE_FULL_ROOT = Path(__file__).resolve().parent.parent
_DEFAULT_INDEX_DIR = _VOICE_FULL_ROOT / "knowledge_base" / "index"

IN_CONTEXT_THRESHOLD = 0.50
BORDERLINE_THRESHOLD = 0.38

_REFUSALS: dict[str, str] = {
    "en-IN": "This question is out of context. Please ask relevant STEM or NCERT questions.",
    "hi-IN": "Yeh sawaal out of context hai. Kripya relevant STEM ya NCERT topics par sawaal poochiye.",
    "mr-IN": "Ha prashna out of context aahe. Krupaya relevant STEM kinva NCERT vishayavar prashna vichara.",
    "ta-IN": "Indha kelvi out of context. Dayavu seidhu STEM alladhu NCERT paadangalil kelvi kelungal.",
}

# Exact or prefix/substring conversational tutoring commands allowed with 0 ms vector lookup.
_CONTROL_EXACT: frozenset[str] = frozenset(
    {
        "hi",
        "hello",
        "hey",
        "namaste",
        "namaskar",
        "vanakkam",
        "yes",
        "no",
        "yeah",
        "yep",
        "nope",
        "haan",
        "ha",
        "nahi",
        "ho",
        "ok",
        "okay",
        "theek hai",
        "thik hai",
        "achha",
        "accha",
        "samjha",
        "samajh gaya",
        "got it",
        "next",
        "continue",
        "aage",
        "aage badho",
        "repeat",
        "phir se",
        "fir se",
        "again",
        "slow",
        "slower",
        "dheere",
        "slow down",
        "explain simpler",
        "simpler",
        "simple",
        "example",
        "udaharan",
        "export notes",
        "notes bana do",
        "lecture notes",
        "summary notes",
        "thank you",
        "thanks",
        "shukriya",
        "dhanyawad",
    }
)

_CONTROL_PHRASES: tuple[str, ...] = (
    "repeat",
    "phir se",
    "fir se",
    "slow",
    "dheere",
    "explain simpler",
    "simpler words",
    "aasaan",
    "sopp",
    "give example",
    "ek example",
    "export notes",
    "notes bana do",
    "lecture notes",
    "analogy mode",
    "beginner mode",
    "professor mode",
    "exam shortcut",
    "intuition mode",
    "socratic",
)

_PUNCT_RE = re.compile(r"[^\w\s]+", re.UNICODE)


@dataclass(slots=True)
class GuardrailResult:
    decision: DecisionType
    score: float
    source: str
    latency_ms: float
    query: str
    snippets: list[str] = field(default_factory=list)
    refusal_text: str = ""
    raw_score: float = 0.0

    def grounded_context(self, max_words: int = 160) -> str:
        """Compact grounded reference snippet (<= 160 words) for LLM context."""
        if not self.snippets:
            return ""
        joined = " | ".join(self.snippets[:2])
        words = joined.split()
        if len(words) > max_words:
            joined = " ".join(words[:max_words]) + "..."
        return f"[Syllabus Reference ({self.source})]: {joined}"


def _localized_refusal(detected_lang: str | None) -> str:
    code = (detected_lang or "en-IN").split("/")[0].strip()
    return _REFUSALS.get(code, _REFUSALS["en-IN"])


def _is_control_command(text: str) -> bool:
    norm = _PUNCT_RE.sub(" ", (text or "").lower()).strip()
    norm = re.sub(r"\s+", " ", norm)
    if not norm:
        return True
    if norm in _CONTROL_EXACT:
        return True
    # Only match control phrases on short conversational utterances (< 7 words)
    # so a real STEM question containing "example" isn't treated as bare control.
    if len(norm.split()) <= 6 and any(p in norm for p in _CONTROL_PHRASES):
        return True
    return False


class SyllabusGuardrail:
    """Singleton FAISS + multilingual-e5-small syllabus guardrail."""

    def __init__(self, index_dir: Path | str | None = None) -> None:
        self.index_dir = Path(index_dir or os.getenv("SYLLABUS_INDEX_DIR") or _DEFAULT_INDEX_DIR)
        self.faiss_path = self.index_dir / "syllabus.faiss"
        self.meta_path = self.index_dir / "syllabus_meta.json"
        self._index: faiss.Index | None = None
        self._records: list[dict[str, Any]] = []
        self._raw_floor: float = 0.775
        self._raw_ceil: float = 0.885
        self._model_name: str = "intfloat/multilingual-e5-small"
        self._model: Any = None
        self._loaded = False
        self._load_lock = threading.Lock()

    def load(self) -> None:
        if self._loaded:
            return
        with self._load_lock:
            if self._loaded:
                return
            if not self.faiss_path.exists() or not self.meta_path.exists():
                raise FileNotFoundError(
                    f"Syllabus index missing at {self.index_dir}. "
                    "Run `python knowledge_base/build_syllabus_index.py --quick-seed`."
                )
            meta = json.loads(self.meta_path.read_text(encoding="utf-8"))
            self._records = list(meta.get("records") or [])
            self._model_name = str(meta.get("model_name") or self._model_name)
            cal = meta.get("calibration") or {}
            self._raw_floor = float(cal.get("raw_floor", 0.775))
            self._raw_ceil = float(cal.get("raw_ceil", 0.885))
            if faiss is None:
                raise RuntimeError("faiss-cpu is not installed; install faiss-cpu to enable SyllabusGuardrail.")
            self._index = faiss.read_index(str(self.faiss_path))

            from sentence_transformers import SentenceTransformer

            self._model = SentenceTransformer(self._model_name)
            # Warm one tiny query so first live turn pays zero JIT overhead.
            emb = self._model.encode(["query: physics newton"], normalize_embeddings=True)
            self._index.search(np.asarray(emb, dtype=np.float32), 1)
            self._loaded = True

    def _calibrate(self, raw_cos: float) -> float:
        span = max(0.04, self._raw_ceil - self._raw_floor)
        # Map raw E5 floor (~0.78) to ~0.28 (OUT_OF_CONTEXT) and ceil (~0.89) to ~0.95 (IN_CONTEXT).
        scaled = 0.25 + 0.70 * ((raw_cos - self._raw_floor) / span)
        return round(float(max(0.0, min(0.99, scaled))), 3)

    def evaluate(
        self,
        transcript: str,
        active_topic: str | None = None,
        detected_lang: str = "en-IN",
    ) -> GuardrailResult:
        t0 = time.perf_counter()
        raw_text = (transcript or "").strip()

        if _is_control_command(raw_text):
            return GuardrailResult(
                decision="ALLOW_CONTROL",
                score=1.0,
                source="Control Allowlist",
                latency_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                query=raw_text,
            )

        self.load()

        words = raw_text.split()
        topic_clean = (active_topic or "").replace("_", " ").strip()
        if len(words) < 5 and topic_clean and topic_clean.lower() not in ("general stem", "custom"):
            query_text = f"query: {topic_clean} {raw_text}"
        else:
            query_text = f"query: {raw_text}"

        q_emb = self._model.encode([query_text], normalize_embeddings=True)
        q_vec = np.asarray(q_emb, dtype=np.float32)
        scores, indices = self._index.search(q_vec, 3)

        top_raw = float(scores[0][0]) if scores.size else 0.0
        cal_score = self._calibrate(top_raw)

        top_records: list[dict[str, Any]] = []
        for idx in indices[0]:
            if 0 <= int(idx) < len(self._records):
                top_records.append(self._records[int(idx)])

        source_label = (
            str(top_records[0].get("chapter_or_topic") or top_records[0].get("source") or "NCERT / ExamBench")
            if top_records
            else "Syllabus DB"
        )
        # Keep top-2 snippets within <= 160 words total.
        snippets: list[str] = []
        word_budget = 160
        for rec in top_records[:2]:
            txt = str(rec.get("text") or "").strip()
            if not txt:
                continue
            w = txt.split()
            if len(w) > word_budget:
                txt = " ".join(w[:word_budget])
            snippets.append(txt)
            word_budget -= len(txt.split())
            if word_budget <= 15:
                break

        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        if cal_score >= IN_CONTEXT_THRESHOLD:
            return GuardrailResult(
                decision="IN_CONTEXT",
                score=cal_score,
                source=source_label,
                latency_ms=latency_ms,
                query=raw_text,
                snippets=snippets,
                raw_score=round(top_raw, 4),
            )
        if cal_score >= BORDERLINE_THRESHOLD:
            return GuardrailResult(
                decision="BORDERLINE",
                score=cal_score,
                source=source_label,
                latency_ms=latency_ms,
                query=raw_text,
                snippets=snippets[:1],
                raw_score=round(top_raw, 4),
            )
        return GuardrailResult(
            decision="OUT_OF_CONTEXT",
            score=cal_score,
            source=source_label,
            latency_ms=latency_ms,
            query=raw_text,
            snippets=[],
            refusal_text=_localized_refusal(detected_lang),
            raw_score=round(top_raw, 4),
        )


_SINGLETON_LOCK = threading.Lock()
_SINGLETON: SyllabusGuardrail | None = None


def get_syllabus_guardrail(preload: bool = False) -> SyllabusGuardrail:
    global _SINGLETON
    if _SINGLETON is None:
        with _SINGLETON_LOCK:
            if _SINGLETON is None:
                _SINGLETON = SyllabusGuardrail()
    if preload:
        _SINGLETON.load()
    return _SINGLETON
