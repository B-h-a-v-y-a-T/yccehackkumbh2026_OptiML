"""Standalone verification and interactive CLI harness for Part 2."""

from __future__ import annotations

import argparse
import asyncio
import json
from typing import Any

from stem_brain.controller import StemBrainController
from stem_brain.prompts import build_tutor_messages
from stem_brain.visual_sidecar import LOCKED_CARD_TYPES, VisualSidecar, validate_card


class _SlowVisualSidecar(VisualSidecar):
    """Test double that simulates a slow Tier-2 generation to test barge-in."""

    def __init__(self, delay_s: float = 0.25) -> None:
        super().__init__()
        self.delay_s = delay_s

    async def generate_card(
        self,
        transcript: str,
        topic: str = "general_stem",
    ) -> dict[str, Any]:
        await asyncio.sleep(self.delay_s)
        return await super().generate_card(transcript, topic=topic)


async def verify_multiturn_flow() -> None:
    """Verify Hinglish/Marathi-English flow, in-place mutation, topic swap, and Tier 2."""
    controller = StemBrainController()
    events: list[dict[str, Any]] = []

    async def emit(event: dict[str, Any]) -> None:
        events.append(event)

    # Turn 1: Dijkstra (Hinglish) -> code_highlight
    await controller.on_user_started_speaking()
    t1 = await controller.on_final_transcript(
        "Bhai Dijkstra mein priority queue kyun lagta hai?",
        emit,
    )
    await t1

    ui_t1 = [e for e in events if e["type"] == "ui_morph" and e["turn_id"] == 1]
    assert len(ui_t1) == 1
    card1 = validate_card(ui_t1[0]["card"])
    assert card1["card_type"] == "code_highlight"
    assert card1["highlight_lines"] == [1, 3]

    # Turn 2: In-place mutation -> "line 4 highlight karo"
    await controller.on_user_started_speaking()
    t2 = await controller.on_final_transcript("line 4 highlight karo", emit)
    await t2

    ui_t2 = [e for e in events if e["type"] == "ui_morph" and e["turn_id"] == 2]
    assert len(ui_t2) == 1
    card2 = validate_card(ui_t2[0]["card"])
    assert card2["card_type"] == "code_highlight"
    assert card2["code"] == card1["code"], "In-place mutation should preserve code lines"
    assert card2["highlight_lines"] == [4]

    # Turn 3: Topic swap -> Kirchhoff (Marathi-English) -> formula_card
    await controller.on_user_started_speaking()
    t3 = await controller.on_final_transcript(
        "Kirchhoff's voltage law ani KVL short madhe sanga",
        emit,
    )
    await t3

    ui_t3 = [e for e in events if e["type"] == "ui_morph" and e["turn_id"] == 3]
    assert len(ui_t3) == 1
    card3 = validate_card(ui_t3[0]["card"])
    assert card3["card_type"] == "formula_card"
    assert "Kirchhoff" in card3["title"]

    # Turn 4: Unseen topic -> Bayes Theorem -> deterministic Tier 2 fallback
    await controller.on_user_started_speaking()
    t4 = await controller.on_final_transcript(
        "Bayes Theorem mein posterior probability kaise nikalte hain?",
        emit,
    )
    await t4

    ui_t4 = [e for e in events if e["type"] == "ui_morph" and e["turn_id"] == 4]
    assert len(ui_t4) == 1
    card4 = validate_card(ui_t4[0]["card"])
    assert card4["card_type"] in LOCKED_CARD_TYPES
    assert "Bayes" in card4["title"]


async def verify_barge_in_cancellation() -> None:
    """Verify mid-turn barge-in cancels slow sidecar and emits zero stale UI."""
    controller = StemBrainController(visual_sidecar=_SlowVisualSidecar(delay_s=0.25))
    events: list[dict[str, Any]] = []

    async def emit(event: dict[str, Any]) -> None:
        events.append(event)

    turn1 = await controller.on_user_started_speaking()
    assert turn1 == 1

    task1 = await controller.on_final_transcript(
        "Bayes Theorem samjhao",
        emit,
    )

    # Simulate student interrupting mid-turn 50 ms later.
    await asyncio.sleep(0.05)
    turn2 = await controller.on_user_started_speaking()
    assert turn2 == 2
    assert task1.cancelled() or task1.done()

    # Wait past the slow sidecar's original delay to confirm no stale emission.
    await asyncio.sleep(0.30)

    stale_ui = [e for e in events if e["type"] == "ui_morph" and e["turn_id"] == 1]
    assert stale_ui == [], f"Stale UI emitted after barge-in: {stale_ui}"


async def verify_pedagogical_upgrades() -> None:
    """Verify voice mode switching, misconception alert, follow_ups, and lecture notes."""
    controller = StemBrainController(visual_sidecar=VisualSidecar(offline_mode=True))
    events: list[dict[str, Any]] = []

    async def emit(event: dict[str, Any]) -> None:
        events.append(event)

    # 1. Voice mode switching (Analogy + Socratic)
    await controller.on_user_started_speaking()
    t1 = await controller.on_final_transcript(
        "Socratic mode on karo aur Analogy mode mein Kirchhoff's voltage law samjhao",
        emit,
    )
    await t1

    mode_events = [e for e in events if e["type"] == "mode_update"]
    assert len(mode_events) == 1
    assert mode_events[0]["personality"] == "analogy"
    assert mode_events[0]["socratic"] is True

    msgs = controller.build_tutor_messages_for_turn("KVL kya hai?")
    assert "TEACHING STYLE (ANALOGY)" in msgs[0]["content"]
    assert "SOCRATIC MODE ON" in msgs[0]["content"]

    ui_t1 = [e for e in events if e["type"] == "ui_morph" and e["turn_id"] == 1][0]
    assert isinstance(ui_t1["card"].get("follow_ups"), list)
    assert len(ui_t1["card"]["follow_ups"]) >= 2

    # 2. Misconception interception ("derivative of x^2 is x^3/3")
    await controller.on_user_started_speaking()
    t2 = await controller.on_final_transcript(
        "Bhai derivative of x^2 is x^3/3 hota hai na?",
        emit,
    )
    await t2

    ui_t2 = [e for e in events if e["type"] == "ui_morph" and e["turn_id"] == 2][0]
    alert = ui_t2["card"].get("misconception_alert")
    assert isinstance(alert, dict)
    assert "x^3/3" in alert["claimed"]
    assert "2x" in alert["correction"]

    # 3. Export structured Markdown lecture notes
    notes_md = controller.export_lecture_notes()
    assert "# STEM Voice Session Notes" in notes_md
    assert "Kirchhoff's Voltage Law (KVL)" in notes_md
    assert "Differentiation vs Integration of x^2" in notes_md
    assert "## Misconceptions Corrected" in notes_md
    assert "## Suggested Follow-Up Practice" in notes_md


async def run_verify() -> None:
    await verify_multiturn_flow()
    await verify_barge_in_cancellation()
    await verify_pedagogical_upgrades()
    print("ALL PART 2 TESTS PASSED")


async def run_interactive() -> None:
    """Interactive solo CLI to inspect prompts, keyterms, and morphing cards."""
    controller = StemBrainController()
    print("STEM Brain Interactive CLI (type 'barge' to simulate barge-in, 'notes' to export, 'quit' to exit)")

    async def emit(event: dict[str, Any]) -> None:
        print(f"\n[EVENT] {json.dumps(event, indent=2)}")

    while True:
        try:
            line = await asyncio.to_thread(input, "\nStudent> ")
        except (EOFError, KeyboardInterrupt):
            break

        text = line.strip()
        if not text:
            continue
        if text.lower() in {"quit", "exit"}:
            break
        if text.lower() == "notes":
            print("\n" + controller.export_lecture_notes())
            continue
        if text.lower() == "barge":
            new_id = await controller.on_user_started_speaking()
            print(f"[BARGE-IN] turn_id -> {new_id}")
            continue

        await controller.on_user_started_speaking()
        msgs = controller.build_tutor_messages_for_turn(text)
        print(f"[PROMPT_SYS_LEN] {len(msgs[0]['content'])} chars | turn_id={controller.current_turn_id}")
        task = await controller.on_final_transcript(text, emit)
        await task


def main() -> None:
    parser = argparse.ArgumentParser(description="STEM Brain Part 2 CLI & Verifier")
    parser.add_argument("--verify", action="store_true", help="Run automated Part 2 tests")
    args = parser.parse_args()

    if args.verify:
        asyncio.run(run_verify())
    else:
        asyncio.run(run_interactive())


if __name__ == "__main__":
    main()
