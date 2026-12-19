"""1-page judge-ready Markdown report generator for HackKumbh ED-02."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def _badge(passed: bool) -> str:
    return "PASS" if passed else "FAIL"


def _fmt_ms(val: float | None) -> str:
    return f"{val:.1f} ms" if val is not None else "N/A"


def render_eval_report(evaluation: dict[str, Any]) -> str:
    """Render a crisp 1-page judge-ready EVAL_REPORT.md string."""
    tel = evaluation["telemetry"]
    by_mode = tel["by_mode"]
    cloud = by_mode["cloud"]
    offline_tel = by_mode["offline"]
    recall = evaluation["recall"]
    audio = evaluation["audio"]
    offline_check = evaluation["offline"]
    gates = evaluation["gates"]
    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%SZ")

    overall_status = "ALL GATES PASSED" if evaluation["all_gates_passed"] else "ACTION NEEDED"
    is_simulated = bool(evaluation.get("is_simulated", False))
    lines: list[str] = []
    if is_simulated:
        lines.extend(
            [
                "> **[DRY-RUN / SIMULATED DATA — DO NOT SUBMIT]**",
                "",
            ]
        )
    lines.extend(
        [
            "# HackKumbh 2026 (Track ED-02) — Voice STEM Evaluation Report",
            "",
            f"> **Status:** `{overall_status}` | **Generated:** `{generated_at}` | "
            f"**Recall Mode:** `{recall['source_mode']}` | **Telemetry:** `{evaluation['telemetry_source']}`",
            "",
            "## 1. ED-02 Pass/Fail Gates",
        "| Gate | Target | Measured | Status |",
        "| :--- | :--- | :--- | :---: |",
        f"| **TTFA Median (`p50`)** | `< 900 ms` | `{_fmt_ms(tel['ttfa_p50_ms'])}` | **{_badge(gates['ttfa_p50_lt_900ms'])}** |",
        f"| **TTFA Tail (`p95`)** | `< 1500 ms` | `{_fmt_ms(tel['ttfa_p95_ms'])}` | **{_badge(gates['ttfa_p95_lt_1500ms'])}** |",
        f"| **Barge-In Cutoff** | `< 300 ms` (0 bleed) | `{_fmt_ms(tel['barge_in_max_ms'])}` max (`{_fmt_ms(tel['barge_in_p95_ms'])}` p95) | **{_badge(gates['barge_in_lt_300ms'])}** |",
        f"| **STEM Term Recall (@ 10 dB SNR)** | Keyterms > Baseline | `{recall['baseline_recall_pct']}% -> {recall['keyterm_recall_pct']}%` (+{recall['recall_gain_pct']} pp) | **{_badge(gates['stem_recall_improved'])}** |",
        f"| **1-Switch Offline Fallback** | Zero-cloud, `< 900 ms` TTFA, `< 300 ms` cutoff | TTFA `{_fmt_ms(offline_check['sample_ttfa_ms'])}`, cutoff `{_fmt_ms(offline_check['barge_in_cutoff_ms'])}` | **{_badge(gates['offline_fallback_ready'])}** |",
        "",
        "## 2. Latency, Barge-In & False-Trigger Telemetry",
        "| Mode | Turns | TTFA `p50` | TTFA `p95` | Barge-In `p95` / `max` | False Triggers |",
        "| :--- | :---: | :---: | :---: | :---: | :---: |",
        f"| **Overall** | {tel['turn_count']} | {_fmt_ms(tel['ttfa_p50_ms'])} | {_fmt_ms(tel['ttfa_p95_ms'])} | {_fmt_ms(tel['barge_in_p95_ms'])} / {_fmt_ms(tel['barge_in_max_ms'])} | {tel['false_trigger_count']} |",
        f"| **Cloud** | {cloud['turn_count']} | {_fmt_ms(cloud['ttfa_p50_ms'])} | {_fmt_ms(cloud['ttfa_p95_ms'])} | {_fmt_ms(cloud['barge_in_p95_ms'])} / {_fmt_ms(cloud['barge_in_max_ms'])} | {cloud['false_trigger_count']} |",
        f"| **Offline (CPU)** | {offline_tel['turn_count']} | {_fmt_ms(offline_tel['ttfa_p50_ms'])} | {_fmt_ms(offline_tel['ttfa_p95_ms'])} | {_fmt_ms(offline_tel['barge_in_p95_ms'])} / {_fmt_ms(offline_tel['barge_in_max_ms'])} | {offline_tel['false_trigger_count']} |",
        "",
        f"## 3. Code-Mixed STEM Recall @ {audio['snr_target_db']:.0f} dB SNR ({recall['utterance_count']} Utterances, {recall['total_unique_terms']} Terms)",
        f"- **Audio Mix Verified:** `{audio['noisy_files_present']}` WAV files in `fallback_eval/data/noisy_10db/` (mean measured SNR: `{audio['mean_measured_snr_db']} dB`).",
        f"- **Overall Occurrence Recall:** Baseline `{recall['baseline_matched']}/{recall['total_term_occurrences']}` (`{recall['baseline_recall_pct']}%`) vs. Keyterms `{recall['keyterm_matched']}/{recall['total_term_occurrences']}` (`{recall['keyterm_recall_pct']}%`).",
        "",
        "| Breakdown | Utterances | Baseline Recall | With Keyterms | Gain |",
        "| :--- | :---: | :---: | :---: | :---: |",
        ]
    )

    for topic_key, label in (
        ("algorithms", "Topic: Algorithms"),
        ("circuits", "Topic: Circuits"),
        ("linear_algebra", "Topic: Linear Algebra"),
    ):
        row = recall["by_topic"][topic_key]
        gain = round(row["keyterm_recall_pct"] - row["baseline_recall_pct"], 1)
        lines.append(
            f"| {label} | {row['utterances']} | {row['baseline_matched']}/{row['expected']} ({row['baseline_recall_pct']}%) | "
            f"{row['keyterm_matched']}/{row['expected']} ({row['keyterm_recall_pct']}%) | +{gain} pp |"
        )

    for lang_key, label in (
        ("hinglish", "Lang: Hinglish"),
        ("marathi-english", "Lang: Marathi-English"),
    ):
        row = recall["by_language"][lang_key]
        gain = round(row["keyterm_recall_pct"] - row["baseline_recall_pct"], 1)
        lines.append(
            f"| {label} | {row['utterances']} | {row['baseline_matched']}/{row['expected']} ({row['baseline_recall_pct']}%) | "
            f"{row['keyterm_matched']}/{row['expected']} ({row['keyterm_recall_pct']}%) | +{gain} pp |"
        )

    stress_curve = evaluation.get("stress_curve") or []
    if stress_curve:
        tier_labels = " / ".join(f"{int(round(t['snr_db']))} dB" for t in stress_curve[1:])
        lines.extend(
            [
                "",
                f"## 4. Harsh-Noise Stress Curve (10 dB Gate vs. {tier_labels or 'Harsher Tiers'})",
                "| Noise Tier | Role | Baseline Recall | With Keyterms | False Triggers | Adaptive VAD Profile |",
                "| :--- | :--- | :---: | :---: | :---: | :--- |",
            ]
        )
        for row in stress_curve:
            lines.append(
                f"| `{row['snr_db']:.0f} dB SNR` | {row['role']} | {row['baseline_recall_pct']}% | "
                f"{row['keyterm_recall_pct']}% | {row['false_trigger_count']} ({row['false_trigger_rate_pct']}%) | "
                f"`{row['vad_profile']}` ({row['ambient_dbfs']} dBFS) |"
            )

    sec_num = 5 if stress_curve else 4
    lines.extend(
        [
            "",
            f"## {sec_num}. Rescued STEM Word Examples & Offline Readiness",
            "| ID | Topic / Mix | Target Term | Baseline (No Keyterms) | Rescued (With Keyterms) |",
            "| :--- | :--- | :--- | :--- | :--- |",
        ]
    )

    examples = recall["rescued_examples"][:6]
    if examples:
        for ex in examples:
            lines.append(
                f"| `{ex['utterance_id']}` | {ex['topic']} ({ex['language_mix']}) | **{ex['term']}** | "
                f"`{ex['baseline_snippet']}` | `{ex['term']}` recovered |"
            )
    else:
        lines.append("| — | — | — | No rescued examples recorded | — |")

    lines.extend(
        [
            "",
            f"- **Offline Fallback Status:** `{_badge(offline_check['ready'])}` | Backend: `{offline_check['backend']}` | "
            f"Audio generated: `{offline_check['audio_bytes_generated']} bytes` | Stale chunks after barge-in: `{offline_check['stale_chunks_after_barge_in']}` | "
            f"Telemetry schema mode: `{offline_check['schema_mode']}`.",
        ]
    )
    return "\n".join(lines) + "\n"


def write_eval_report(evaluation: dict[str, Any], output_path: str | Path) -> Path:
    """Render and write `EVAL_REPORT.md` to disk."""
    path = Path(output_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(render_eval_report(evaluation), encoding="utf-8")
    return path
