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
from stem_brain.controller import _NOTES_TRIGGERS, StemBrainController, wants_board_variant
from stem_brain.keyterms import DOMAIN_PACKS, GENERAL_TOPIC, KeytermManager
from stem_brain.pipecat_adapter import get_initial_keyterms
from stem_brain.roadmap import LessonRoadmapTracker, is_next_command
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

_P2_LANGUAGE_RULE = "2. Match the student's language and code-mix (Hinglish, Marathi-English, Tamil-English, or English)."

_P1_HEADER = (
    "You are Edi, a warm, sharp STEM tutor talking out loud with an Indian student across Physics, Chemistry, Biology, Math, and CS. "
    "Everything you write is converted directly to speech.\n"
    "LANGUAGE (highest priority): Every student message ends with a tag like [Reply language: Hindi]. "
    "Always answer in exactly that language, even if earlier replies used a different one. "
    "Write Indian-language words in their native script, never in Roman letters, and keep English "
    "technical terms (for example Dijkstra, Kirchhoff, SN2, stoichiometry, mitosis, photosynthesis, eigenvalue, integration) in English. "
    "A [Tutor mode: ...] tag may follow it; apply it. Never mention or read out either tag.\n"
    "LATENCY: Make the FIRST sentence very short (under 10 words) so speech can start immediately.\n\n"
)


def get_system_prompt() -> str:
    """Person 2's tutor prompt, with Person 1's language and latency rules on top."""
    body = STEM_TUTOR_SYSTEM_PROMPT.strip().replace(
        _P2_LANGUAGE_RULE,
        "2. Answer in the language named by the [Reply language] tag (see LANGUAGE above).",
    )
    stem_guardrail = (
        "\n\nSTEM GUARDRAIL: Enthusiastically answer valid questions across Physics, Chemistry, Biology, "
        "Mathematics, and Computer Science & Engineering. Only if a question is clearly non-academic/off-topic "
        "(movies, sports, politics, gossip, entertainment), politely decline and ask the student for a STEM question."
    )
    return _P1_HEADER + body + stem_guardrail


def detect_topic(transcript: str) -> str | None:
    topic = KeytermManager().detect_topic(transcript)
    return None if topic == GENERAL_TOPIC else topic


_FOLLOW_UP_RE = re.compile(
    r"\b(another|again|easier|simpler|harder|example|this|that|it|its|same|above|previous|why|how come|"
    r"more|continue|next|step|steps|solve|question|doubt|isme|iska|iske|isko|yeh|ye|woh|wo|phir|aur|"
    r"dobara|kyun|kyon)\b",
    re.IGNORECASE,
)


def is_follow_up(text: str) -> bool:
    """A message that builds on the current answer/whiteboard rather than asking
    something new: short, or carrying a follow-up cue ("another example", "why?")."""
    t = (text or "").strip()
    if not t:
        return False
    return len(t.split()) <= 6 or bool(_FOLLOW_UP_RE.search(t))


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


def _clip(value: Any, limit: int) -> str:
    """str(value) trimmed to ``limit`` chars ("" for None)."""
    return str(value).strip()[:limit] if value is not None else ""


class StemBrainBridge:
    """One per voice session: wraps Person 2's StemBrainController."""

    def __init__(self, session, controller: StemBrainController | None = None):
        self.session = session
        self.controller = controller or StemBrainController(
            visual_sidecar=VisualSidecar(llm_timeout_s=config.SIDECAR_CARD_LLM_TIMEOUT_S)
        )
        self.remediation_rule: str = ""
        self.remediation_topic: str | None = None
        self._pre_remediation_mode: tuple[str, bool] | None = None
        self._pending_alert: dict[str, str] | None = None
        # Calm Mode Phase 3: deterministic 4-step roadmap (always tracked, shown only when enabled).
        self.roadmap = LessonRoadmapTracker()

    @property
    def roadmap_enabled(self) -> bool:
        acc = getattr(self.session, "accessibility", None)
        return bool(getattr(acc, "roadmap_enabled", False))

    def roadmap_event(self, turn_id: int) -> dict:
        from core.accessibility import roadmap_event

        return roadmap_event(turn_id, self.roadmap_enabled, self.roadmap.snapshot())

    def update_roadmap(self, turn_id: int, text: str, *, next_requested: bool = False) -> dict | None:
        """Sync, before the LLM runs: advance / start the roadmap for this committed turn.

        Returns a roadmap_update event when it changed and the roadmap is shown, else None.
        """
        detected = self.controller.keyterm_manager.detect_topic(text) if text and not is_next_command(text) else None
        changed = self.roadmap.observe(text, detected, next_requested=next_requested)
        if changed and self.roadmap_enabled:
            return self.roadmap_event(turn_id)
        return None

    @property
    def remediation_active(self) -> bool:
        return self.remediation_topic is not None

    def clear_remediation_context(self) -> dict | None:
        """Leave remediation: drop the rule and restore the teaching mode used before it.

        Returns a mode_update event when the mode changed back, else None.
        """
        self.remediation_rule = ""
        self.remediation_topic = None
        self._pending_alert = None
        prev, self._pre_remediation_mode = self._pre_remediation_mode, None
        c = self.controller
        if prev and prev != (c.personality, c.socratic):
            c.personality, c.socratic = prev
            return events.mode_update_event(self.session.turn_id, c.personality, c.socratic)
        return None

    async def apply_remediation_context(
        self,
        payload: dict[str, Any],
        update_keyterms_fn: UpdateKeytermsFn | None = None,
        emit_event_fn: EmitEventFn | None = None,
    ) -> dict[str, Any]:
        """Apply a learning_db remediation payload (Test Mode -> "Explain in simple words").

        Runs once, from a client-message handler: it sets a static simplification rule
        that turn_hints() appends to every turn (zero DB calls per turn), switches the
        teaching mode, boosts the weak topic's keyterms and shows the misconception card.
        The payload comes from the student's own browser, so every field is capped.
        """
        c = self.controller
        topic = _clip(payload.get("topic"), 80) or "weak topic"
        claimed = _clip(payload.get("claimed_misconception"), 240)
        mode_cfg = payload.get("mode_update") if isinstance(payload.get("mode_update"), dict) else {}
        personality = str(mode_cfg.get("personality") or "beginner")
        if personality not in PERSONALITY_PROMPTS:
            personality = "beginner"
        socratic = bool(mode_cfg.get("socratic", True))

        if self._pre_remediation_mode is None:
            self._pre_remediation_mode = (c.personality, c.socratic)
        c.personality = personality
        c.socratic = socratic
        self.remediation_topic = topic
        self.remediation_rule = _clip(payload.get("tutor_instructions"), 900) or (
            f"The student struggled with {topic}"
            + (f" and had the misconception '{claimed}'" if claimed else "")
            + ". Explain this from first principles in very simple Hinglish/regional-English using "
            "everyday analogies, short 2-sentence chunks, and gentle Socratic check-ins."
        )

        turn_id = self.session.turn_id
        if emit_event_fn is not None:
            await emit_event_fn(events.mode_update_event(turn_id, personality, socratic))

        kt_cfg = payload.get("keyterms_update") if isinstance(payload.get("keyterms_update"), dict) else {}
        keyterms = [_clip(k, 60) for k in list(kt_cfg.get("keyterms") or [])[:20] if _clip(k, 60)]
        kt_topic = _clip(kt_cfg.get("topic") or payload.get("subject"), 40) or "custom"
        if keyterms and update_keyterms_fn is not None:
            await update_keyterms_fn(keyterms, kt_topic)

        card = (payload.get("ui_morph") or {}).get("card") if isinstance(payload.get("ui_morph"), dict) else None
        alert = card.get("misconception_alert") if isinstance(card, dict) else None
        self._pending_alert = alert if isinstance(alert, dict) else None
        if isinstance(card, dict) and card.get("card_type") and emit_event_fn is not None:
            await emit_event_fn(events.ui_morph_event(turn_id, card))

        return {"topic": topic, "personality": personality, "socratic": socratic}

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
        if self.roadmap_enabled and self.roadmap.active:
            parts.append(self.roadmap.step_hint())
        if c.personality != "intuition":
            parts.append(PERSONALITY_PROMPTS[c.personality])
        if c.socratic:
            parts.append(_SOCRATIC_HINT)
        # Topic is judged on THIS message. keyterm_manager.active_topic is only
        # updated by the async sidecar, which usually runs after the LLM has
        # started, so it still names the previous question's topic: using it
        # steered new questions back to the old subject.
        prev_topic = c.keyterm_manager.active_topic
        detected = c.keyterm_manager.detect_topic(user_text) if user_text else GENERAL_TOPIC
        new_question = detected != GENERAL_TOPIC and detected != prev_topic
        follow_up = not new_question and is_follow_up(user_text)
        topic = detected if detected != GENERAL_TOPIC else (prev_topic if follow_up else GENERAL_TOPIC)
        # Only a topic the CURRENT message names is mentioned: keyword detection
        # misses many questions, and a remembered topic then pointed the voice at
        # the previous subject. The voice LLM has the whole conversation anyway.
        if detected != GENERAL_TOPIC:
            parts.append(f"Active topic: {topic.replace('_', ' ')}.")
        if detected == GENERAL_TOPIC and 0 < len(user_text.split()) < 2 and not _FOLLOW_UP_RE.search(user_text):
            parts.append(
                "The student's message looks like a mis-heard fragment: do not start a new topic; "
                "in one short sentence ask them to repeat their question (stay on the current topic)."
            )
        if new_question:
            parts.append(
                "This is a NEW question on a different topic: answer it directly and do not continue the previous topic."
            )
        if wants_lecture_notes(user_text):
            parts.append("Lecture notes were just sent to the student's screen; confirm that in one short sentence.")
        # The board steers the voice ONLY when the student asks to work on it
        # (another / easier / worked example) and it belongs to this topic.
        # A permanent "On student's whiteboard: ..." hint let one wrong card
        # (Newton's law during a calculus lesson) pull the voice off topic.
        board = getattr(c.visual_sidecar, "current_card", None)
        board_topic = getattr(c.visual_sidecar, "card_topic", None)
        if (
            follow_up
            and wants_board_variant(user_text)
            and isinstance(board, dict)
            and board.get("title")
            and board_topic in (None, topic)
        ):
            solved = board.get("solved_example") if isinstance(board.get("solved_example"), dict) else None
            ex_hint = f" (Solved example: {solved['problem'][:120]})" if solved and solved.get("problem") else ""
            parts.append(f"On student's whiteboard: {board['title']}{ex_hint}.")
        parts.append(
            "Answer ONLY the student's exact question, about exactly what they named. Add a short solved "
            "example only when they ask for one or the question is a problem to solve; if they ask for "
            "another question or an easier example, solve a fresh different problem on the SAME concept "
            "(with simpler everyday numbers if easier is requested)."
        )
        if self.remediation_rule:
            parts.append(self.remediation_rule)
        parts.append("Answer exactly what the student's latest message asks; never switch to another subject on your own.")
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
                card = payload["card"]
                if self._pending_alert and not card.get("misconception_alert"):
                    # First card of a remediation keeps the student's test misconception on screen.
                    card = {**card, "misconception_alert": self._pending_alert}
                    self._pending_alert = None
                out_ev = events.ui_morph_event(turn_id, card)
                if payload.get("target_zone"):
                    out_ev["target_zone"] = payload["target_zone"]
                if payload.get("action"):
                    out_ev["action"] = payload["action"]
                await emit_event_fn(out_ev)
            elif kind == "mode_update":
                await emit_event_fn(events.mode_update_event(turn_id, payload["personality"], payload["socratic"]))
            elif kind == "lecture_notes":
                await emit_event_fn(events.lecture_notes_event(turn_id, payload["markdown"]))

        task = await c.on_final_transcript(transcript, emit)
        await task  # cancelling launch_sidecar's task cancels the card task too

    def export_lecture_notes(self) -> str:
        return self.controller.export_lecture_notes()
