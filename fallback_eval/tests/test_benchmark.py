"""Tests for fallback_eval.benchmark and stem_benchmark.json."""

from __future__ import annotations

import pytest

from fallback_eval.benchmark import (
    get_all_keyterms,
    get_keyterm_packs,
    get_utterances,
    validate_benchmark,
)


def test_benchmark_invariants_valid() -> None:
    report = validate_benchmark()
    assert report["valid"] is True
    assert report["topic_count"] == 3
    assert report["term_count"] == 25
    assert report["unique_term_count"] == 25
    assert report["utterance_count"] == 20
    assert report["uncovered_terms"] == []
    assert report["missing_in_text"] == []


def test_get_keyterm_packs_interface() -> None:
    packs = get_keyterm_packs()
    assert isinstance(packs, dict)
    assert set(packs.keys()) == {"algorithms", "circuits", "linear_algebra"}
    assert sum(len(v) for v in packs.values()) == 25
    assert len(get_all_keyterms()) == 25

    algo = get_keyterm_packs("algorithms")
    assert isinstance(algo, list)
    assert "Dijkstra" in algo

    with pytest.raises(ValueError, match="Unknown topic"):
        get_keyterm_packs("quantum_gravity")


def test_utterances_language_mix_and_fields() -> None:
    all_utts = get_utterances()
    assert len(all_utts) == 20
    hinglish = get_utterances(language_mix="hinglish")
    marathi = get_utterances(language_mix="marathi-english")
    assert len(hinglish) == 10
    assert len(marathi) == 10
    for utt in all_utts:
        assert utt.clean_wav_path.startswith("fallback_eval/data/clean/")
        assert utt.noisy_wav_path.startswith("fallback_eval/data/noisy_10db/")
        assert len(utt.expected_terms) >= 1
