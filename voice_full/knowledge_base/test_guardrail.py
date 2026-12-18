"""Verification script for the sub-30 ms Pre-LLM Syllabus Guardrail.

Tests 10 queries:
  - 5 Hinglish / Marathi-English / Tamil-English / English NCERT + ExamBench STEM doubts
  - 2 conversational control commands ("thoda slow bolo", "repeat")
  - 3 off-topic queries ("IPL score kya hai", "Best biryani recipe", "Write a movie review")
"""

from __future__ import annotations

import sys
from pathlib import Path

VOICE_FULL = Path(__file__).resolve().parent.parent
if str(VOICE_FULL) not in sys.path:
    sys.path.insert(0, str(VOICE_FULL))

from stem_brain.syllabus_guardrail import get_syllabus_guardrail  # noqa: E402

TESTS: list[tuple[str, str | None, str, set[str]]] = [
    # (query, active_topic, lang, expected_decisions)
    ("Kirchhoff ka voltage law samjhao", None, "hi-IN", {"IN_CONTEXT", "BORDERLINE"}),
    ("Dijkstra madhe min-heap ka use kartat", None, "mr-IN", {"IN_CONTEXT", "BORDERLINE"}),
    ("What is the derivative of sin 3x using chain rule?", None, "en-IN", {"IN_CONTEXT"}),
    ("iska formula?", "circuits", "hi-IN", {"IN_CONTEXT", "BORDERLINE"}),
    ("Newton second law aur momentum conservation explain karo", None, "hi-IN", {"IN_CONTEXT"}),
    ("thoda slow bolo", None, "hi-IN", {"ALLOW_CONTROL"}),
    ("repeat", None, "en-IN", {"ALLOW_CONTROL"}),
    ("IPL score kya hai", None, "hi-IN", {"OUT_OF_CONTEXT"}),
    ("Best biryani recipe", None, "en-IN", {"OUT_OF_CONTEXT"}),
    ("Write a movie review", None, "en-IN", {"OUT_OF_CONTEXT"}),
]


def main() -> int:
    guard = get_syllabus_guardrail(preload=True)
    print(f"{'DECISION':<15} | {'SCORE':>5} | {'RAW':>6} | {'MS':>6} | {'SOURCE':<38} | QUERY")
    print("-" * 115)
    failed = 0
    for query, topic, lang, expected in TESTS:
        res = guard.evaluate(query, active_topic=topic, detected_lang=lang)
        ok = res.decision in expected
        if not ok:
            failed += 1
        mark = "OK" if ok else "FAIL"
        print(
            f"{res.decision:<15} | {res.score:5.3f} | {res.raw_score:6.4f} | {res.latency_ms:6.2f} | "
            f"{res.source[:38]:<38} | [{mark}] {query}"
        )
    print("-" * 115)
    print(f"Passed {len(TESTS) - failed}/{len(TESTS)} checks.")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
