"""Automated verification suite for adaptive_learning_path."""

from __future__ import annotations

import asyncio
from typing import Any

from stem_brain.controller import StemBrainController
from stem_brain.pipecat_adapter import (
    Frame,
    FrameDirection,
    FrameProcessor,
    RTVIServerMessageFrame,
    TranscriptionFrame,
    UserStartedSpeakingFrame,
)
from stem_brain.visual_sidecar import VisualSidecar, validate_card

from adaptive_learning_path import (
    AdaptiveSidecarProcessor,
    AdaptiveStemController,
    LearningPathTracker,
)


async def test_misconception_remedial_and_recovery_to_advanced_skip() -> None:
    """Verify misconception -> remedial, comprehension -> advanced_skip, card preservation, and notes."""
    base_ctrl = StemBrainController(visual_sidecar=VisualSidecar(offline_mode=True))
    controller = AdaptiveStemController(controller=base_ctrl)
    events: list[dict[str, Any]] = []

    async def emit(event: dict[str, Any]) -> None:
        events.append(event)

    # Turn 1: Misconception on algorithms drops mastery 0.50 -> 0.30 (< 0.40 -> remedial + analogy)
    await controller.on_user_started_speaking()
    t1 = await controller.on_final_transcript(
        "Bhai Dijkstra works with negative edge weights na?",
        emit,
    )
    await t1

    lp_t1 = [e for e in events if e["type"] == "learning_path_update" and e["turn_id"] == 1][0]
    assert lp_t1["topic"] == "algorithms"
    assert lp_t1["mastery_score"] < 0.40
    assert lp_t1["route"] == "remedial"
    assert lp_t1["why"]
    assert controller.personality == "analogy"

    ui_t1 = [e for e in events if e["type"] == "ui_morph" and e["turn_id"] == 1][0]
    card1 = validate_card(ui_t1["card"])
    assert ui_t1["card"]["learning_path"]["route"] == "remedial"
    assert ui_t1["card"]["learning_path"]["mastery_pct"] == 30
    assert ui_t1["card"]["learning_path"]["why"]
    assert card1["follow_ups"][0] == "Step-by-step basic example dikhao"

    # Turn 2: Establish an active Kirchhoff formula card on circuits (0.50 baseline)
    await controller.on_user_started_speaking()
    t2 = await controller.on_final_transcript(
        "Kirchhoff's voltage law samjhao",
        emit,
    )
    await t2

    ui_t2 = [e for e in events if e["type"] == "ui_morph" and e["turn_id"] == 2][0]
    assert ui_t2["card"]["card_type"] == "formula_card"
    assert ui_t2["card"]["title"] == "Kirchhoff's Voltage Law (KVL)"
    kvl_latex = ui_t2["card"]["latex"]

    # Turns 3 & 4: Comprehension/mastery turns push circuits 0.50 -> 0.65 -> 0.80 (>= 0.75 -> advanced_skip)
    # Also test Card-Preservation Fix on pure acknowledgment/mode-switch phrase!
    await controller.on_user_started_speaking()
    t3 = await controller.on_final_transcript("Got it, KVL clear hai", emit)
    await t3

    ui_t3 = [e for e in events if e["type"] == "ui_morph" and e["turn_id"] == 3][0]
    assert ui_t3["card"]["title"] == "Kirchhoff's Voltage Law (KVL)"
    assert ui_t3["card"]["latex"] == kvl_latex

    await controller.on_user_started_speaking()
    t4 = await controller.on_final_transcript(
        "Samajh gaya, next level exam shortcuts dikhao",
        emit,
    )
    await t4

    lp_t4 = [e for e in events if e["type"] == "learning_path_update" and e["turn_id"] == 4][0]
    assert lp_t4["topic"] == "circuits"
    assert lp_t4["mastery_score"] >= 0.75
    assert lp_t4["route"] == "advanced_skip"
    assert controller.personality == "exam_shortcut"

    ui_t4 = [e for e in events if e["type"] == "ui_morph" and e["turn_id"] == 4][0]
    card4 = validate_card(ui_t4["card"])
    assert card4["card_type"] == "formula_card"
    assert card4["title"] == "Kirchhoff's Voltage Law (KVL)"
    assert card4["latex"] == kvl_latex
    assert ui_t4["card"]["learning_path"]["route"] == "advanced_skip"
    assert ui_t4["card"]["learning_path"]["mastery_pct"] >= 75
    assert card4["follow_ups"][0] == "Skip basics -> Thevenin & Norton Equivalent Circuits"

    # Prompt enrichment check
    msgs = controller.build_tutor_messages_for_turn("Next question do")
    assert "LEARNING ROUTE (ADVANCED SKIP)" in msgs[0]["content"]

    # Enriched lecture notes check
    notes_md = controller.export_lecture_notes()
    assert "## Mastery & Adaptive Learning Path" in notes_md
    assert "Algorithms" in notes_md
    assert "Circuits" in notes_md
    assert "Advanced Skip" in notes_md


class _Collector(FrameProcessor):
    def __init__(self) -> None:
        super().__init__(enable_direct_mode=True)
        self.frames: list[Frame] = []

    async def process_frame(self, frame: Frame, direction: FrameDirection) -> None:
        await super().process_frame(frame, direction)
        self.frames.append(frame)


async def test_pipecat_adaptive_processor_and_tracker() -> None:
    """Verify AdaptiveSidecarProcessor and LearningPathTracker standalone API."""
    tracker = LearningPathTracker()
    res = tracker.update_turn("physics", "Samajh nahi aaya, phir se batao")
    assert res["mastery_score"] == 0.38
    assert res["route"] == "remedial"
    assert res["recommended_personality"] == "analogy"

    base_ctrl = StemBrainController(visual_sidecar=VisualSidecar(offline_mode=True))
    proc = AdaptiveSidecarProcessor(
        controller=base_ctrl,
        tracker=LearningPathTracker(),
        enable_direct_mode=True,
    )
    collector = _Collector()
    proc.link(collector)

    await proc.process_frame(UserStartedSpeakingFrame(), FrameDirection.DOWNSTREAM)
    await proc.process_frame(
        TranscriptionFrame("Samajh nahi aaya, Dijkstra phir se batao", user_id="student", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    await asyncio.sleep(0.05)

    rtvi_events = [f.data for f in collector.frames if isinstance(f, RTVIServerMessageFrame)]
    lp_events = [e for e in rtvi_events if e.get("type") == "learning_path_update"]
    ui_events = [e for e in rtvi_events if e.get("type") == "ui_morph"]
    assert len(lp_events) == 1
    assert lp_events[0]["route"] == "remedial"
    assert len(ui_events) == 1
    assert ui_events[0]["card"]["learning_path"]["route"] == "remedial"

    state = proc.get_learning_path_state("algorithms")
    assert state["route"] == "remedial"
    assert state["mastery_score"] == 0.38


async def run_all() -> None:
    await test_misconception_remedial_and_recovery_to_advanced_skip()
    await test_pipecat_adaptive_processor_and_tracker()
    print("ALL ADAPTIVE LEARNING PATH TESTS PASSED")


if __name__ == "__main__":
    asyncio.run(run_all())
