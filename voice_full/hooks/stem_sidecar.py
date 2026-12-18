"""Person 1 <-> Person 2 bridge: runs `stem_brain` inside the voice core.

Person 2's package (`stem_brain/`, vendored from the person_2 branch) owns the
STEM intelligence: 50-term keyterm packs + topic detection, the tutor prompt
and teaching personalities, the visual sidecar (formula / code / plot cards,
misconception alerts, follow-up chips), mode commands and lecture notes.

Person 1 keeps ownership of everything timing-critical, so there is exactly
ONE turn_id, ONE event channel and ONE keyterm path:
  * turn_id   = VoiceSession.turn_id (also used by telemetry and flush_audio),
                so the frontend's "drop payload.turn_id < latest" rule works.
  * events    = VoiceSession.emit -> OutputController (every event gets ts_ms).
  * keyterms  = SarvamLiveKeytermSTTService.update_keyterms_live (config.update
                on the open socket, no reconnect; stem_brain's adapter would
                set stt._keyterms and reconnect).
  * isolation = VoiceSession.launch_sidecar: detached task, timeout, cancelled
                on barge-in. A sidecar can never delay or block the voice.

Why not drop `stem_brain.pipecat_adapter.StemSidecarProcessor` into the
pipeline as INTEGRATION_README section 1 suggests: it keeps its own turn
counter (it would drift from telemetry/flush_audio turn_ids) and its own
keyterm reconnect path. The bridge drives the same controller instead.
"""

from __future__ import annotations

import re

import os
from typing import Any, Awaitable, Callable

import config
from core import events
from stem_brain.controller import _NOTES_TRIGGERS, StemBrainController
from stem_brain.keyterms import DOMAIN_PACKS, GENERAL_TOPIC, KeytermManager
from stem_brain.pipecat_adapter import get_initial_keyterms
from stem_brain.prompts import (
    _SOCRATIC_HINT,
    PERSONALITY_PROMPTS,
    STEM_TUTOR_SYSTEM_PROMPT,
    detect_mode_command,
    sanitize_for_tts,
)
from stem_brain.visual_sidecar import VisualSidecar

UpdateKeytermsFn = Callable[[list[str], str], Awaitable[list[str]]]
EmitEventFn = Callable[[dict], Awaitable[None]]

# Backwards-compatible names used by bot.py / tests.
STEM_KEYTERM_PACKS: dict[str, list[str]] = DOMAIN_PACKS
INITIAL_KEYTERMS: list[str] = get_initial_keyterms()  # 50-term hybrid pack

# The visual sidecar's Tier-2 card LLM uses the same non-reasoning model as
# the voice LLM (fast JSON; sarvam-105b would spend its tokens reasoning).
os.environ.setdefault("SARVAM_MODEL", config.LLM_MODEL)

_P2_LANGUAGE_RULE = "2. Match the student's language and code-mix (Hinglish, Marathi-English, or English)."

_P1_HEADER = (
    "You are Edi, a warm, sharp STEM tutor talking out loud with an Indian engineering student. "
    "Everything you write is converted directly to speech.\n"
    "LANGUAGE (highest priority): Every student message ends with a tag like [Reply language: Hindi]. "
    "Always answer in exactly that language, even if earlier replies used a different one. "
    "Write Indian-language words in their native script, never in Roman letters, and keep English "
    "technical terms (for example Dijkstra, Kirchhoff, eigenvalue, integration) in English. "
    "A [Tutor mode: ...] tag may follow it; apply it. Never mention or read out either tag.\n"
    "LATENCY: Make the FIRST sentence very short (under 10 words) so speech can start immediately.\n\n"
)


def get_system_prompt() -> str:
    """Person 2's tutor prompt, with Person 1's language and latency rules on top."""
    body = STEM_TUTOR_SYSTEM_PROMPT.strip().replace(
        _P2_LANGUAGE_RULE,
        "2. Answer in the language named by the [Reply language] tag (see LANGUAGE above).",
    )
    return _P1_HEADER + body


def detect_topic(transcript: str) -> str | None:
    topic = KeytermManager().detect_topic(transcript)
    return None if topic == GENERAL_TOPIC else topic


def wants_lecture_notes(text: str) -> bool:
    low = (text or "").lower()
    return any(t in low for t in _NOTES_TRIGGERS)


# The LLM sometimes reads back the per-turn control tags it was told to obey
# ("[Tutor mode: Active topic: algorithms.]"); never let them reach the voice.
_ECHOED_TAG_RE = re.compile(r"\[?\s*(?:Tutor mode|Reply language)\s*:[^\]\n]*\]?", re.IGNORECASE)


async def tts_sanitize_transform(text: str, _text_type: Any = None) -> str:
    """Pipecat TTS text_transform: Person 2's Markdown/LaTeX/code scrubber."""
    trailing = text[-1:].isspace()
    text = _ECHOED_TAG_RE.sub("", text)
    if not text.strip():
        return ""
    cleaned = sanitize_for_tts(text)
    # Keep a trailing space so streamed sentence chunks never glue together.
    return cleaned + " " if cleaned and trailing else cleaned


class StemBrainBridge:
    """One per voice session: wraps Person 2's StemBrainController."""

    def __init__(self, session, controller: StemBrainController | None = None):
        self.session = session
        self.controller = controller or StemBrainController(
            visual_sidecar=VisualSidecar(llm_timeout_s=config.SIDECAR_CARD_LLM_TIMEOUT_S)
        )

    # ------------------------------------------------------------ sync, voice path
    def apply_mode_command(self, turn_id: int, text: str) -> dict | None:
        """Called on the final transcript BEFORE the LLM runs, so the new teaching
        style applies to this very answer. Returns a mode_update event or None."""
        cmd = detect_mode_command(text)
        if not cmd:
            return None
        c = self.controller
        personality = str(cmd.get("personality", c.personality))
        socratic = bool(cmd.get("socratic", c.socratic))
        if personality not in PERSONALITY_PROMPTS:
            personality = c.personality
        if (personality, socratic) == (c.personality, c.socratic):
            return None
        c.personality, c.socratic = personality, socratic
        return events.mode_update_event(turn_id, personality, socratic)

    def turn_hints(self, user_text: str = "") -> str:
        """Per-turn [Tutor mode: ...] tag (personality, Socratic, topic, notes)."""
        c = self.controller
        parts: list[str] = []
        if c.personality != "intuition":
            parts.append(PERSONALITY_PROMPTS[c.personality])
        if c.socratic:
            parts.append(_SOCRATIC_HINT)
        topic = c.keyterm_manager.active_topic
        if topic and topic != GENERAL_TOPIC:
            parts.append(f"Active topic: {topic.replace('_', ' ')}.")
        if wants_lecture_notes(user_text):
            parts.append("Lecture notes were just sent to the student's screen; confirm that in one short sentence.")
        return f"[Tutor mode: {' '.join(parts)}]" if parts else ""

    # ------------------------------------------------------------ async sidecar
    async def on_final_transcript(
        self,
        turn_id: int,
        transcript: str,
        language: str,
        update_keyterms_fn: UpdateKeytermsFn,
        emit_event_fn: EmitEventFn,
    ) -> None:
        """Runs inside VoiceSession.launch_sidecar (detached, timed, cancellable)."""
        c = self.controller
        c.current_turn_id = turn_id  # single turn_id source: the voice session
        c.visual_sidecar.offline_mode = self.session.mode == "offline" or not config.SIDECAR_LLM_CARDS

        async def emit(payload: dict[str, Any]) -> None:
            kind = payload.get("type")
            if kind == "keyterms_update":
                await update_keyterms_fn(list(payload["keyterms"]), str(payload.get("topic", "custom")))
            elif kind == "ui_morph":
                await emit_event_fn(events.ui_morph_event(turn_id, payload["card"]))
            elif kind == "mode_update":
                await emit_event_fn(events.mode_update_event(turn_id, payload["personality"], payload["socratic"]))
            elif kind == "lecture_notes":
                await emit_event_fn(events.lecture_notes_event(turn_id, payload["markdown"]))

        task = await c.on_final_transcript(transcript, emit)
        await task  # cancelling launch_sidecar's task cancels the card task too

    def export_lecture_notes(self) -> str:
        return self.controller.export_lecture_notes()
