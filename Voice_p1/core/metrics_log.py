"""Person 4 contract: one JSON line per completed or interrupted turn."""

from __future__ import annotations

import json
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import config

RECORD_FIELDS = (
    "timestamp",
    "session_id",
    "turn_id",
    "mode",
    "detected_language",
    "transcript",
    "ttfa_ms",
    "barge_in_ms",
    "active_keyterms",
    "false_trigger_flag",
)


class MetricsLogger:
    def __init__(self, path: Path = config.METRICS_FILE):
        self.path = Path(path)
        self._lock = threading.Lock()

    def write_turn(
        self,
        *,
        session_id: str,
        turn_id: int,
        mode: str,
        detected_language: str | None,
        transcript: str,
        ttfa_ms: float | None,
        barge_in_ms: float | None,
        active_keyterms: list[str],
        false_trigger_flag: bool = False,
        **extra: Any,
    ) -> dict[str, Any]:
        rec: dict[str, Any] = {
            "timestamp": datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
            "session_id": session_id,
            "turn_id": turn_id,
            "mode": mode,
            "detected_language": detected_language,
            "transcript": transcript,
            "ttfa_ms": ttfa_ms,
            "barge_in_ms": barge_in_ms,
            "active_keyterms": list(active_keyterms),
            "false_trigger_flag": bool(false_trigger_flag),
        }
        rec.update(extra)
        line = json.dumps(rec, ensure_ascii=False)
        with self._lock:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with self.path.open("a", encoding="utf-8") as f:
                f.write(line + "\n")
        return rec


def read_records(path: Path = config.METRICS_FILE) -> list[dict[str, Any]]:
    path = Path(path)
    if not path.exists():
        return []
    out = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return out
