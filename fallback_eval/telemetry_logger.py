"""Thread-safe and async-safe JSONL telemetry logger for HackKumbh ED-02."""

from __future__ import annotations

import asyncio
import json
import math
import threading
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

from fallback_eval.benchmark import PACKAGE_DIR

DEFAULT_TELEMETRY_PATH = PACKAGE_DIR / "logs" / "telemetry.jsonl"
VALID_MODES = frozenset({"cloud", "offline"})


def utc_timestamp_iso() -> str:
    """Return an ISO-8601 UTC timestamp with second precision (Z suffix)."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


@dataclass(frozen=True, slots=True)
class TelemetryRecord:
    """Exact JSONL schema for each voice-tutor turn."""

    timestamp: str
    turn_id: int
    mode: str
    keyterms_enabled: bool
    topic: str
    ttfa_ms: float
    barge_in_ms: float | None
    detected_language: str
    transcript: str
    false_trigger: bool = False

    def __post_init__(self) -> None:
        if self.mode not in VALID_MODES:
            raise ValueError(f"mode must be one of {sorted(VALID_MODES)}, got {self.mode!r}")
        if self.turn_id < 0:
            raise ValueError(f"turn_id must be >= 0, got {self.turn_id}")
        if self.ttfa_ms < 0:
            raise ValueError(f"ttfa_ms must be >= 0, got {self.ttfa_ms}")
        if self.barge_in_ms is not None and self.barge_in_ms < 0:
            raise ValueError(f"barge_in_ms must be >= 0 or None, got {self.barge_in_ms}")

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    def to_json_line(self) -> str:
        return json.dumps(self.to_dict(), ensure_ascii=False)


class TelemetryLogger:
    """Thread-safe JSONL writer with immediate flush for live HUD tailing."""

    def __init__(self, log_path: str | Path = DEFAULT_TELEMETRY_PATH) -> None:
        self.log_path = Path(log_path)
        self._lock = threading.Lock()
        self._turn_counter = 0

    def _next_turn_id(self) -> int:
        self._turn_counter += 1
        return self._turn_counter

    def log_turn(
        self,
        *,
        mode: str = "cloud",
        keyterms_enabled: bool = True,
        topic: str = "general",
        ttfa_ms: float,
        barge_in_ms: float | None = None,
        detected_language: str = "hi-IN",
        transcript: str = "",
        false_trigger: bool = False,
        turn_id: int | None = None,
        timestamp: str | None = None,
    ) -> dict[str, Any]:
        """Validate and append one turn record to the JSONL log file."""
        with self._lock:
            resolved_turn_id = turn_id if turn_id is not None else self._next_turn_id()
            record = TelemetryRecord(
                timestamp=timestamp or utc_timestamp_iso(),
                turn_id=resolved_turn_id,
                mode=mode,
                keyterms_enabled=bool(keyterms_enabled),
                topic=str(topic),
                ttfa_ms=round(float(ttfa_ms), 2),
                barge_in_ms=round(float(barge_in_ms), 2)
                if barge_in_ms is not None
                else None,
                detected_language=str(detected_language),
                transcript=str(transcript),
                false_trigger=bool(false_trigger),
            )
            self.log_path.parent.mkdir(parents=True, exist_ok=True)
            with self.log_path.open("a", encoding="utf-8") as fh:
                fh.write(record.to_json_line() + "\n")
                fh.flush()
            return record.to_dict()

    async def log_turn_async(self, **kwargs: Any) -> dict[str, Any]:
        """Non-blocking async wrapper for Pipecat/asyncio pipelines."""
        return await asyncio.to_thread(self.log_turn, **kwargs)


_DEFAULT_LOGGER_LOCK = threading.Lock()
_DEFAULT_LOGGER: TelemetryLogger | None = None


def get_default_logger(log_path: str | Path | None = None) -> TelemetryLogger:
    """Return or initialize the module-level default TelemetryLogger."""
    global _DEFAULT_LOGGER
    with _DEFAULT_LOGGER_LOCK:
        if log_path is not None:
            _DEFAULT_LOGGER = TelemetryLogger(log_path)
        elif _DEFAULT_LOGGER is None:
            _DEFAULT_LOGGER = TelemetryLogger(DEFAULT_TELEMETRY_PATH)
        return _DEFAULT_LOGGER


def log_turn(
    *,
    mode: str = "cloud",
    keyterms_enabled: bool = True,
    topic: str = "general",
    ttfa_ms: float,
    barge_in_ms: float | None = None,
    detected_language: str = "hi-IN",
    transcript: str = "",
    false_trigger: bool = False,
    turn_id: int | None = None,
    timestamp: str | None = None,
    log_path: str | Path | None = None,
) -> dict[str, Any]:
    """One-call drop-in telemetry logging function for Person 1's pipeline."""
    logger = TelemetryLogger(log_path) if log_path is not None else get_default_logger()
    return logger.log_turn(
        mode=mode,
        keyterms_enabled=keyterms_enabled,
        topic=topic,
        ttfa_ms=ttfa_ms,
        barge_in_ms=barge_in_ms,
        detected_language=detected_language,
        transcript=transcript,
        false_trigger=false_trigger,
        turn_id=turn_id,
        timestamp=timestamp,
    )


async def log_turn_async(**kwargs: Any) -> dict[str, Any]:
    """Async one-call drop-in telemetry logging function."""
    return await asyncio.to_thread(log_turn, **kwargs)


def read_turns(log_path: str | Path = DEFAULT_TELEMETRY_PATH) -> list[dict[str, Any]]:
    """Read all valid JSONL records from a telemetry log file."""
    path = Path(log_path)
    if not path.exists():
        return []
    records: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            stripped = line.strip()
            if not stripped:
                continue
            records.append(json.loads(stripped))
    return records


def percentile(values: Iterable[float], pct: float) -> float | None:
    """Linear-interpolated percentile (0..100) matching numpy's default method."""
    sorted_vals = sorted(float(v) for v in values)
    if not sorted_vals:
        return None
    if len(sorted_vals) == 1:
        return round(sorted_vals[0], 2)
    rank = (pct / 100.0) * (len(sorted_vals) - 1)
    lo = math.floor(rank)
    hi = math.ceil(rank)
    frac = rank - lo
    val = sorted_vals[lo] + frac * (sorted_vals[hi] - sorted_vals[lo])
    return round(val, 2)


def _subset_metrics(records: list[dict[str, Any]]) -> dict[str, Any]:
    ttfa_vals = [float(r["ttfa_ms"]) for r in records if r.get("ttfa_ms") is not None]
    barge_vals = [
        float(r["barge_in_ms"]) for r in records if r.get("barge_in_ms") is not None
    ]
    false_triggers = sum(1 for r in records if r.get("false_trigger") is True)
    ttfa_p50 = percentile(ttfa_vals, 50)
    ttfa_p95 = percentile(ttfa_vals, 95)
    barge_p95 = percentile(barge_vals, 95)
    barge_max = round(max(barge_vals), 2) if barge_vals else None

    return {
        "turn_count": len(records),
        "ttfa_p50_ms": ttfa_p50,
        "ttfa_p95_ms": ttfa_p95,
        "ttfa_min_ms": round(min(ttfa_vals), 2) if ttfa_vals else None,
        "ttfa_max_ms": round(max(ttfa_vals), 2) if ttfa_vals else None,
        "barge_in_count": len(barge_vals),
        "barge_in_p50_ms": percentile(barge_vals, 50),
        "barge_in_p95_ms": barge_p95,
        "barge_in_max_ms": barge_max,
        "false_trigger_count": false_triggers,
        "false_trigger_rate": round(false_triggers / len(records), 4)
        if records
        else 0.0,
        "ttfa_p50_pass": ttfa_p50 is not None and ttfa_p50 < 900.0,
        "ttfa_p95_pass": ttfa_p95 is not None and ttfa_p95 < 1500.0,
        "barge_in_pass": (barge_max is not None and barge_max < 300.0)
        if barge_vals
        else True,
    }


def compute_telemetry_summary(
    source: str | Path | list[dict[str, Any]] = DEFAULT_TELEMETRY_PATH,
) -> dict[str, Any]:
    """Compute overall + cloud/offline latency, barge-in, and gate pass metrics."""
    records = read_turns(source) if isinstance(source, (str, Path)) else list(source)
    cloud_records = [r for r in records if r.get("mode") == "cloud"]
    offline_records = [r for r in records if r.get("mode") == "offline"]

    overall = _subset_metrics(records)
    overall["by_mode"] = {
        "cloud": _subset_metrics(cloud_records),
        "offline": _subset_metrics(offline_records),
    }
    return overall


def to_hud_snapshot(
    source: str | Path | list[dict[str, Any]] = DEFAULT_TELEMETRY_PATH,
) -> dict[str, Any]:
    """Return a compact JSON-serializable snapshot for Person 3's Telemetry HUD."""
    records = read_turns(source) if isinstance(source, (str, Path)) else list(source)
    summary = compute_telemetry_summary(records)
    latest = records[-1] if records else None
    return {
        "status_badge": (latest or {}).get("mode", "cloud"),
        "latest_turn": latest,
        "summary": summary,
    }
