"""Turn state machine and turn_id barge-in synchronization for STEM Brain."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from typing import Any

from stem_brain.keyterms import KeytermManager
from stem_brain.prompts import build_tutor_messages, detect_mode_command
from stem_brain.visual_sidecar import VisualSidecar

EmitCallback = Callable[[dict[str, Any]], Awaitable[None]]

_NOTES_TRIGGERS = ("export notes", "notes bana do", "lecture notes", "summary notes")


class StemBrainController:
    """Coordinates keyterm updates and non-blocking visual sidecar tasks per turn."""

    def __init__(
        self,
        keyterm_manager: KeytermManager | None = None,
        visual_sidecar: VisualSidecar | None = None,
    ) -> None:
        self.current_turn_id: int = 0
        self.keyterm_manager = keyterm_manager or KeytermManager()
        self.visual_sidecar = visual_sidecar or VisualSidecar()
        self.personality: str = "intuition"
        self.socratic: bool = False
        self.session_log: list[dict[str, Any]] = []
        self._active_sidecar_task: asyncio.Task[None] | None = None

    def build_tutor_messages_for_turn(
        self,
        transcript: str,
        is_noisy_ambiguous: bool = False,
    ) -> list[dict[str, str]]:
        """Build LLM messages using current active topic, personality, and Socratic state."""
        return build_tutor_messages(
            transcript,
            active_topic=self.keyterm_manager.active_topic,
            is_noisy_ambiguous=is_noisy_ambiguous,
            personality=self.personality,
            socratic=self.socratic,
        )

    async def _cancel_active_task(self) -> None:
        """Cancel and cleanly await any in-flight sidecar task."""
        task = self._active_sidecar_task
        self._active_sidecar_task = None
        if task is None or task.done():
            return
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass

    async def on_user_started_speaking(self) -> int:
        """Advance turn_id on barge-in and cancel any stale sidecar task."""
        self.current_turn_id += 1
        await self._cancel_active_task()
        return self.current_turn_id

    async def on_final_transcript(
        self,
        transcript: str,
        emit_callback: EmitCallback,
    ) -> asyncio.Task[None]:
        """Emit keyterms if changed and spawn a fenced background sidecar task."""
        turn_id = self.current_turn_id
        active_topic = self.keyterm_manager.active_topic

        mode_cmd = detect_mode_command(transcript)
        if mode_cmd is not None and turn_id == self.current_turn_id:
            new_personality = str(mode_cmd.get("personality", self.personality))
            new_socratic = bool(mode_cmd.get("socratic", self.socratic))
            if new_personality != self.personality or new_socratic != self.socratic:
                self.personality = new_personality
                self.socratic = new_socratic
                await emit_callback(
                    {
                        "type": "mode_update",
                        "turn_id": turn_id,
                        "personality": self.personality,
                        "socratic": self.socratic,
                    }
                )

        if any(trigger in transcript.lower() for trigger in _NOTES_TRIGGERS):
            if turn_id == self.current_turn_id:
                await emit_callback(
                    {
                        "type": "lecture_notes",
                        "turn_id": turn_id,
                        "markdown": self.export_lecture_notes(),
                    }
                )

        keyterm_update = self.keyterm_manager.update_for_turn(transcript)
        if keyterm_update is not None and turn_id == self.current_turn_id:
            active_topic = keyterm_update["topic"]
            await emit_callback(
                {
                    "type": "keyterms_update",
                    "turn_id": turn_id,
                    "topic": keyterm_update["topic"],
                    "keyterms": keyterm_update["keyterms"],
                }
            )

        await self._cancel_active_task()

        async def _run_sidecar() -> None:
            try:
                card = await self.visual_sidecar.generate_card(
                    transcript,
                    topic=active_topic,
                )
                if turn_id == self.current_turn_id:
                    self.session_log.append(
                        {
                            "turn_id": turn_id,
                            "transcript": transcript,
                            "topic": active_topic,
                            "keyterms": list(self.keyterm_manager.active_keyterms),
                            "card": card,
                            "misconception_alert": card.get("misconception_alert"),
                        }
                    )
                    ui_msg: dict[str, Any] = {
                        "type": "ui_morph",
                        "turn_id": turn_id,
                        "card": card,
                    }
                    if card.get("board_layout") == "example_only":
                        ui_msg["target_zone"] = "right_steps"
                        ui_msg["action"] = "solve_example"
                    await emit_callback(ui_msg)
            except asyncio.CancelledError:
                return

        task = asyncio.create_task(_run_sidecar(), name=f"sidecar_turn_{turn_id}")
        self._active_sidecar_task = task
        return task

    def export_lecture_notes(self, session_title: str = "STEM Voice Session Notes") -> str:
        """Export a structured Markdown revision sheet from non-interrupted turns."""
        lines: list[str] = [f"# {session_title}", ""]

        topics: list[str] = []
        vocab: list[str] = []
        seen_vocab: set[str] = set()
        misconceptions: list[dict[str, str]] = []
        follow_ups: list[str] = []
        seen_follow_ups: set[str] = set()
        seen_cards: set[str] = set()
        visual_blocks: list[str] = []

        for entry in self.session_log:
            topic = entry["topic"].replace("_", " ").title()
            if topic not in topics:
                topics.append(topic)

            for term in entry.get("keyterms", [])[:10]:
                if term.lower() not in seen_vocab:
                    seen_vocab.add(term.lower())
                    vocab.append(term)

            alert = entry.get("misconception_alert")
            if isinstance(alert, dict):
                misconceptions.append(alert)

            card = entry.get("card", {})
            ctype = card.get("card_type")
            title = card.get("title", "Concept")
            card_key = f"{ctype}:{title}"
            if card_key not in seen_cards:
                seen_cards.add(card_key)
                if ctype == "formula_card":
                    visual_blocks.append(f"### {title}\n$$\n{card['latex']}\n$$\n_{card.get('note', '')}_\n")
                elif ctype == "code_highlight":
                    lang = card.get("language", "python")
                    code_str = "\n".join(card.get("code", []))
                    visual_blocks.append(f"### {title}\n```{lang}\n{code_str}\n```\n")
                elif ctype == "mini_plot":
                    visual_blocks.append(
                        f"### {title}\n- Plot: `{card.get('plot_kind')}` ({card.get('x_label')} vs {card.get('y_label')})\n"
                    )

            for chip in card.get("follow_ups", []):
                if chip not in seen_follow_ups:
                    seen_follow_ups.add(chip)
                    follow_ups.append(chip)

        lines.append("## Topics Covered & Key Vocabulary")
        lines.append(f"- **Topics:** {', '.join(topics) if topics else 'General STEM'}")
        lines.append(f"- **Key Terms:** {', '.join(vocab[:15]) if vocab else 'N/A'}")
        lines.append("")

        lines.append("## Key Formulas & Code Snippets")
        if visual_blocks:
            lines.extend(visual_blocks)
        else:
            lines.append("_No visual cards recorded yet._\n")

        lines.append("## Misconceptions Corrected")
        if misconceptions:
            for item in misconceptions:
                lines.append(f"- **Claimed:** {item['claimed']} -> **Correction:** {item['correction']}")
        else:
            lines.append("- None recorded in this session.")
        lines.append("")

        lines.append("## Suggested Follow-Up Practice")
        if follow_ups:
            for chip in follow_ups[:6]:
                lines.append(f"- {chip}")
        else:
            lines.append("- Review today's formulas and try a dry-run example.")

        return "\n".join(lines).strip() + "\n"
