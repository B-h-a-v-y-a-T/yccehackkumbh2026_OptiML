"""Real-time topic mastery tracker and rule-based adaptive learning path router."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

ROUTE_REMEDIAL = "remedial"
ROUTE_STANDARD = "standard"
ROUTE_ADVANCED_SKIP = "advanced_skip"

VALID_ROUTES = (ROUTE_REMEDIAL, ROUTE_STANDARD, ROUTE_ADVANCED_SKIP)

_ROUTE_PERSONALITY: dict[str, str] = {
    ROUTE_REMEDIAL: "analogy",
    ROUTE_STANDARD: "intuition",
    ROUTE_ADVANCED_SKIP: "exam_shortcut",
}

_ROUTE_LABELS: dict[str, str] = {
    ROUTE_REMEDIAL: "Remedial",
    ROUTE_STANDARD: "Standard",
    ROUTE_ADVANCED_SKIP: "Advanced Skip",
}

_CONFUSION_PHRASES: tuple[str, ...] = (
    "samajh nahi aaya",
    "nahi samjha",
    "confused",
    "phir se",
    "dobara",
    "difficult",
    "hard lag",
    "stuck",
    "doubt hai",
)

_MASTERY_PHRASES: tuple[str, ...] = (
    "samajh gaya",
    "got it",
    "clear hai",
    "easy",
    "next topic",
    "skip",
    "harder",
    "advanced",
    "exam level",
)

NEXT_TOPIC_SUGGESTIONS: dict[str, str] = {
    "algorithms": "Dynamic Programming & Memoization",
    "circuits": "Thevenin & Norton Equivalent Circuits",
    "linear_algebra": "Singular Value Decomposition (SVD)",
    "physics": "Damped & Driven Oscillations",
    "os_networking": "Deadlock Prevention & Banker's Algorithm",
    "general_stem": "Applied Multi-Step Problem Solving",
}


def route_for_score(mastery_score: float) -> str:
    """Map a [0.0, 1.0] mastery score to one of the three learning routes."""
    if mastery_score < 0.40:
        return ROUTE_REMEDIAL
    if mastery_score >= 0.75:
        return ROUTE_ADVANCED_SKIP
    return ROUTE_STANDARD


@dataclass
class TopicMasteryState:
    """Per-topic mastery score, active learning route, rationale, and turn history."""

    topic: str
    mastery_score: float = 0.50
    route: str = ROUTE_STANDARD
    why_reason: str = "Initial baseline at 50% -> Standard + Intuition walkthrough"
    history: list[dict[str, Any]] = field(default_factory=list)


class LearningPathTracker:
    """Deterministic <1 ms mastery scorer and 3-way adaptive learning path router."""

    def __init__(self, initial_score: float = 0.50) -> None:
        self.initial_score = max(0.0, min(1.0, float(initial_score)))
        self.topics: dict[str, TopicMasteryState] = {}

    def get_state(self, topic: str) -> TopicMasteryState:
        """Return or initialize mastery state for a topic."""
        norm_topic = (topic or "general_stem").strip() or "general_stem"
        if norm_topic not in self.topics:
            init_route = route_for_score(self.initial_score)
            pct = int(round(self.initial_score * 100))
            self.topics[norm_topic] = TopicMasteryState(
                topic=norm_topic,
                mastery_score=self.initial_score,
                route=init_route,
                why_reason=f"Initial baseline at {pct}% on {norm_topic} -> {_ROUTE_LABELS[init_route]} walkthrough",
            )
        return self.topics[norm_topic]

    def get_route(self, topic: str) -> str:
        """Return the current learning route for a topic without mutating state."""
        norm_topic = (topic or "general_stem").strip() or "general_stem"
        if norm_topic not in self.topics:
            return route_for_score(self.initial_score)
        return self.topics[norm_topic].route

    def get_next_topic(self, topic: str) -> str:
        """Return the recommended next advanced topic for the given domain."""
        norm_topic = (topic or "general_stem").strip() or "general_stem"
        return NEXT_TOPIC_SUGGESTIONS.get(norm_topic, NEXT_TOPIC_SUGGESTIONS["general_stem"])

    def update_turn(
        self,
        topic: str,
        transcript: str,
        has_misconception: bool = False,
        socratic_active: bool = False,
    ) -> dict[str, Any]:
        """Evaluate turn signals in <1 ms, update mastery score, and route path."""
        state = self.get_state(topic)
        prev_score = state.mastery_score
        prev_route = state.route
        text = (transcript or "").lower()

        has_confusion = any(phrase in text for phrase in _CONFUSION_PHRASES)
        has_mastery = any(phrase in text for phrase in _MASTERY_PHRASES)

        delta = 0.0
        signals: list[str] = []

        if has_misconception:
            delta -= 0.20
            signals.append("conceptual mix-up")
        if has_confusion:
            delta -= 0.12
            signals.append("confusion signal")
        if has_mastery and not has_misconception and not has_confusion:
            delta += 0.15
            signals.append("comprehension/mastery signal")
        elif socratic_active and not has_misconception and not has_confusion:
            delta += 0.10
            signals.append("clean Socratic follow-up")

        new_score = round(max(0.0, min(1.0, prev_score + delta)), 4)
        new_route = route_for_score(new_score)
        recommended_personality = _ROUTE_PERSONALITY[new_route]
        next_topic = self.get_next_topic(state.topic)
        pct = int(round(new_score * 100))
        signal_desc = " & ".join(signals) if signals else "steady turn"

        if new_route == ROUTE_REMEDIAL:
            if delta < 0:
                why_reason = (
                    f"Mastery dropped to {pct}% on {state.topic} after {signal_desc} "
                    "-> routing to Remedial + Analogy mode"
                )
            else:
                why_reason = (
                    f"Mastery at {pct}% on {state.topic} (< 40%) "
                    "-> continuing Remedial + Analogy scaffolding"
                )
        elif new_route == ROUTE_ADVANCED_SKIP:
            why_reason = (
                f"Mastery reached {pct}% on {state.topic} "
                f"-> skipping basics to Exam Shortcuts & edge cases (next: {next_topic})"
            )
        else:
            if delta != 0:
                why_reason = (
                    f"Mastery updated to {pct}% on {state.topic} ({signal_desc}) "
                    "-> Standard + Intuition walkthrough"
                )
            else:
                why_reason = (
                    f"Mastery steady at {pct}% on {state.topic} "
                    "-> Standard + Intuition walkthrough"
                )

        state.mastery_score = new_score
        state.route = new_route
        state.why_reason = why_reason
        state.history.append(
            {
                "transcript": transcript,
                "delta": round(delta, 4),
                "mastery_score": new_score,
                "route": new_route,
                "signals": list(signals),
                "why": why_reason,
            }
        )

        return {
            "topic": state.topic,
            "previous_score": prev_score,
            "mastery_score": new_score,
            "mastery_pct": pct,
            "delta": round(delta, 4),
            "previous_route": prev_route,
            "route": new_route,
            "route_changed": new_route != prev_route,
            "score_changed": abs(new_score - prev_score) > 1e-9,
            "recommended_personality": recommended_personality,
            "why": why_reason,
            "next_topic": next_topic,
            "signals": signals,
        }

    def export_summary_lines(self) -> list[str]:
        """Format per-topic mastery and adaptive routing summary for lecture notes."""
        if not self.topics:
            return ["- No topic mastery updates recorded yet (default `Standard` at 50%)."]

        lines: list[str] = []
        for state in self.topics.values():
            pct = int(round(state.mastery_score * 100))
            topic_label = state.topic.replace("_", " ").title()
            route_label = _ROUTE_LABELS.get(state.route, state.route)
            lines.append(
                f"- **{topic_label}:** {pct}% mastery | Route: `{route_label}` — {state.why_reason}"
            )
        return lines
