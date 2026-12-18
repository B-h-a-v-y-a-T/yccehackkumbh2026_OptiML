"""Person 1 voice core x Person 2 stem_brain: integration through real Pipecat.

Covers what stem_brain/INTEGRATION_README.md promises (non-blocking sidecar,
dynamic keyterms, barge-in safety, 3 card schemas, mode_update,
lecture_notes), exercised through the components the app actually runs.
"""

import asyncio

import pytest

pytest.importorskip("pipecat")

from pipecat.frames.frames import TranscriptionFrame  # noqa: E402
from pipecat.tests.utils import run_test  # noqa: E402

from core import events  # noqa: E402
from hooks import stem_sidecar  # noqa: E402
from stem_brain.visual_sidecar import LOCKED_CARD_TYPES, validate_card  # noqa: E402
from turn_controller import ContextShaper, TranscriptGuard  # noqa: E402


def make_guard(session, applied):
    async def go_to_sleep(reason):
        pass

    async def update_keyterms(terms):
        applied.append(list(terms))
        return terms

    session.mode = "offline"  # deterministic cards, never a network call
    return TranscriptGuard(session, go_to_sleep=go_to_sleep, update_keyterms=update_keyterms)


def tx(text):
    return TranscriptionFrame(text, user_id="student", timestamp="")


async def wait_for(pred, timeout=2.0):
    t = 0.0
    while not pred() and t < timeout:
        await asyncio.sleep(0.02)
        t += 0.02
    return pred()


async def test_transcript_forwarded_then_keyterms_and_card(session, sink):
    applied = []
    guard = make_guard(session, applied)
    await session.on_user_started_speaking()
    turn = session.turn_id
    down, _ = await run_test(guard, frames_to_send=[tx("Bhai Dijkstra mein priority queue kyun lagta hai?")])
    # Voice path: transcript reaches the LLM aggregator untouched.
    assert [f.text for f in down if isinstance(f, TranscriptionFrame)] == [
        "Bhai Dijkstra mein priority queue kyun lagta hai?"
    ]
    assert await wait_for(lambda: sink.of("ui_morph"))
    # Dynamic keyterms: P2 topic pack applied through P1's live (no-reconnect) path.
    assert applied and "Dijkstra" in applied[-1] and len(applied[-1]) <= 50
    kt = sink.of("keyterms_update")[-1]
    assert kt["topic"] == "algorithms" and kt["turn_id"] == turn and "ts_ms" in kt
    assert session.active_keyterms == applied[-1]
    card = sink.of("ui_morph")[-1]
    assert card["turn_id"] == turn and "ts_ms" in card
    assert card["card"]["card_type"] in LOCKED_CARD_TYPES
    validate_card(card["card"])  # P2's locked schema validator
    assert "follow_ups" in card["card"] and "misconception_alert" in card["card"]


async def test_mode_command_emits_before_llm_and_shapes_prompt(session, sink):
    guard = make_guard(session, [])
    await session.on_user_started_speaking()
    await run_test(guard, frames_to_send=[tx("Analogy mode on karo, socratic bhi on")])
    modes = sink.of("mode_update")
    assert len(modes) == 1, "exactly one mode_update (no duplicate from the async sidecar)"
    assert modes[0]["personality"] == "analogy" and modes[0]["socratic"] is True
    assert modes[0]["turn_id"] == session.turn_id and "ts_ms" in modes[0]
    hints = guard.brain.turn_hints("Ohm's law samjhao")
    assert "ANALOGY" in hints and "SOCRATIC" in hints
    await asyncio.sleep(0.1)
    assert len(sink.of("mode_update")) == 1


async def test_barge_in_drops_stale_card(session, sink):
    guard = make_guard(session, [])
    vs = guard.brain.controller.visual_sidecar
    original = vs.generate_card

    async def slow_card(transcript, topic="general_stem"):
        await asyncio.sleep(0.3)
        return await original(transcript, topic=topic)

    vs.generate_card = slow_card
    await session.on_user_started_speaking()
    stale_turn = session.turn_id
    await run_test(guard, frames_to_send=[tx("Kirchhoff's voltage law samjhao")])
    await asyncio.sleep(0.05)
    await session.on_user_started_speaking()  # barge-in mid sidecar
    await asyncio.sleep(0.45)
    assert not [e for e in sink.of("ui_morph") if e["turn_id"] == stale_turn]


async def test_misconception_card_and_notes(session, sink):
    guard = make_guard(session, [])
    await session.on_user_started_speaking()
    await run_test(guard, frames_to_send=[tx("Dijkstra works with negative edge weights na?")])
    assert await wait_for(lambda: sink.of("ui_morph"))
    alert = sink.of("ui_morph")[-1]["card"].get("misconception_alert")
    assert alert and alert["correction"]

    await session.on_user_started_speaking()
    await run_test(guard, frames_to_send=[tx("Ab notes bana do please")])
    assert await wait_for(lambda: sink.of("lecture_notes"))
    notes = sink.of("lecture_notes")[-1]
    assert notes["turn_id"] == session.turn_id and notes["markdown"].startswith("# ")
    assert "Lecture notes were just sent" in guard.brain.turn_hints("Ab notes bana do please")


def test_context_shaper_adds_tutor_tag_and_strips_old_ones():
    from types import SimpleNamespace

    from pipecat.processors.aggregators.llm_context import LLMContext

    sess = SimpleNamespace(final_transcript="Ohm's law samjhao", detected_language="hi-IN", mode="offline")
    brain = stem_sidecar.StemBrainBridge(sess)
    brain.apply_mode_command(1, "exam shortcut mode")
    shaper = ContextShaper(sess, brain=brain)
    ctx = LLMContext(
        messages=[
            {"role": "user", "content": "KVL kya hai\n[Reply language: Hindi. x]\n[Tutor mode: old]"},
            {"role": "assistant", "content": "KVL ..."},
            {"role": "user", "content": "Ohm's law samjhao"},
        ]
    )
    shaper.shape(ctx)
    msgs = ctx.get_messages()
    assert msgs[0]["content"] == "KVL kya hai"  # history stays clean
    last = msgs[-1]["content"]
    assert "[Reply language: Hindi" in last and "[Tutor mode:" in last and "EXAM SHORTCUT" in last


async def test_tts_sanitizer_transform():
    out = await stem_sidecar.tts_sanitize_transform("**KVL** says $\\sum V = 0$ and `x^2` ")
    assert not any(c in out for c in "*$`^\\")
    assert out.endswith(" ")
    assert await stem_sidecar.tts_sanitize_transform("कोई बदलाव नहीं।") == "कोई बदलाव नहीं।"


async def test_export_notes_client_action(session, sink):
    from wake_word_gate import PrivacyWakeWordGate

    gate = PrivacyWakeWordGate(session, None)
    brain = stem_sidecar.StemBrainBridge(session)

    async def on_export_notes():
        await session.emit(events.lecture_notes_event(session.turn_id, brain.export_lecture_notes()))

    gate.on_export_notes = on_export_notes
    await gate.handle_client_action("export_notes", {"action": "export_notes"})
    assert sink.of("lecture_notes") and "ts_ms" in sink.of("lecture_notes")[0]


def test_event_contract_has_all_six_types():
    assert set(events.EVENT_TYPES) == {
        "telemetry", "keyterms_update", "ui_morph", "flush_audio", "mode_update", "lecture_notes", "guardrail_update"
    }
    ev = events.mode_update_event(3, "analogy", True)
    assert ev == {**ev, "type": "mode_update", "turn_id": 3, "personality": "analogy", "socratic": True}


async def test_p2_pipecat_adapter_runs_in_real_pipecat():
    """P2's own StemSidecarProcessor also works in a started Pipecat 1.19 pipeline."""
    from stem_brain.pipecat_adapter import StemSidecarProcessor
    from stem_brain.visual_sidecar import VisualSidecar
    from stem_brain.controller import StemBrainController

    proc = StemSidecarProcessor(controller=StemBrainController(visual_sidecar=VisualSidecar(offline_mode=True)))
    down, _ = await run_test(proc, frames_to_send=[tx("Kirchhoff KVL samjhao")])
    assert any(isinstance(f, TranscriptionFrame) for f in down)
