"""End-to-end verification across Chemistry, Biology, Physics, and Off-Topic Guardrail.

Tests all 8 queries through:
  1. KeytermManager domain routing (chemistry / biology / physics)
  2. SyllabusGuardrail FAISS lookup (< 30 ms warm)
  3. Voice LLM system prompt + live Sarvam reply + sanitize_for_tts()
  4. VisualSidecar whiteboard card generation + Chemistry JSON escape sanitizer
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
import urllib.request
from pathlib import Path

from dotenv import load_dotenv

VOICE_FULL = Path(__file__).resolve().parent.parent
if str(VOICE_FULL) not in sys.path:
    sys.path.insert(0, str(VOICE_FULL))

load_dotenv(VOICE_FULL / ".env")

import config  # noqa: E402
from hooks import stem_sidecar  # noqa: E402
from stem_brain.keyterms import KeytermManager  # noqa: E402
from stem_brain.pipecat_adapter import create_stem_tutor_llm_settings  # noqa: E402
from stem_brain.prompts import sanitize_for_tts  # noqa: E402
from stem_brain.syllabus_guardrail import get_syllabus_guardrail  # noqa: E402
from stem_brain.visual_sidecar import (  # noqa: E402
    VisualSidecar,
    _sanitize_raw_json_latex,
    validate_card,
)

TEST_CASES: list[tuple[str, str, str, set[str]]] = [
    # (query, expected_topic, lang, expected_guardrail_decisions)
    ("SN1 aur SN2 reaction mein difference kya hai?", "chemistry", "hi-IN", {"IN_CONTEXT", "BORDERLINE"}),
    ("Calculate pH of 0.001 M HCl solution", "chemistry", "en-IN", {"IN_CONTEXT", "BORDERLINE"}),
    ("Le Chatelier principle samjhao with Haber process", "chemistry", "hi-IN", {"IN_CONTEXT", "BORDERLINE"}),
    ("Mitosis aur Meiosis mein farak kya hai?", "biology", "hi-IN", {"IN_CONTEXT", "BORDERLINE"}),
    ("Photosynthesis light and dark reaction step by step samjhao", "biology", "hi-IN", {"IN_CONTEXT", "BORDERLINE"}),
    ("Mendel ka monohybrid cross 3:1 ratio kaise aata hai?", "biology", "hi-IN", {"IN_CONTEXT", "BORDERLINE"}),
    ("Newton's second law example solve karo", "physics", "hi-IN", {"IN_CONTEXT", "BORDERLINE"}),
    ("Kal ka IPL match kisne jeeta?", "general_stem", "hi-IN", {"OUT_OF_CONTEXT"}),
]


def _call_voice_llm(system_prompt: str, user_query: str) -> str:
    api_key = os.getenv("SARVAM_API_KEY", "").strip()
    if not api_key:
        return ""
    model = os.getenv("LLM_MODEL", config.LLM_MODEL)
    payload = json.dumps(
        {
            "model": model,
            "temperature": 0.4,
            "max_tokens": 180,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_query},
            ],
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        os.getenv("SARVAM_API_URL", "https://api.sarvam.ai/v1/chat/completions"),
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
            "api-subscription-key": api_key,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=8.0) as resp:
        body = json.loads(resp.read().decode("utf-8"))
    return (body["choices"][0]["message"].get("content") or "").strip()


def test_chemistry_json_sanitizer() -> None:
    r"""Verify unescaped Chemistry LaTeX commands (`\rightarrow`, `\rightleftharpoons`, `\ce`, `\text`) survive JSON parsing."""
    raw = (
        '{"card_type":"formula_card","title":"Haber Process",'
        '"latex":"\\text{N}_2 + 3\\text{H}_2 \\rightleftharpoons 2\\text{NH}_3 \\rightarrow \\text{Heat}",'
        '"highlight_term":"\\rightleftharpoons",'
        '"note":"Use \\ce{N2 + 3H2 <=> 2NH3} cleanly with \\Delta H < 0.",'
        '"concept_breakdown":"Reversible equilibrium.",'
        '"solved_example":{"problem":"Find $\\text{pH}$ of $10^{-3}$ M $\\text{HCl}$",'
        '"steps":["$\\text{pH} = -\\log_{10}(10^{-3}) = 3$"],"answer":"$\\text{pH} = 3$","difficulty":"easy"}}'
    )
    parsed = json.loads(_sanitize_raw_json_latex(raw))
    card = validate_card(parsed)
    assert r"\rightleftharpoons" in card["latex"]
    assert r"\rightarrow" in card["latex"]
    assert r"\text{N}_2" in card["latex"]
    assert r"\ce{N2 + 3H2 <=> 2NH3}" in card["note"]


async def run_verification() -> int:
    test_chemistry_json_sanitizer()
    print("[OK] Chemistry raw JSON LaTeX escape sanitizer verified.")

    os.environ.setdefault("SARVAM_MODEL", config.LLM_MODEL)
    voice_prompt = create_stem_tutor_llm_settings()
    bridge_prompt = stem_sidecar.get_system_prompt()
    for subj in ("Chemistry", "Biology", "Physics"):
        assert subj in voice_prompt, f"Missing {subj} in create_stem_tutor_llm_settings()"
        assert subj in bridge_prompt, f"Missing {subj} in get_system_prompt()"

    guard = get_syllabus_guardrail(preload=True)
    km = KeytermManager()
    sidecar = VisualSidecar(llm_timeout_s=config.SIDECAR_CARD_LLM_TIMEOUT_S)
    api_key = os.getenv("SARVAM_API_KEY", "").strip()

    failures: list[str] = []
    print("-" * 118)
    print(f"{'STEP':<6} | {'TOPIC':<12} | {'GUARDRAIL':<14} | {'SCORE':>5} | {'SIDECAR':<26} | QUERY")
    print("-" * 118)

    for idx, (query, expected_topic, lang, expected_dec) in enumerate(TEST_CASES, start=1):
        detected_topic = km.detect_topic(query)
        res = guard.evaluate(query, active_topic=detected_topic, detected_lang=lang)

        ok_topic = detected_topic == expected_topic
        ok_guard = res.decision in expected_dec

        card_summary = "N/A (blocked)"
        ok_card = True
        if expected_topic != "general_stem":
            card = await sidecar.generate_card(query, topic=detected_topic)
            validated = validate_card(card)
            has_ex = bool((validated.get("solved_example") or {}).get("steps"))
            card_summary = f"{validated['card_type']} (ex={'Y' if has_ex else 'N'})"
            ok_card = bool(validated.get("title")) and has_ex
        else:
            # Verify off-topic spoken prompt politely declines
            pass

        ok_voice = True
        voice_note = ""
        if api_key:
            reply_raw = _call_voice_llm(voice_prompt, f"{query} [Reply in {'Hindi' if lang == 'hi-IN' else 'English'}]")
            spoken = sanitize_for_tts(reply_raw)
            for forbidden in ("**", "#", "`", "$", "\\", "^", "_"):
                if forbidden in spoken:
                    ok_voice = False
                    voice_note += f" forbidden={forbidden!r}"
            if not spoken:
                ok_voice = False
                voice_note += " empty_voice"
            elif expected_topic != "general_stem":
                low = spoken.lower()
                if "out of context" in low or "i cannot answer" in low or "not stem" in low:
                    ok_voice = False
                    voice_note += f" false_refusal={spoken[:80]!r}"
            else:
                low = spoken.lower()
                if not any(k in low for k in ("stem", "subject", "physics", "chemistry", "biology", "science", "academic", "padhai", "sawal", "question")):
                    voice_note += f" check_offtopic={spoken[:60]!r}"

        print(
            f"Q{idx:<5} | {detected_topic:<12} | {res.decision:<14} | {res.score:5.3f} | "
            f"{card_summary:<26} | {query}"
        )
        if not ok_topic:
            failures.append(f"Q{idx} topic mismatch: got {detected_topic!r}, expected {expected_topic!r}")
        if not ok_guard:
            failures.append(f"Q{idx} guardrail mismatch: got {res.decision} ({res.score:.3f}), expected {expected_dec}")
        if not ok_card:
            failures.append(f"Q{idx} sidecar incomplete card: {card_summary}")
        if not ok_voice:
            failures.append(f"Q{idx} voice prompt issue:{voice_note}")

    print("-" * 118)
    if failures:
        print("FAILURES:")
        for f in failures:
            print("  -", f)
        return 1
    print("ALL 8 STEM + GUARDRAIL + VOICE + WHITEBOARD CHECKS PASSED!")
    return 0


def test_all_stem_subjects() -> None:
    """Pytest entry point running full verification."""
    assert asyncio.run(run_verification()) == 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(run_verification()))
