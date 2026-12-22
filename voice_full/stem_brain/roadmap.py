"""Predictable Lesson Roadmap (Calm Mode, Phase 3): a deterministic 4-step tracker.

Big Idea -> Formula -> Example -> Quick Check, one roadmap per active STEM topic.
Pure Python, no I/O and no LLM calls: `observe()` is a few token comparisons.

* A message that names a NEW topic starts that topic's roadmap at step 1.
* "next" / "next step" (English, Hinglish, Hindi, Marathi) or the Next Step button
  advances one step; "next" at Quick Check marks the roadmap complete.
* Anything else (follow-ups, "repeat that", "why?") keeps the current step.
"""

from __future__ import annotations

import unicodedata
from dataclasses import dataclass
from typing import Any

from core.text_utils import normalize_for_intent
from stem_brain.keyterms import GENERAL_TOPIC

ROADMAP_STEPS: list[dict[str, Any]] = [
    {"id": "big_idea", "index": 0, "label": "Big Idea", "hint": "Core concept in plain words"},
    {"id": "formula", "index": 1, "label": "Formula", "hint": "Key rule or equation on the board"},
    {"id": "example", "index": 2, "label": "Example", "hint": "Worked step-by-step walkthrough"},
    {"id": "quick_check", "index": 3, "label": "Quick Check", "hint": "One short check question"},
]

NEXT_PHRASES: tuple[str, ...] = (
    # English
    "next",
    "next step",
    "next one",
    "go next",
    "go on",
    "move on",
    "continue",
    # Hinglish
    "aage",
    "aage badho",
    "aage chalo",
    "agla",
    "agla step",
    "next karo",
    # Hindi (Devanagari)
    "आगे",
    "आगे बढ़ो",
    "आगे चलो",
    "अगला",
    "अगला स्टेप",
    "नेक्स्ट",
    "नेक्स्ट स्टेप",
    # Marathi (Devanagari + Roman)
    "पुढे",
    "पुढे चला",
    "पुढचं",
    "पुढची स्टेप",
    "pudhe",
    "pudhe chala",
)

# Politeness / filler words allowed around a next command ("okay next please").
_FILLERS = frozenset(
    {"ok", "okay", "please", "pls", "haan", "han", "ha", "yes", "yeah", "achha", "accha", "acha", "theek", "thik",
     "hai", "ji", "now", "so", "the", "and", "edi", "step", "हाँ", "हां", "ठीक", "है", "जी", "अच्छा", "प्लीज़", "करो", "कर",
     "बढ़ो", "चला", "करा"}
)
# "next question" / "next example" ask for new content, not the next roadmap step.
_NOT_NEXT_WORDS = frozenset({"question", "questions", "example", "examples", "topic", "chapter", "sawal", "सवाल"})


def _tokens(text: str) -> list[str]:
    return normalize_for_intent(unicodedata.normalize("NFKC", text or "")).split()


_NEXT_COMPILED = [tuple(_tokens(p)) for p in NEXT_PHRASES]


def is_next_command(text: str | None) -> bool:
    """True when the whole utterance is a short "next" command (fillers allowed)."""
    toks = _tokens(text or "")
    if not toks or len(toks) > 5 or any(t in _NOT_NEXT_WORDS for t in toks):
        return False
    for phrase in _NEXT_COMPILED:
        n = len(phrase)
        for i in range(len(toks) - n + 1):
            if tuple(toks[i : i + n]) == phrase:
                rest = toks[:i] + toks[i + n :]
                if all(t in _FILLERS for t in rest):
                    return True
    return False


@dataclass
class LessonRoadmapTracker:
    topic: str | None = None
    index: int = 0
    completed: bool = False

    @property
    def active(self) -> bool:
        return self.topic is not None

    @property
    def step(self) -> dict[str, Any]:
        return ROADMAP_STEPS[self.index]

    def start(self, topic: str) -> None:
        self.topic, self.index, self.completed = topic, 0, False

    def advance(self) -> bool:
        """One step forward; at Quick Check it marks the roadmap complete. True if changed."""
        if not self.active or self.completed:
            return False
        if self.index < len(ROADMAP_STEPS) - 1:
            self.index += 1
        else:
            self.completed = True
        return True

    def observe(self, text: str, detected_topic: str | None, *, next_requested: bool = False) -> bool:
        """Update from one committed student turn. True when the roadmap changed."""
        if next_requested or is_next_command(text):
            return self.advance()
        if detected_topic and detected_topic != GENERAL_TOPIC and detected_topic != self.topic:
            self.start(detected_topic)
            return True
        return False

    def snapshot(self) -> dict[str, Any]:
        return {
            "topic": self.topic,
            "topic_label": self.topic.replace("_", " ") if self.topic else None,
            "current_index": self.index,
            "current_step_id": self.step["id"],
            "completed": self.completed,
            "steps": [dict(s) for s in ROADMAP_STEPS],
        }

    def step_hint(self) -> str:
        """Per-turn instruction for the tutor (plain English; the language tag still rules)."""
        if not self.active:
            return ""
        if self.completed:
            return (
                "Lesson roadmap: all 4 steps of this topic are done. Briefly confirm the student finished "
                "this topic and offer one concrete choice: review a step, or start a new topic."
            )
        s = self.step
        n = self.index + 1
        upcoming = ROADMAP_STEPS[self.index + 1]["label"] if self.index + 1 < len(ROADMAP_STEPS) else None
        nxt = f" The next step will be {upcoming}." if upcoming else " This is the last step."
        return (
            f"Lesson roadmap: step {n} of 4, {s['label']} ({s['hint']}). Teach only this step now.{nxt}"
        )
