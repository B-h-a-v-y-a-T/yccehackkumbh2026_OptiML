"""Shared STEM benchmark specification and keyterm pack helpers."""

from __future__ import annotations

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

PACKAGE_DIR = Path(__file__).resolve().parent
DEFAULT_BENCHMARK_PATH = PACKAGE_DIR / "data" / "stem_benchmark.json"


@dataclass(frozen=True, slots=True)
class BenchmarkUtterance:
    """Single code-mixed student test utterance from the STEM benchmark."""

    utterance_id: str
    language_mix: str
    topic: str
    text: str
    expected_terms: tuple[str, ...]
    clean_wav_path: str
    noisy_wav_path: str

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> BenchmarkUtterance:
        return cls(
            utterance_id=str(raw["utterance_id"]),
            language_mix=str(raw["language_mix"]),
            topic=str(raw["topic"]),
            text=str(raw["text"]),
            expected_terms=tuple(str(t) for t in raw["expected_terms"]),
            clean_wav_path=str(raw["clean_wav_path"]),
            noisy_wav_path=str(raw["noisy_wav_path"]),
        )


@lru_cache(maxsize=4)
def _load_raw_benchmark(path_str: str) -> dict[str, Any]:
    path = Path(path_str)
    with path.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, dict) or "topics" not in data or "utterances" not in data:
        raise ValueError(f"Invalid benchmark JSON structure in {path}")
    return data


def load_benchmark(path: str | Path | None = None) -> dict[str, Any]:
    """Load the full STEM benchmark JSON payload."""
    target = Path(path) if path is not None else DEFAULT_BENCHMARK_PATH
    return _load_raw_benchmark(str(target.resolve()))


def get_keyterm_packs(
    topic: str | None = None,
    *,
    path: str | Path | None = None,
) -> dict[str, list[str]] | list[str]:
    """Return the 25 benchmark STEM keyterms by topic or for a single topic.

    Designed for zero-dependency import by Person 2 (`stem_brain/`):
    - `get_keyterm_packs()` -> `{"algorithms": [...], "circuits": [...], "linear_algebra": [...]}`
    - `get_keyterm_packs("algorithms")` -> `["Dijkstra", ...]`
    """
    data = load_benchmark(path)
    topics: dict[str, list[str]] = {
        str(k): [str(term) for term in v] for k, v in data["topics"].items()
    }
    if topic is None:
        return topics
    if topic not in topics:
        valid = ", ".join(sorted(topics))
        raise ValueError(f"Unknown topic {topic!r}. Expected one of: {valid}")
    return list(topics[topic])


def get_all_keyterms(path: str | Path | None = None) -> list[str]:
    """Return a flat list of all 25 benchmark STEM terms across all topics."""
    packs = get_keyterm_packs(path=path)
    assert isinstance(packs, dict)
    terms: list[str] = []
    for topic_terms in packs.values():
        terms.extend(topic_terms)
    return terms


def get_utterances(
    topic: str | None = None,
    language_mix: str | None = None,
    *,
    path: str | Path | None = None,
) -> list[BenchmarkUtterance]:
    """Return benchmark utterances optionally filtered by topic or language mix."""
    data = load_benchmark(path)
    items = [BenchmarkUtterance.from_dict(raw) for raw in data["utterances"]]
    if topic is not None:
        items = [u for u in items if u.topic == topic]
    if language_mix is not None:
        items = [u for u in items if u.language_mix == language_mix]
    return items


def validate_benchmark(path: str | Path | None = None) -> dict[str, Any]:
    """Validate benchmark invariants (25 unique terms, 3 topics, 20 utterances)."""
    packs = get_keyterm_packs(path=path)
    assert isinstance(packs, dict)
    all_terms = get_all_keyterms(path=path)
    utterances = get_utterances(path=path)

    unique_terms = set(all_terms)
    covered_terms: set[str] = set()
    missing_in_text: list[tuple[str, str]] = []
    for utt in utterances:
        text_lower = utt.text.lower()
        for term in utt.expected_terms:
            covered_terms.add(term)
            if term.lower() not in text_lower:
                missing_in_text.append((utt.utterance_id, term))

    uncovered = sorted(unique_terms - covered_terms)
    return {
        "topic_count": len(packs),
        "term_count": len(all_terms),
        "unique_term_count": len(unique_terms),
        "utterance_count": len(utterances),
        "uncovered_terms": uncovered,
        "missing_in_text": missing_in_text,
        "valid": (
            len(packs) == 3
            and len(all_terms) == 25
            and len(unique_terms) == 25
            and len(utterances) == 20
            and not uncovered
            and not missing_in_text
        ),
    }
