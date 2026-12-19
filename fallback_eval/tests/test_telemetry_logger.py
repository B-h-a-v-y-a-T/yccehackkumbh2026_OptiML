"""Tests for fallback_eval.telemetry_logger."""

from __future__ import annotations

import asyncio
import threading
from pathlib import Path

import pytest

from fallback_eval.telemetry_logger import (
    TelemetryLogger,
    compute_telemetry_summary,
    log_turn,
    log_turn_async,
    read_turns,
    to_hud_snapshot,
)

REQUIRED_KEYS = {
    "timestamp",
    "turn_id",
    "mode",
    "keyterms_enabled",
    "topic",
    "ttfa_ms",
    "barge_in_ms",
    "detected_language",
    "transcript",
    "false_trigger",
}


def test_schema_and_concurrent_thread_safety(tmp_path: Path) -> None:
    log_file = tmp_path / "telemetry.jsonl"
    logger = TelemetryLogger(log_file)

    def worker(idx: int) -> None:
        logger.log_turn(
            mode="cloud" if idx % 2 == 0 else "offline",
            keyterms_enabled=True,
            topic="algorithms",
            ttfa_ms=500.0 + idx * 10.0,
            barge_in_ms=150.0 if idx % 3 == 0 else None,
            detected_language="hi-IN",
            transcript=f"Turn {idx} Dijkstra test",
            false_trigger=(idx == 9),
        )

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(12)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    records = read_turns(log_file)
    assert len(records) == 12
    turn_ids = {r["turn_id"] for r in records}
    assert len(turn_ids) == 12
    for rec in records:
        assert set(rec.keys()) == REQUIRED_KEYS

    summary = compute_telemetry_summary(log_file)
    assert summary["turn_count"] == 12
    assert summary["false_trigger_count"] == 1
    assert summary["ttfa_p50_pass"] is True
    assert summary["ttfa_p95_pass"] is True
    assert summary["barge_in_pass"] is True

    hud = to_hud_snapshot(log_file)
    assert hud["status_badge"] in {"cloud", "offline"}
    assert hud["latest_turn"] is not None


def test_async_logging_and_validation(tmp_path: Path) -> None:
    log_file = tmp_path / "async_telemetry.jsonl"
    rec = log_turn(
        log_path=log_file,
        mode="cloud",
        keyterms_enabled=True,
        topic="circuits",
        ttfa_ms=640.5,
        barge_in_ms=185.0,
        detected_language="hi-IN",
        transcript="Kirchhoff law example",
        false_trigger=False,
    )
    assert set(rec.keys()) == REQUIRED_KEYS

    async_rec = asyncio.run(
        log_turn_async(
            log_path=log_file,
            mode="offline",
            keyterms_enabled=True,
            topic="linear_algebra",
            ttfa_ms=42.0,
            barge_in_ms=12.0,
            detected_language="mr-IN",
            transcript="Eigenvalue kay aahe",
            false_trigger=False,
        )
    )
    assert async_rec["mode"] == "offline"
    assert len(read_turns(log_file)) == 2

    with pytest.raises(ValueError, match="mode"):
        log_turn(log_path=log_file, mode="invalid_mode", ttfa_ms=100.0)

    with pytest.raises(ValueError, match="ttfa_ms"):
        log_turn(log_path=log_file, mode="cloud", ttfa_ms=-1.0)
