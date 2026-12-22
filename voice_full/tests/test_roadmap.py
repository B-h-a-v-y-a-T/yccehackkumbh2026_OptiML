"""Phase 3 autism accessibility: Predictable Lesson Roadmap ("What's Next" bar).

* Deterministic 4-step tracker per topic (< 1 ms, no LLM calls).
* Advances on spoken "next" (4 languages) and on the Next Step button, also in "done" mode.
* roadmap_enabled refreshes the live system prompt (roadmap + whiteboard heads-up rule,
  clean English) and pushes the current roadmap state to the UI.
* The per-turn [Tutor mode] hint names the current step only while the roadmap is on.
"""

from __future__ import annotations

import re
import time

import pytest

pytest.importorskip("pipecat")

from pipecat.frames.frames import LLMMessagesAppendFrame, LLMUpdateSettingsFrame, TranscriptionFrame  # noqa: E402
from pipecat.processors.aggregators.llm_context import LLMContext  # noqa: E402
from pipecat.processors.frame_processor import FrameDirection  # noqa: E402
from pipecat.services.sarvam.llm import SarvamLLMService  # noqa: E402

from core import events  # noqa: E402
from core.accessibility import NEXT_STEP_TEXT, AccessibilityConfig  # noqa: E402
from hooks import stem_sidecar  # noqa: E402
from stem_brain.prompts import ROADMAP_PROMPT  # noqa: E402
from stem_brain.roadmap import ROADMAP_STEPS, LessonRoadmapTracker, is_next_command  # noqa: E402
from tests.test_break_and_captions import _rig  # noqa: E402
from turn_controller import ContextShaper  # noqa: E402

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_HINGLISH = {"haan", "nahi", "accha", "acha", "yaar", "bhai", "kya", "hai", "aap", "samjha", "theek", "aur", "mein"}


def _final(text: str) -> TranscriptionFrame:
    return TranscriptionFrame(text=text, user_id="", timestamp="")


def _roadmap_events(sink):
    return sink.of("roadmap_update")


def _enable_roadmap(session):
    session.accessibility = AccessibilityConfig(roadmap_enabled=True)


# ---------------------------------------------------------------- tracker
def test_roadmap_steps_are_fixed():
    assert [(s["id"], s["index"], s["label"]) for s in ROADMAP_STEPS] == [
        ("big_idea", 0, "Big Idea"),
        ("formula", 1, "Formula"),
        ("example", 2, "Example"),
        ("quick_check", 3, "Quick Check"),
    ]
    assert all(s["hint"] for s in ROADMAP_STEPS)


def test_tracker_flow_start_advance_complete_restart():
    t = LessonRoadmapTracker()
    assert not t.observe("next", None)  # nothing to advance before a topic
    assert t.observe("Explain derivatives", "calculus") and (t.topic, t.index) == ("calculus", 0)
    assert not t.observe("why is that?", None)  # follow-up keeps the step
    assert not t.observe("tell me more about slope", "calculus")  # same topic keeps the step
    for expected in (1, 2, 3):
        assert t.observe("next", None) and t.index == expected
    assert t.observe("next", None) and t.completed  # "next" at Quick Check completes
    assert not t.observe("next", None)  # nothing after completion
    assert t.observe("Now explain Ohm's law", "electricity")
    assert (t.topic, t.index, t.completed) == ("electricity", 0, False)


@pytest.mark.parametrize(
    "text", ["Next.", "next step please", "Okay, next.", "Next step, please.", "aage badho", "Agla step",
             "आगे बढ़ो", "अगला", "नेक्स्ट स्टेप", "पुढे चला", "पुढचं", "haan next", "Edi next"],
)
def test_next_command_detected(text):
    assert is_next_command(text)


@pytest.mark.parametrize(
    "text", ["next question", "next example please", "what comes next in Dijkstra",
             "the next term in the series is what", "Explain Ohm's law", ""],
)
def test_next_command_not_triggered(text):
    assert not is_next_command(text)


def test_tracker_observe_under_one_ms():
    t = LessonRoadmapTracker()
    t.start("calculus")
    n = 2000
    t0 = time.perf_counter()
    for i in range(n):
        t.observe("okay next please" if i % 2 else "why does the slope change", None)
        if t.completed:
            t.start("calculus")
    per_call_ms = (time.perf_counter() - t0) * 1000 / n
    assert per_call_ms < 1.0, per_call_ms


def test_step_hint_is_clean_english_and_names_the_step():
    t = LessonRoadmapTracker()
    t.start("calculus")
    t.advance()
    hint = t.step_hint()
    assert "step 2 of 4, Formula" in hint and "next step will be Example" in hint
    for h in (hint, ROADMAP_PROMPT):
        assert h.isascii() and not _DEVANAGARI_RE.search(h)
        assert {w for w in re.findall(r"[a-z]+", h.lower()) if w in _HINGLISH} == set()


# ---------------------------------------------------------------- bridge
def test_bridge_tracks_silently_when_disabled_and_hints_only_when_enabled(session):
    brain = stem_sidecar.StemBrainBridge(session)
    assert brain.update_roadmap(1, "Explain Ohm's law and current") is None  # roadmap off: no event
    assert brain.roadmap.active  # ... but tracked, so turning it on shows the real step
    assert "Lesson roadmap" not in brain.turn_hints("why?")

    _enable_roadmap(session)
    ev = brain.update_roadmap(2, "next")
    assert ev["type"] == "roadmap_update" and ev["enabled"] is True
    assert ev["current_step_id"] == "formula" and ev["turn_id"] == 2
    assert [s["label"] for s in ev["steps"]] == ["Big Idea", "Formula", "Example", "Quick Check"]
    assert "Lesson roadmap: step 2 of 4, Formula" in brain.turn_hints("ok")


# ---------------------------------------------------------------- voice + button integration
async def test_voice_next_advances_and_shaper_carries_step(session, sink):
    _enable_roadmap(session)
    brain = stem_sidecar.StemBrainBridge(session)
    gate, guard, _, guard_pushed, _ = _rig(session, brain=brain)
    session.session_state = events.ACTIVE_SESSION

    await guard.process_frame(_final("Explain Ohm's law and current"), FrameDirection.DOWNSTREAM)
    first = _roadmap_events(sink)[-1]
    assert first["current_step_id"] == "big_idea" and first["topic"]

    await guard.process_frame(_final("Next."), FrameDirection.DOWNSTREAM)
    ev = _roadmap_events(sink)[-1]
    assert ev["current_step_id"] == "formula" and ev["turn_id"] == session.turn_id

    # The very next LLM run is told to teach the Formula step.
    shaper = ContextShaper(session, brain=brain)
    ctx = LLMContext()
    ctx.set_messages([{"role": "user", "content": "Next."}])
    shaper.shape(ctx)
    assert "Lesson roadmap: step 2 of 4, Formula" in ctx.get_messages()[-1]["content"]


@pytest.mark.parametrize("spoken_next", ["आगे बढ़ो", "पुढे चला", "aage chalo"])
async def test_next_in_done_mode_advances_on_commit(session, sink, spoken_next):
    _enable_roadmap(session)
    session.terminator_mode = True
    brain = stem_sidecar.StemBrainBridge(session)
    brain.roadmap.start("electricity")
    gate, guard, *_ = _rig(session, brain=brain)
    session.session_state = events.ACTIVE_SESSION

    await guard.process_frame(_final(spoken_next), FrameDirection.DOWNSTREAM)
    assert _roadmap_events(sink) == []  # held in the Walkie-Talkie draft until "done"
    await guard.process_frame(_final("done"), FrameDirection.DOWNSTREAM)
    assert _roadmap_events(sink)[-1]["current_step_id"] == "formula"


async def test_next_step_button_advances_even_in_done_mode(session, sink):
    _enable_roadmap(session)
    session.terminator_mode = True
    session.detected_language = "en-IN"
    brain = stem_sidecar.StemBrainBridge(session)
    brain.roadmap.start("calculus")
    brain.roadmap.advance()  # at Formula
    gate, guard, _, guard_pushed, _ = _rig(session, brain=brain)
    session.session_state = events.ACTIVE_SESSION

    await gate.handle_client_action("next_step_request", {})
    assert _roadmap_events(sink)[-1]["current_step_id"] == "example"
    appends = [f for f in guard_pushed if isinstance(f, LLMMessagesAppendFrame)]
    assert appends and appends[-1].messages[-1]["content"] == NEXT_STEP_TEXT


async def test_break_does_not_touch_roadmap(session, sink):
    _enable_roadmap(session)
    brain = stem_sidecar.StemBrainBridge(session)
    brain.roadmap.start("calculus")
    brain.roadmap.advance()
    gate, guard, *_ = _rig(session, brain=brain)
    session.session_state = events.ACTIVE_SESSION
    await guard.process_frame(_final("Take a break Edi"), FrameDirection.DOWNSTREAM)
    await guard.process_frame(_final("next"), FrameDirection.DOWNSTREAM)  # ignored on break
    await guard.process_frame(_final("Hey Edi"), FrameDirection.DOWNSTREAM)
    assert (brain.roadmap.topic, brain.roadmap.index) == ("calculus", 1)
    assert _roadmap_events(sink) == []


# ---------------------------------------------------------------- accessibility toggle
async def test_roadmap_toggle_refreshes_prompt_and_pushes_state(session, sink):
    brain = stem_sidecar.StemBrainBridge(session)
    brain.roadmap.start("calculus")
    gate, *_ = _rig(session, brain=brain)
    gate.roadmap_event_fn = brain.roadmap_event
    gate.llm_settings_cls = SarvamLLMService.Settings
    gate.base_system_prompt = stem_sidecar.get_system_prompt()
    pushed: list = []

    async def capture(frame, direction=None):
        pushed.append(frame)

    gate.push_frame = capture  # type: ignore[method-assign]
    settings = SarvamLLMService.Settings(system_instruction=stem_sidecar.get_system_prompt())

    await gate.handle_client_action("set_accessibility_config", {"roadmap_enabled": True})
    settings.apply_update([f for f in pushed if isinstance(f, LLMUpdateSettingsFrame)][-1].delta)
    assert settings.system_instruction.count(ROADMAP_PROMPT) == 1
    assert "WHITEBOARD HEADS-UP" in settings.system_instruction
    assert sink.of("accessibility_config_update")[-1]["roadmap_enabled"] is True
    ev = _roadmap_events(sink)[-1]
    assert ev["enabled"] is True and ev["topic"] == "calculus" and ev["current_step_id"] == "big_idea"

    # Re-sending the same flag does not spam roadmap events.
    n = len(_roadmap_events(sink))
    await gate.handle_client_action("set_accessibility_config", {"roadmap_enabled": True, "sensory_calm_mode": True})
    assert len(_roadmap_events(sink)) == n

    await gate.handle_client_action("set_accessibility_config", {"roadmap_enabled": False})
    settings.apply_update([f for f in pushed if isinstance(f, LLMUpdateSettingsFrame)][-1].delta)
    assert ROADMAP_PROMPT not in settings.system_instruction
    assert _roadmap_events(sink)[-1]["enabled"] is False
