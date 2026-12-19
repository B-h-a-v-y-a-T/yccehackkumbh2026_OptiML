"""Regression: a calculus conversation must not drift to another subject.

Replays a real session (logs/session_metrics.jsonl): "integration" questions,
a "simpler please" follow-up and a mis-heard fragment "मी.". The old code had no
maths topic, redrew the board from the fragment, and the card LLM invented
"Newton's Second Law", which the voice then followed.
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from hooks import stem_sidecar
from stem_brain.keyterms import KeytermManager


@pytest.mark.parametrize(
    "text",
    ["integration.", "म्हणजे integration.", "integral of x sin x", "integration by parts samjhao", "derivative of sin x"],
)
def test_calculus_questions_get_a_maths_topic(text):
    assert KeytermManager().detect_topic(text) == "calculus"


def test_other_subjects_unchanged():
    km = KeytermManager()
    assert km.detect_topic("Explain Newton second law") == "physics"
    assert km.detect_topic("eigenvalue nikalna hai matrix ka") == "linear_algebra"
    assert km.detect_topic("Kirchhoff voltage law") == "circuits"


def _bridge():
    sess = SimpleNamespace(turn_id=0, mode="offline", final_transcript="", detected_language="mr-IN")
    return stem_sidecar.StemBrainBridge(sess)


async def _turn(bridge, turn_id, text):
    cards: list[dict] = []

    async def emit(ev):
        if ev.get("type") == "ui_morph":
            cards.append(ev["card"])

    async def kt(terms, topic="custom"):
        return terms

    await bridge.on_final_transcript(turn_id, text, "mr-IN", kt, emit)
    return cards


async def test_session_stays_on_calculus_and_fragment_keeps_board():
    b = _bridge()
    first = await _turn(b, 1, "म्हणजे integration.")
    assert first and "integra" in first[0]["title"].lower()
    simpler = await _turn(b, 2, "Can't understand what you are saying. Please explain in a with simpler manner.")
    assert b.controller.keyterm_manager.active_topic == "calculus"
    assert simpler and "newton" not in simpler[0]["title"].lower()
    assert "can't understand" not in simpler[0]["title"].lower()  # no placeholder titled with the sentence
    assert await _turn(b, 3, "मी.") == []  # mis-heard fragment: board untouched
    assert b.controller.keyterm_manager.active_topic == "calculus"


def test_turn_hints_follow_current_question_and_flag_fragments():
    b = _bridge()
    b.controller.keyterm_manager.update_for_turn("integration by parts")
    hints = b.turn_hints("मी.")
    assert "mis-heard fragment" in hints and "Active topic" not in hints  # no remembered topic pushed
    new = b.turn_hints("Explain photosynthesis with the Calvin cycle")
    assert "Active topic: biology" in new and "NEW question" in new


def test_follow_up_card_prompt_carries_previous_question():
    b = _bridge()
    c = b.controller
    c.keyterm_manager.update_for_turn("integration by parts")
    c.last_question = "integration by parts"
    c.visual_sidecar.prior_question = c.last_question
    c.visual_sidecar.current_card = {"title": "Integration by Parts"}
    captured = {}

    import urllib.request

    class _Resp:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read(self):
            return b'{"choices":[{"message":{"content":"{}"}}]}'

    def fake_urlopen(req, timeout=None):
        import json

        captured["body"] = json.loads(req.data.decode("utf-8"))
        return _Resp()

    orig = urllib.request.urlopen
    urllib.request.urlopen = fake_urlopen
    try:
        c.visual_sidecar._call_sarvam_card_sync("k", "Inme kuch aur hi change kar deta hai.", "calculus")
    finally:
        urllib.request.urlopen = orig
    user_msg = captured["body"]["messages"][-1]["content"]
    assert "Previous question: integration by parts" in user_msg
    assert "do NOT switch to another subject" in user_msg
    assert "for_question" in captured["body"]["messages"][0]["content"]


async def test_board_follows_every_question_via_context_aware_card_llm(monkeypatch):
    """Session 88ab189f5fe1 / 50e93b728522: the voice answered right but the board kept
    the previous question (keyword detection missed "Newton's law of motion", "what is
    velocity", and interrupted cards were never redrawn). Now the card LLM gets the
    conversation context and decides new question / follow-up / noise itself."""
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    b = _bridge()
    b.session.mode = "cloud"
    vs = b.controller.visual_sidecar
    seen: list[str] = []

    def fake_llm(api_key, transcript, topic):
        # Record what the card LLM is told, answer like a context-aware model.
        import json as _json
        seen.append(transcript)
        prev = vs.prior_question or ""
        low = transcript.lower()
        if low in ("okay.", "मी."):
            return {"skip": True}
        if "samajh" in low or "simpler" in low:
            q, title = f"Explain {prev} in simpler words", f"{prev} (simple)"
        else:
            q, title = transcript, transcript.rstrip(".")
        return {"card_type": "formula_card", "title": title, "latex": r"x", "note": "n",
                "concept_breakdown": "b", "solved_example": None, "for_question": q}

    monkeypatch.setattr(vs, "_call_sarvam_card_sync", fake_llm)

    async def board_after(turn, text):
        cards = await _turn(b, turn, text)
        return cards[-1]["title"] if cards else None

    assert await board_after(1, "Newton's law of motion.") == "Newton's law of motion"
    assert await board_after(2, "Dijkstra.") == "Dijkstra"
    assert await board_after(3, "Integration.") == "Integration"
    # Follow-up: card on the SAME concept, with the previous question as context.
    assert await board_after(4, "Samajh nahi aaya, phir se samjhao.") == "Integration. (simple)"
    assert vs.board_question == "Explain Integration. in simpler words"
    # Keyword detection misses this question entirely; the board still follows it.
    assert await board_after(5, "why is the sky blue") == "why is the sky blue"
    # Noise: card LLM says skip -> board unchanged.
    assert await board_after(6, "Okay.") is None and vs.current_card["title"] == "why is the sky blue"
    # Voice hints never carry a remembered topic for a message that names none.
    assert "Active topic" not in b.turn_hints("why is the sky blue")


async def test_keyword_presets_never_replace_the_question_when_llm_is_available(monkeypatch):
    from stem_brain.visual_sidecar import VisualSidecar

    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    vs = VisualSidecar()
    asked: list[str] = []

    def fake_llm(api_key, transcript, topic):
        asked.append(transcript)
        return {"card_type": "formula_card", "title": "Frequency of Light", "latex": r"c = f\lambda",
                "note": "n", "concept_breakdown": "b", "solved_example": None}

    monkeypatch.setattr(vs, "_call_sarvam_card_sync", fake_llm)
    card = await vs.generate_card("What decides the frequency of light?", topic="physics")
    assert asked == ["What decides the frequency of light?"]
    assert card["title"] == "Frequency of Light"  # not the canned "Sine Wave" preset


async def test_failed_llm_gives_no_unrelated_canned_card(monkeypatch):
    from stem_brain.visual_sidecar import VisualSidecar

    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    vs = VisualSidecar()

    def boom(*a, **k):
        raise TimeoutError("llm down")

    monkeypatch.setattr(vs, "_call_sarvam_card_sync", boom)
    # Any chemistry question used to get the pH card; now the board shows THIS question.
    card = await vs.generate_card("Explain the structure of benzene", topic="chemistry")
    assert card["title"] == "Explain the structure of benzene"
    # A concept named in the question still gets its matching card.
    card = await vs.generate_card("pH of 0.01 M HCl", topic="chemistry")
    assert card is not None and "ph" in card["title"].lower()


def test_voice_prompt_has_no_cross_topic_examples():
    from stem_brain.prompts import STEM_TUTOR_SYSTEM_PROMPT

    assert "Kirchhoff's voltage law puch rahe ho" not in STEM_TUTOR_SYSTEM_PROMPT
    assert "NEVER introduce a different topic" in STEM_TUTOR_SYSTEM_PROMPT
