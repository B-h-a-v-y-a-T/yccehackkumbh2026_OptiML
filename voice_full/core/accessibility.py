"""Framework-free Calm Mode (autism accessibility) config: flags, TTS pace, prompt block.

The frontend sends one flat RTVI client message:

    {"action": "set_accessibility_config",
     "terminator_enabled": true, "sensory_calm_mode": true, "literal_direct_mode": true}

Each flag is already resolved on the client (master toggle AND preset checkbox).

Extending in later phases: add a new ``bool`` field to ``AccessibilityConfig``
(default ``False``). ``from_payload`` picks it up by name, ``to_dict`` and the
``accessibility_config_update`` event include it, and a missing key in a payload
keeps the previous value, so older clients never reset newer flags.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, fields, replace
from typing import Any

from core import events
from stem_brain.prompts import LITERAL_DIRECT_PROMPT, ONE_STEP_PROMPT, ROADMAP_PROMPT

ACTION = "set_accessibility_config"
UPDATE_EVENT = "accessibility_config_update"

# bulbul:v4-flash accepts pace 0.5 to 2.0. 0.88 is slightly slower and clearer.
CALM_TTS_PACE = 0.88
STANDARD_TTS_PACE = 1.0


def _as_bool(value: Any) -> bool:
    if isinstance(value, str):
        return value.strip().lower() in ("1", "true", "yes", "on")
    return bool(value)


@dataclass(frozen=True)
class AccessibilityConfig:
    # Phase 1
    terminator_enabled: bool = False  # Walkie-Talkie: wait for "done" / Send
    sensory_calm_mode: bool = False  # calm UI + slower TTS pace
    literal_direct_mode: bool = False  # plain, literal, idiom-free tutor prompt
    # Phase 2
    one_step_captions: bool = False  # 1-2 sentence steps + persistent live captions
    # Phase 3
    roadmap_enabled: bool = False  # 4-step lesson roadmap + whiteboard heads-ups
    # Later flags are added here as new bool fields.

    @classmethod
    def field_names(cls) -> tuple[str, ...]:
        return tuple(f.name for f in fields(cls))

    @classmethod
    def from_payload(cls, data: Any, previous: "AccessibilityConfig | None" = None) -> "AccessibilityConfig":
        """Known flags from ``data`` win; absent ones keep ``previous``; unknown keys are ignored."""
        base = previous if previous is not None else cls()
        if not isinstance(data, dict):
            return base
        updates = {name: _as_bool(data[name]) for name in cls.field_names() if name in data}
        return replace(base, **updates)

    @property
    def tts_pace(self) -> float:
        return CALM_TTS_PACE if self.sensory_calm_mode else STANDARD_TTS_PACE

    def to_dict(self) -> dict[str, bool]:
        return asdict(self)

    def log_line(self) -> str:
        return (
            f"[ACCESSIBILITY] terminator={self.terminator_enabled} "
            f"sensory_calm={self.sensory_calm_mode} literal_direct={self.literal_direct_mode} "
            f"one_step={self.one_step_captions} roadmap={self.roadmap_enabled} "
            f"tts_pace={self.tts_pace}"
        )


def build_system_prompt(base_prompt: str, cfg: AccessibilityConfig) -> str:
    """Live system prompt: the clean base, plus each Calm Mode block whose flag is ON.

    Always rebuilt from the clean base, so toggling never stacks duplicate blocks.
    """
    parts = [(base_prompt or "").rstrip()]
    if cfg.literal_direct_mode:
        parts.append(LITERAL_DIRECT_PROMPT)
    if cfg.one_step_captions:
        parts.append(ONE_STEP_PROMPT)
    if cfg.roadmap_enabled:
        parts.append(ROADMAP_PROMPT)
    return "\n\n".join(parts)


CAPTION_EVENT = "tutor_caption"
NEXT_STEP_ACTION = "next_step_request"
# Synthetic user turn for the Next Step button (the reply language is pinned to
# the conversation's language, so this English text never flips it).
NEXT_STEP_TEXT = "Next step, please."


def tutor_caption_event(turn_id: int, text: str, *, is_final: bool, interrupted: bool = False) -> dict[str, Any]:
    ev: dict[str, Any] = {
        "type": CAPTION_EVENT,
        "turn_id": turn_id,
        "ts_ms": events.now_ms(),
        "text": text,
        "is_final": bool(is_final),
    }
    if interrupted:
        ev["interrupted"] = True
    return ev


ROADMAP_EVENT = "roadmap_update"


def roadmap_event(turn_id: int, enabled: bool, snapshot: dict[str, Any]) -> dict[str, Any]:
    return {"type": ROADMAP_EVENT, "turn_id": turn_id, "ts_ms": events.now_ms(), "enabled": bool(enabled), **snapshot}


def accessibility_update_event(turn_id: int, cfg: AccessibilityConfig) -> dict[str, Any]:
    return {
        "type": UPDATE_EVENT,
        "turn_id": turn_id,
        "ts_ms": events.now_ms(),
        **cfg.to_dict(),
        "tts_pace": cfg.tts_pace,
    }
