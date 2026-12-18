"""Non-invasive wrapper around stem_brain adding adaptive mastery & path routing."""

from __future__ import annotations

import asyncio
import copy
import re
from typing import Any

from stem_brain.controller import EmitCallback, StemBrainController
from stem_brain.pipecat_adapter import StemSidecarProcessor
from stem_brain.prompts import detect_mode_command

from adaptive_learning_path.tracker import (
    ROUTE_ADVANCED_SKIP,
    ROUTE_REMEDIAL,
    LearningPathTracker,
)

_ROUTE_DIRECTIVES: dict[str, str] = {
    ROUTE_REMEDIAL: (
        "LEARNING ROUTE (REMEDIAL): Break down prerequisites gently using an everyday "
        "analogy and check understanding with one simple question."
    ),
    "standard": (
        "LEARNING ROUTE (STANDARD): Give clear 2 to 3 sentence intuition paired with "
        "the active visual card."
    ),
    ROUTE_ADVANCED_SKIP: (
        "LEARNING ROUTE (ADVANCED SKIP): Skip basic definitions, give high-yield exam "
        "shortcuts or edge cases, and offer to jump to the next advanced topic."
    ),
}

_ACK_OR_MODE_PHRASES: tuple[str, ...] = (
    "samajh nahi aaya",
    "samajh gaya",
    "samajh aaya",
    "nahi samjha",
    "exam shortcuts",
    "exam shortcut",
    "exam_shortcut",
    "exam level",
    "next level",
    "next topic",
    "analogy mode",
    "socratic mode",
    "shortcut mode",
    "beginner mode",
    "professor mode",
    "intuition mode",
    "normal mode",
    "rigorous mode",
    "basic mode",
    "jee trick",
    "gate trick",
    "clear hai",
    "all clear",
    "crystal clear",
    "easy hai",
    "theek hai",
    "thik hai",
    "sahi hai",
    "hard lag",
    "doubt hai",
    "got it",
    "phir se",
    "aage badho",
    "aage chalo",
    "on karo",
    "off karo",
    "band karo",
    "thank you",
    "mode on",
    "mode off",
)

_FILLER_TOKENS: set[str] = {
    "analogy",
    "socratic",
    "shortcut",
    "shortcuts",
    "beginner",
    "professor",
    "intuition",
    "normal",
    "mode",
    "easy",
    "harder",
    "advanced",
    "skip",
    "confused",
    "difficult",
    "stuck",
    "dobara",
    "chalo",
    "dikhao",
    "batao",
    "samjhao",
    "karo",
    "haan",
    "han",
    "ok",
    "okay",
    "achha",
    "accha",
    "nice",
    "great",
    "thanks",
    "shukriya",
    "dhanyawad",
    "bhai",
    "yaar",
    "sir",
    "madam",
    "ab",
    "aur",
    "ya",
    "pe",
    "mein",
    "me",
    "ko",
    "ka",
    "ki",
    "ke",
    "hai",
    "ho",
    "toh",
    "na",
    "on",
    "off",
    "disable",
    "stop",
    "this",
    "that",
    "it",
    "the",
    "a",
    "an",
    "in",
    "to",
    "for",
    "of",
    "and",
    "please",
    "pls",
    "next",
    "level",
}

_RE_NON_ALNUM = re.compile(r"[^a-z0-9\s]+")
_RE_SPACES = re.compile(r"\s+")


def is_acknowledgment_or_mode_turn(transcript: str) -> bool:
    """Return True if transcript is purely an acknowledgment, progression, or mode switch."""
    if not transcript or not transcript.strip():
        return False
    text = transcript.lower()
    for phrase in _ACK_OR_MODE_PHRASES:
        text = text.replace(phrase, " ")
    text = _RE_NON_ALNUM.sub(" ", text)
    tokens = [tok for tok in _RE_SPACES.sub(" ", text).strip().split(" ") if tok]
    remaining = [tok for tok in tokens if tok not in _FILLER_TOKENS]
    return len(remaining) == 0


def _is_generic_fallback_card(card: dict[str, Any]) -> bool:
    return (
        card.get("card_type") == "formula_card"
        and isinstance(card.get("latex"), str)
        and card["latex"].startswith(r"\text{Key Concept: }")
    )


def _apply_card_learning_path(
    card: dict[str, Any],
    path_state: dict[str, Any],
) -> dict[str, Any]:
    enriched = copy.deepcopy(card)
    route = path_state["route"]
    enriched["learning_path"] = {
        "route": route,
        "mastery_pct": path_state["mastery_pct"],
        "why": path_state["why"],
    }

    follow_ups = [
        c
        for c in enriched.get("follow_ups", [])
        if isinstance(c, str)
        and c.strip()
        and c != "Step-by-step basic example dikhao"
        and not c.startswith("Skip basics -> ")
    ]

    if route == ROUTE_REMEDIAL:
        chip = "Step-by-step basic example dikhao"
        follow_ups = ([chip] + [c for c in follow_ups if c != chip])[:3]
    elif route == ROUTE_ADVANCED_SKIP:
        chip = f"Skip basics -> {path_state['next_topic']}"
        follow_ups = ([chip] + [c for c in follow_ups if c != chip])[:3]
    else:
        follow_ups = follow_ups[:3]

    enriched["follow_ups"] = follow_ups
    return enriched


class AdaptiveStemController:
    """Wraps StemBrainController to add real-time mastery tracking and adaptive routing."""

    def __init__(
        self,
        controller: StemBrainController | None = None,
        tracker: LearningPathTracker | None = None,
    ) -> None:
        self.controller = controller or StemBrainController()
        self.tracker = tracker or LearningPathTracker()
        self.manual_personality_override: bool = False
        self._last_valid_card: dict[str, Any] | None = None
        self._turn_contexts: dict[int, tuple[str, dict[str, Any]]] = {}

    @property
    def current_turn_id(self) -> int:
        return self.controller.current_turn_id

    @property
    def keyterm_manager(self):
        return self.controller.keyterm_manager

    @property
    def visual_sidecar(self):
        return self.controller.visual_sidecar

    @property
    def personality(self) -> str:
        return self.controller.personality

    @personality.setter
    def personality(self, value: str) -> None:
        self.controller.personality = value

    @property
    def socratic(self) -> bool:
        return self.controller.socratic

    @socratic.setter
    def socratic(self, value: bool) -> None:
        self.controller.socratic = value

    @property
    def session_log(self) -> list[dict[str, Any]]:
        return self.controller.session_log

    def build_tutor_messages_for_turn(
        self,
        transcript: str,
        is_noisy_ambiguous: bool = False,
    ) -> list[dict[str, str]]:
        """Build mode-aware LLM messages enriched with the current learning route."""
        msgs = self.controller.build_tutor_messages_for_turn(
            transcript,
            is_noisy_ambiguous=is_noisy_ambiguous,
        )
        route = self.tracker.get_route(self.controller.keyterm_manager.active_topic)
        directive = _ROUTE_DIRECTIVES.get(route, _ROUTE_DIRECTIVES["standard"])
        if msgs and msgs[0].get("role") == "system":
            msgs[0]["content"] = f"{msgs[0]['content']}\n\n{directive}"
        return msgs

    async def on_user_started_speaking(self) -> int:
        """Forward barge-in turn advance and task cancellation to StemBrainController."""
        return await self.controller.on_user_started_speaking()

    async def on_final_transcript(
        self,
        transcript: str,
        emit_callback: EmitCallback,
    ) -> asyncio.Task[None]:
        """Evaluate mastery, adapt personality/cards, and emit learning_path_update."""
        mode_cmd = detect_mode_command(transcript)
        if mode_cmd is not None and "personality" in mode_cmd:
            self.manual_personality_override = True

        async def _intercept_emit(event: dict[str, Any]) -> None:
            etype = event.get("type")
            if etype == "lecture_notes":
                enriched_event = dict(event)
                enriched_event["markdown"] = self.export_lecture_notes()
                await emit_callback(enriched_event)
                return

            if etype == "ui_morph":
                ev_turn_id = event.get("turn_id")
                if ev_turn_id not in self._turn_contexts:
                    await asyncio.sleep(0)
                ctx = self._turn_contexts.get(ev_turn_id)
                if ctx is not None:
                    ev_transcript, ev_path_state = ctx
                    card = event.get("card", {})
                    if (
                        self._last_valid_card is not None
                        and _is_generic_fallback_card(card)
                        and is_acknowledgment_or_mode_turn(ev_transcript)
                    ):
                        card = copy.deepcopy(self._last_valid_card)
                        self.controller.visual_sidecar.current_card = copy.deepcopy(card)
                        if (
                            self.controller.session_log
                            and self.controller.session_log[-1].get("turn_id") == ev_turn_id
                        ):
                            self.controller.session_log[-1]["card"] = copy.deepcopy(card)

                    enriched_card = _apply_card_learning_path(card, ev_path_state)
                    if not _is_generic_fallback_card(enriched_card):
                        self._last_valid_card = copy.deepcopy(enriched_card)

                    enriched_event = dict(event)
                    enriched_event["card"] = enriched_card
                    await emit_callback(enriched_event)
                    return

            await emit_callback(event)

        task = await self.controller.on_final_transcript(transcript, _intercept_emit)
        turn_id = self.controller.current_turn_id
        active_topic = self.controller.keyterm_manager.active_topic
        detect_fn = getattr(self.controller.visual_sidecar, "_try_misconception_preset", None)
        has_misconception = bool(detect_fn(transcript) is not None) if callable(detect_fn) else False

        path_state = self.tracker.update_turn(
            topic=active_topic,
            transcript=transcript,
            has_misconception=has_misconception,
            socratic_active=self.controller.socratic,
        )
        self._turn_contexts[turn_id] = (transcript, path_state)

        if (
            not self.manual_personality_override
            and path_state["route_changed"]
            and path_state["recommended_personality"] != self.controller.personality
            and turn_id == self.controller.current_turn_id
        ):
            self.controller.personality = path_state["recommended_personality"]
            await emit_callback(
                {
                    "type": "mode_update",
                    "turn_id": turn_id,
                    "personality": self.controller.personality,
                    "socratic": self.controller.socratic,
                }
            )

        if (
            (path_state["score_changed"] or path_state["route_changed"])
            and turn_id == self.controller.current_turn_id
        ):
            await emit_callback(
                {
                    "type": "learning_path_update",
                    "turn_id": turn_id,
                    "topic": path_state["topic"],
                    "mastery_score": path_state["mastery_score"],
                    "route": path_state["route"],
                    "why": path_state["why"],
                    "next_topic": path_state["next_topic"],
                }
            )

        return task

    def export_lecture_notes(
        self,
        session_title: str = "STEM Voice Session Notes",
    ) -> str:
        """Append Mastery & Adaptive Learning Path summary to stem_brain lecture notes."""
        base_md = self.controller.export_lecture_notes(session_title=session_title).rstrip()
        summary_block = "\n".join(
            [
                "## Mastery & Adaptive Learning Path",
                *self.tracker.export_summary_lines(),
            ]
        )
        marker = "## Suggested Follow-Up Practice"
        if marker in base_md:
            return base_md.replace(marker, f"{summary_block}\n\n{marker}", 1) + "\n"
        return f"{base_md}\n\n{summary_block}\n"


class AdaptiveSidecarProcessor(StemSidecarProcessor):
    """Drop-in Pipecat FrameProcessor wrapping StemSidecarProcessor with adaptive routing."""

    def __init__(
        self,
        controller: AdaptiveStemController | StemBrainController | None = None,
        stt_service: Any = None,
        tracker: LearningPathTracker | None = None,
        **kwargs: Any,
    ) -> None:
        if isinstance(controller, AdaptiveStemController):
            adaptive_ctrl = controller
        else:
            adaptive_ctrl = AdaptiveStemController(
                controller=controller,
                tracker=tracker,
            )
        super().__init__(controller=adaptive_ctrl, stt_service=stt_service, **kwargs)

    @property
    def tracker(self) -> LearningPathTracker:
        return self.controller.tracker  # type: ignore[return-value]

    def get_learning_path_state(self, topic: str | None = None) -> dict[str, Any]:
        """Return current mastery score, active route, and rationale for a topic."""
        target = topic or self.controller.keyterm_manager.active_topic
        state = self.tracker.get_state(target)
        return {
            "topic": state.topic,
            "mastery_score": state.mastery_score,
            "route": state.route,
            "why": state.why_reason,
            "next_topic": self.tracker.get_next_topic(state.topic),
        }
