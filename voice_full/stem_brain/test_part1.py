"""Standalone verification tests for Part 1 (prompts + keyterms)."""

from __future__ import annotations

from stem_brain.keyterms import (
    DEFAULT_HYBRID_PACK,
    DOMAIN_PACKS,
    GENERAL_TOPIC,
    MAX_KEYTERMS,
    MAX_TERM_LENGTH,
    KeytermManager,
    normalize_and_cap_keyterms,
)
from stem_brain.prompts import (
    STEM_TUTOR_SYSTEM_PROMPT,
    build_tutor_messages,
    sanitize_for_tts,
)


def test_prompts_and_sanitize() -> None:
    """Verify prompt builder and TTS sanitizer strip Markdown/LaTeX cleanly."""
    assert "2 to 3 short" in STEM_TUTOR_SYSTEM_PROMPT
    assert "Markdown" in STEM_TUTOR_SYSTEM_PROMPT

    msgs = build_tutor_messages(
        "Bhai Dijkstra mein priority queue kyun lagta hai?",
        active_topic="algorithms",
        is_noisy_ambiguous=False,
    )
    assert len(msgs) == 2
    assert msgs[0]["role"] == "system"
    assert "ACTIVE STEM TOPIC: algorithms" in msgs[0]["content"]
    assert msgs[1]["role"] == "user"

    noisy_msgs = build_tutor_messages(
        "Kirchhoff ... mmm ... law samjhao",
        active_topic="circuits",
        is_noisy_ambiguous=True,
    )
    assert "two-choice clarification" in noisy_msgs[0]["content"]

    dirty = (
        "### **Dijkstra's Algorithm**\n"
        "- `priority_queue` use hota hai.\n"
        "Formula hai $\\frac{V}{I} = R$ aur $\\lambda_1 + x^2$."
    )
    cleaned = sanitize_for_tts(dirty)
    for forbidden in ("**", "#", "`", "$", "\\", "^", "_"):
        assert forbidden not in cleaned, f"Found forbidden token {forbidden!r} in {cleaned!r}"
    assert "Dijkstra's Algorithm" in cleaned
    assert "V by I = R" in cleaned
    assert "lambda 1" in cleaned

    hinglish = "Bhai, Dijkstra mein min-heap isliye lagta hai kyunki sabse chhota distance turant milta hai."
    assert sanitize_for_tts(hinglish) == hinglish


def test_pack_constraints() -> None:
    """Verify every curated pack satisfies Sarvam saaras:v4 limits."""
    all_packs = {"default_hybrid": DEFAULT_HYBRID_PACK, **DOMAIN_PACKS}
    for name, pack in all_packs.items():
        assert 1 <= len(pack) <= MAX_KEYTERMS, f"{name} exceeds {MAX_KEYTERMS} terms: {len(pack)}"
        for term in pack:
            assert 1 <= len(term) <= MAX_TERM_LENGTH, f"{name} term too long: {term!r}"

    # Stress-test normalizer with >50 terms, duplicates, and >64 char terms.
    oversized = [f"SuperLongSTEMConceptNumber{i}_" + "x" * 70 for i in range(80)]
    oversized.append("Dijkstra")
    oversized.append("dijkstra")
    capped = normalize_and_cap_keyterms(oversized)
    assert len(capped) == MAX_KEYTERMS
    assert all(len(t) <= MAX_TERM_LENGTH for t in capped)


def test_multiturn_topic_switching_and_dynamic_terms() -> None:
    """Verify topic detection, dynamic extraction, and change-only emission."""
    km = KeytermManager()

    # Turn 1: Algorithms (Hinglish) - filler opener "Bhai" must not pollute keyterms
    t1 = km.update_for_turn("Bhai Dijkstra mein priority queue kyun lagta hai?")
    assert t1 is not None
    assert t1["changed"] is True
    assert t1["topic"] == "algorithms"
    assert len(t1["keyterms"]) <= MAX_KEYTERMS
    assert all(len(t) <= MAX_TERM_LENGTH for t in t1["keyterms"])
    assert "Dijkstra" in t1["keyterms"]
    assert "Bhai Dijkstra" not in t1["keyterms"]

    # Turn 2: Short UI follow-up keeps active topic sticky ("algorithms") & returns None
    t2 = km.update_for_turn("line 4 highlight karo")
    assert t2 is None, f"Expected None on short follow-up, got {t2}"
    assert km.active_topic == "algorithms"

    # Turn 3: Switch to Circuits (Marathi-English)
    t3 = km.update_for_turn("Ab Kirchhoff's voltage law ani KVL short madhe sanga")
    assert t3 is not None
    assert t3["changed"] is True
    assert t3["topic"] == "circuits"
    assert "KVL" in t3["keyterms"]
    assert "Ab Kirchhoff" not in t3["keyterms"]
    assert len(t3["keyterms"]) <= MAX_KEYTERMS
    assert all(len(t) <= MAX_TERM_LENGTH for t in t3["keyterms"])

    # Turn 4: probability from a fresh manager -> the mathematics (calculus) domain,
    # with the novel CamelCase/term extraction still applied on top of the pack.
    fresh_km = KeytermManager()
    t4 = fresh_km.update_for_turn("BayesTheorem mein posterior probability aur likelihood kaise nikalte hain?")
    assert t4 is not None
    assert t4["changed"] is True
    assert t4["topic"] == "calculus"
    assert "BayesTheorem" in t4["keyterms"]
    assert "posterior" in t4["keyterms"]
    assert len(t4["keyterms"]) <= MAX_KEYTERMS
    assert all(len(t) <= MAX_TERM_LENGTH for t in t4["keyterms"])


def main() -> None:
    test_prompts_and_sanitize()
    test_pack_constraints()
    test_multiturn_topic_switching_and_dynamic_terms()
    print("ALL PART 1 TESTS PASSED")


if __name__ == "__main__":
    main()
