"""Person 3 contract: server-to-frontend RTVI message types.

Person 1 core: telemetry, keyterms_update, ui_morph, flush_audio.
Person 2 (stem_brain/INTEGRATION_README.md) adds: mode_update, lecture_notes.

Every event carries `turn_id` and `ts_ms` (Unix epoch milliseconds).
"""

from __future__ import annotations

import time
from typing import Any

PRIVACY_STANDBY = "PRIVACY_STANDBY"
ACTIVE_SESSION = "ACTIVE_SESSION"

VAD_IDLE = "IDLE"
VAD_SPEAKING = "SPEAKING"
VAD_SILENT = "SILENT"
VAD_BARGE_IN = "BARGE_IN"

EVENT_TYPES = ("telemetry", "keyterms_update", "ui_morph", "flush_audio", "mode_update", "lecture_notes", "guardrail_update")


def now_ms() -> int:
    return int(time.time() * 1000)


def telemetry_event(
    *,
    turn_id: int,
    session_state: str,
    mode: str,
    vad_state: str,
    ttfa_ms: float | None,
    barge_in_ms: float | None,
    detected_language: str | None,
    partial_transcript: str,
    final_transcript: str,
    cloud_audio_bytes_sent: int,
    active_keyterm_count: int,
    voice_lock_enabled: bool = False,
    voiceprint_enrolled: bool = False,
    speaker_score: float | None = None,
    speaker_blocked_count: int = 0,
    terminator_mode: bool = False,
    terminator_turn_open: bool = False,
    terminator_draft: str = "",
    terminator_remaining_s: int | None = None,
    terminator_warning: bool = False,
    **extra: Any,
) -> dict[str, Any]:
    ev = {
        "type": "telemetry",
        "turn_id": turn_id,
        "ts_ms": now_ms(),
        "session_state": session_state,
        "mode": mode,
        "vad_state": vad_state,
        "ttfa_ms": ttfa_ms,
        "barge_in_ms": barge_in_ms,
        "detected_language": detected_language,
        "partial_transcript": partial_transcript,
        "final_transcript": final_transcript,
        "cloud_audio_bytes_sent": cloud_audio_bytes_sent,
        "active_keyterm_count": active_keyterm_count,
        # Voice Lock (additive; older clients ignore them)
        "voice_lock_enabled": bool(voice_lock_enabled),
        "voiceprint_enrolled": bool(voiceprint_enrolled),
        "speaker_score": speaker_score,
        "speaker_blocked_count": int(speaker_blocked_count),
        # Terminator Mode (additive; older clients ignore them)
        "terminator_mode": bool(terminator_mode),
        "terminator_turn_open": bool(terminator_turn_open),
        "terminator_draft": terminator_draft,
        "terminator_remaining_s": terminator_remaining_s,
        "terminator_warning": bool(terminator_warning),
    }
    # Optional extras (e.g. wake_event) are allowed; frontend ignores unknown keys.
    ev.update({k: v for k, v in extra.items() if v is not None})
    return ev


def keyterms_update_event(turn_id: int, topic: str, keyterms: list[str]) -> dict[str, Any]:
    return {
        "type": "keyterms_update",
        "turn_id": turn_id,
        "ts_ms": now_ms(),
        "topic": topic,
        "keyterms": list(keyterms),
    }


def ui_morph_event(turn_id: int, card: dict[str, Any]) -> dict[str, Any]:
    return {"type": "ui_morph", "turn_id": turn_id, "ts_ms": now_ms(), "card": dict(card)}


def flush_audio_event(turn_id: int) -> dict[str, Any]:
    return {"type": "flush_audio", "turn_id": turn_id, "ts_ms": now_ms()}


def mode_update_event(turn_id: int, personality: str, socratic: bool) -> dict[str, Any]:
    return {
        "type": "mode_update",
        "turn_id": turn_id,
        "ts_ms": now_ms(),
        "personality": personality,
        "socratic": bool(socratic),
    }


def lecture_notes_event(turn_id: int, markdown: str) -> dict[str, Any]:
    return {"type": "lecture_notes", "turn_id": turn_id, "ts_ms": now_ms(), "markdown": markdown}


def guardrail_update_event(
    *,
    turn_id: int,
    decision: str,
    score: float,
    source: str,
    latency_ms: float,
    query: str,
) -> dict[str, Any]:
    return {
        "type": "guardrail_update",
        "turn_id": turn_id,
        "ts_ms": now_ms(),
        "decision": decision,
        "score": round(float(score), 3),
        "source": source,
        "latency_ms": round(float(latency_ms), 2),
        "query": query,
    }
