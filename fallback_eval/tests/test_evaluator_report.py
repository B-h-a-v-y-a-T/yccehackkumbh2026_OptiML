"""Tests for fallback_eval.evaluator and fallback_eval.report_generator."""

from __future__ import annotations

from pathlib import Path

import pytest

from fallback_eval.benchmark import BenchmarkUtterance
from fallback_eval.evaluator import evaluate_stem_recall, run_evaluation
from fallback_eval.report_generator import render_eval_report
from fallback_eval.telemetry_logger import TelemetryLogger


def test_evaluate_stem_recall_simulated_gain() -> None:
    recall = evaluate_stem_recall(simulate=True)
    assert recall["utterance_count"] == 20
    assert recall["total_unique_terms"] == 25
    assert recall["keyterm_recall_pct"] > recall["baseline_recall_pct"]
    assert len(recall["rescued_examples"]) > 0
    assert set(recall["by_topic"].keys()) == {"algorithms", "circuits", "linear_algebra"}
    assert set(recall["by_language"].keys()) == {"hinglish", "marathi-english"}


def test_run_evaluation_and_report_generation_dry_run_banner(tmp_path: Path) -> None:
    telemetry_log = tmp_path / "telemetry.jsonl"
    report_path = tmp_path / "EVAL_REPORT.md"

    payload = run_evaluation(
        telemetry_log=telemetry_log,
        report_path=report_path,
        simulate=True,
        ensure_synthetic_audio=False,
    )
    assert payload["all_gates_passed"] is True
    assert payload["is_simulated"] is True
    assert report_path.exists()

    report_md = render_eval_report(payload)
    assert "[DRY-RUN / SIMULATED DATA — DO NOT SUBMIT]" in report_md
    assert "HackKumbh 2026 (Track ED-02)" in report_md
    assert "ALL GATES PASSED" in report_md
    assert "Rescued STEM Word Examples" in report_md
    assert "Offline Fallback Status" in report_md


def test_real_telemetry_log_and_runner_omits_dry_run_banner(tmp_path: Path) -> None:
    telemetry_log = tmp_path / "real_telemetry.jsonl"
    report_path = tmp_path / "REAL_EVAL_REPORT.md"

    # Missing real log without --simulate should raise FileNotFoundError.
    with pytest.raises(FileNotFoundError, match="Telemetry log not found"):
        run_evaluation(
            telemetry_log=telemetry_log,
            report_path=report_path,
            simulate=False,
        )

    logger = TelemetryLogger(telemetry_log)
    logger.log_turn(
        mode="cloud",
        keyterms_enabled=True,
        topic="algorithms",
        ttfa_ms=580.0,
        barge_in_ms=165.0,
        detected_language="hi-IN",
        transcript="Dijkstra algorithm mein priority queue",
        false_trigger=False,
    )

    def fake_live_asr(utt: BenchmarkUtterance, keyterms_enabled: bool) -> str:
        if keyterms_enabled:
            return utt.text
        return "garbled baseline transcript"

    payload = run_evaluation(
        telemetry_log=telemetry_log,
        report_path=report_path,
        asr_runner=fake_live_asr,
        simulate=False,
    )
    assert payload["is_simulated"] is False
    assert payload["telemetry_source"] == "live_jsonl"
    assert payload["recall"]["source_mode"] == "live_asr_runner"
    assert payload["all_gates_passed"] is True

    report_md = report_path.read_text(encoding="utf-8")
    assert "[DRY-RUN / SIMULATED DATA — DO NOT SUBMIT]" not in report_md


def test_stress_curve_table_and_gate_snr_guard(tmp_path: Path) -> None:
    telemetry_log = tmp_path / "stress_telemetry.jsonl"
    report_path = tmp_path / "STRESS_REPORT.md"

    with pytest.raises(ValueError, match="10.0 dB"):
        run_evaluation(
            telemetry_log=telemetry_log,
            report_path=report_path,
            gate_snr_db=15.0,
            simulate=True,
        )

    payload = run_evaluation(
        telemetry_log=telemetry_log,
        report_path=report_path,
        stress_snrs=[5.0, 0.0],
        simulate=True,
        ensure_synthetic_audio=False,
    )
    assert len(payload["stress_curve"]) == 3
    assert [row["snr_db"] for row in payload["stress_curve"]] == [10.0, 5.0, 0.0]

    report_md = report_path.read_text(encoding="utf-8")
    assert "Harsh-Noise Stress Curve (10 dB Gate vs. 5 dB / 0 dB)" in report_md
    assert "10 dB SNR" in report_md
    assert "5 dB SNR" in report_md
    assert "0 dB SNR" in report_md
