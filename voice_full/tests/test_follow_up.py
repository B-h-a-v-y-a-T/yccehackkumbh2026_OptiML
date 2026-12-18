"""STEMina follow-up chips / starter buttons: a `follow_up` client-message is a full turn."""

import asyncio

import pytest

pytest.importorskip("pipecat")

from pipecat.frames.frames import LLMMessagesAppendFrame  # noqa: E402

from wake_word_gate import PrivacyWakeWordGate  # noqa: E402
from tests.test_stem_brain_integration import make_guard, wait_for  # noqa: E402


async def test_gate_routes_follow_up_text(session):
    gate = PrivacyWakeWordGate(session, None)
    got = []

    async def on_follow_up(text):
        got.append(text)

    gate.on_follow_up = on_follow_up
    # Exactly what the UI sends: client-message { t: "follow_up", d: { text, turn_id } }
    await gate.handle_client_action("follow_up", {"text": "  Why a min-heap?  ", "turn_id": 3})
    await gate.handle_client_action("follow_up", {"text": "   ", "turn_id": 3})  # ignored
    await gate.handle_client_action("follow_up", None)  # ignored
    assert got == ["Why a min-heap?"]


async def test_inject_text_turn_runs_llm_and_sidecar(session, sink):
    applied = []
    guard = make_guard(session, applied)
    pushed = []

    async def capture(frame, direction=None):
        pushed.append(frame)

    guard.push_frame = capture  # type: ignore[method-assign]
    before = session.turn_id
    await guard.inject_text_turn("Dijkstra mein priority queue kyun lagta hai?")

    # New turn, fence open for the reply, transcript reported to the UI.
    assert session.turn_id == before + 1
    assert session.allow_tts_audio()
    assert any(ev.get("final_transcript") == "Dijkstra mein priority queue kyun lagta hai?" for ev in sink.of("telemetry"))
    # The question reaches the LLM as a user message with run_llm.
    appends = [f for f in pushed if isinstance(f, LLMMessagesAppendFrame)]
    assert len(appends) == 1 and appends[0].run_llm
    assert appends[0].messages == [{"role": "user", "content": "Dijkstra mein priority queue kyun lagta hai?"}]
    # Person 2 sidecar still fires for typed questions: keyterms + a visual card.
    assert await wait_for(lambda: sink.of("ui_morph"))
    assert all(ev["turn_id"] == session.turn_id for ev in sink.of("ui_morph"))


async def test_inject_text_turn_drops_empty(session, sink):
    guard = make_guard(session, [])
    pushed = []

    async def capture(frame, direction=None):
        pushed.append(frame)

    guard.push_frame = capture  # type: ignore[method-assign]
    await guard.inject_text_turn("...")
    await asyncio.sleep(0)
    assert not pushed


async def test_follow_up_during_tutor_speech_is_a_barge_in(session, sink):
    """Chip pressed mid-answer: flush_audio for the new turn, then one text turn (no double bump)."""
    guard = make_guard(session, [])

    async def capture(frame, direction=None):
        pass

    guard.push_frame = capture  # type: ignore[method-assign]
    await session.on_user_started_speaking()
    await session.on_user_stopped_speaking()
    await session.on_bot_started_speaking()
    before = session.turn_id

    assert session.busy
    await session.on_user_started_speaking()  # what bot.on_follow_up does first
    await guard.inject_text_turn("Time complexity kaise nikali?", turn_started=True)

    assert session.turn_id == before + 1
    flush = sink.of("flush_audio")
    assert flush and flush[-1]["turn_id"] == session.turn_id
    await session.on_bot_stopped_speaking()
    assert session.last_barge_in_ms is not None


async def test_echoed_control_tags_are_never_spoken():
    from hooks.stem_sidecar import tts_sanitize_transform

    assert await tts_sanitize_transform("Tutor mode: Active topic: algorithms. ") == ""
    assert await tts_sanitize_transform("[Tutor mode: Active topic: algorithms.]") == ""
    assert await tts_sanitize_transform("[Reply language: hi-IN]") == ""
    out = await tts_sanitize_transform("Dijkstra greedy hai. [Tutor mode: Active topic: algorithms.] ")
    assert out.strip() == "Dijkstra greedy hai." and out.endswith(" ")
