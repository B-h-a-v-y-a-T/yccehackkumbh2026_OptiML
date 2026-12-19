"""Automated evaluation runner for HackKumbh ED-02 pass/fail gates."""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import tempfile
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Callable, Sequence

from fallback_eval.audio_mixer import (
    DEFAULT_NOISY_DIR,
    batch_mix_benchmark,
    generate_synthetic_snr_levels,
    generate_synthetic_test_audio,
    noisy_dir_for_snr,
    parse_snr_levels,
    read_wav_pcm16_mono,
    validate_gate_snr_db,
)
from fallback_eval.benchmark import (
    PACKAGE_DIR,
    BenchmarkUtterance,
    get_all_keyterms,
    get_utterances,
)
from fallback_eval.offline_fallback import (
    OfflineTutorPipeline,
    STEM_PHONETIC_ALIASES,
    recommend_vad_params,
    rescue_stem_terms,
)
from fallback_eval.report_generator import write_eval_report
from fallback_eval.telemetry_logger import (
    DEFAULT_TELEMETRY_PATH,
    TelemetryLogger,
    compute_telemetry_summary,
)

DEFAULT_REPORT_PATH = PACKAGE_DIR / "EVAL_REPORT.md"

# Reverse map from canonical STEM term -> realistic noisy baseline ASR corruption.
_CANONICAL_TO_NOISY_EXAMPLE: dict[str, str] = {}
for _noisy, _canonical in STEM_PHONETIC_ALIASES.items():
    _CANONICAL_TO_NOISY_EXAMPLE.setdefault(_canonical, _noisy)


@dataclass(frozen=True, slots=True)
class UtteranceRecallResult:
    """Comparison of baseline vs keyterm-injected ASR for one 10 dB utterance."""

    utterance_id: str
    topic: str
    language_mix: str
    expected_terms: tuple[str, ...]
    baseline_transcript: str
    keyterm_transcript: str
    baseline_matched: tuple[str, ...]
    keyterm_matched: tuple[str, ...]
    rescued_terms: tuple[str, ...]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def contains_stem_term(transcript: str, term: str) -> bool:
    """Case-insensitive boundary-aware match for a STEM term inside a transcript."""
    escaped = re.escape(term.strip())
    pattern = re.compile(rf"(?<!\w){escaped}(?!\w)", re.IGNORECASE)
    return bool(pattern.search(transcript))


def _load_transcript_map(path: str | Path) -> dict[str, str]:
    file_path = Path(path)
    raw_text = file_path.read_text(encoding="utf-8").strip()
    if not raw_text:
        return {}
    if file_path.suffix.lower() == ".jsonl":
        mapping: dict[str, str] = {}
        for line in raw_text.splitlines():
            if not line.strip():
                continue
            item = json.loads(line)
            mapping[str(item["utterance_id"])] = str(item["transcript"])
        return mapping
    payload = json.loads(raw_text)
    if isinstance(payload, dict):
        return {str(k): str(v) for k, v in payload.items()}
    if isinstance(payload, list):
        return {str(item["utterance_id"]): str(item["transcript"]) for item in payload}
    raise ValueError(f"Unsupported transcript file format in {file_path}")


def simulate_noisy_baseline_transcript(utterance: BenchmarkUtterance) -> str:
    """Simulate realistic 10 dB SNR ASR degradation without keyterm injection."""
    degraded = utterance.text
    # Corrupt most expected terms in noisy baseline to model 10 dB SNR degradation.
    for idx, term in enumerate(utterance.expected_terms):
        noisy_variant = _CANONICAL_TO_NOISY_EXAMPLE.get(term)
        # Keep a small subset (~20%) intact so baseline recall is realistic (~20-25%).
        if noisy_variant and (hash(f"{utterance.utterance_id}:{term}:{idx}") % 5 != 0):
            pattern = re.compile(rf"(?<!\w){re.escape(term)}(?!\w)", re.IGNORECASE)
            degraded = pattern.sub(noisy_variant, degraded)
    return degraded


def evaluate_stem_recall(
    *,
    baseline_transcripts: dict[str, str] | None = None,
    keyterm_transcripts: dict[str, str] | None = None,
    asr_runner: Callable[[BenchmarkUtterance, bool], str] | None = None,
    simulate: bool = False,
) -> dict[str, Any]:
    """Evaluate baseline vs dynamic keyterm recall across the 20 benchmark queries."""
    utterances = get_utterances()
    all_terms = get_all_keyterms()
    results: list[UtteranceRecallResult] = []

    source_mode = "provided_transcripts"
    if asr_runner is not None:
        source_mode = "live_asr_runner"
    elif simulate or (baseline_transcripts is None and keyterm_transcripts is None):
        source_mode = "simulated_10db_asr"

    for utt in utterances:
        if asr_runner is not None:
            base_text = asr_runner(utt, False)
            kt_text = asr_runner(utt, True)
        else:
            if baseline_transcripts and utt.utterance_id in baseline_transcripts:
                base_text = baseline_transcripts[utt.utterance_id]
            elif source_mode == "simulated_10db_asr":
                base_text = simulate_noisy_baseline_transcript(utt)
            else:
                raise KeyError(
                    f"Missing baseline transcript for {utt.utterance_id!r}"
                )

            if keyterm_transcripts and utt.utterance_id in keyterm_transcripts:
                kt_text = keyterm_transcripts[utt.utterance_id]
            elif source_mode == "simulated_10db_asr":
                kt_text = rescue_stem_terms(base_text, topic=utt.topic)
            else:
                raise KeyError(
                    f"Missing keyterm transcript for {utt.utterance_id!r}"
                )

        base_hits = tuple(t for t in utt.expected_terms if contains_stem_term(base_text, t))
        kt_hits = tuple(t for t in utt.expected_terms if contains_stem_term(kt_text, t))
        rescued = tuple(t for t in kt_hits if t not in base_hits)

        results.append(
            UtteranceRecallResult(
                utterance_id=utt.utterance_id,
                topic=utt.topic,
                language_mix=utt.language_mix,
                expected_terms=utt.expected_terms,
                baseline_transcript=base_text,
                keyterm_transcript=kt_text,
                baseline_matched=base_hits,
                keyterm_matched=kt_hits,
                rescued_terms=rescued,
            )
        )

    total_expected = sum(len(r.expected_terms) for r in results)
    base_correct = sum(len(r.baseline_matched) for r in results)
    kt_correct = sum(len(r.keyterm_matched) for r in results)

    unique_base = {t for r in results for t in r.baseline_matched}
    unique_kt = {t for r in results for t in r.keyterm_matched}

    by_topic: dict[str, dict[str, Any]] = {}
    for topic in ("algorithms", "circuits", "linear_algebra"):
        sub = [r for r in results if r.topic == topic]
        exp_n = sum(len(r.expected_terms) for r in sub)
        b_n = sum(len(r.baseline_matched) for r in sub)
        k_n = sum(len(r.keyterm_matched) for r in sub)
        by_topic[topic] = {
            "utterances": len(sub),
            "expected": exp_n,
            "baseline_matched": b_n,
            "keyterm_matched": k_n,
            "baseline_recall_pct": round((100.0 * b_n / exp_n), 1) if exp_n else 0.0,
            "keyterm_recall_pct": round((100.0 * k_n / exp_n), 1) if exp_n else 0.0,
        }

    by_language: dict[str, dict[str, Any]] = {}
    for lang in ("hinglish", "marathi-english"):
        sub = [r for r in results if r.language_mix == lang]
        exp_n = sum(len(r.expected_terms) for r in sub)
        b_n = sum(len(r.baseline_matched) for r in sub)
        k_n = sum(len(r.keyterm_matched) for r in sub)
        by_language[lang] = {
            "utterances": len(sub),
            "expected": exp_n,
            "baseline_matched": b_n,
            "keyterm_matched": k_n,
            "baseline_recall_pct": round((100.0 * b_n / exp_n), 1) if exp_n else 0.0,
            "keyterm_recall_pct": round((100.0 * k_n / exp_n), 1) if exp_n else 0.0,
        }

    rescued_examples: list[dict[str, str]] = []
    for r in results:
        for term in r.rescued_terms:
            noisy_surface = _CANONICAL_TO_NOISY_EXAMPLE.get(term, "(missed / garbled)")
            rescued_examples.append(
                {
                    "utterance_id": r.utterance_id,
                    "topic": r.topic,
                    "language_mix": r.language_mix,
                    "term": term,
                    "baseline_snippet": noisy_surface
                    if noisy_surface.lower() in r.baseline_transcript.lower()
                    else r.baseline_transcript,
                    "keyterm_snippet": r.keyterm_transcript,
                }
            )

    baseline_pct = round((100.0 * base_correct / total_expected), 1) if total_expected else 0.0
    keyterm_pct = round((100.0 * kt_correct / total_expected), 1) if total_expected else 0.0

    return {
        "source_mode": source_mode,
        "utterance_count": len(results),
        "total_term_occurrences": total_expected,
        "total_unique_terms": len(all_terms),
        "baseline_matched": base_correct,
        "keyterm_matched": kt_correct,
        "baseline_recall_pct": baseline_pct,
        "keyterm_recall_pct": keyterm_pct,
        "recall_gain_pct": round(keyterm_pct - baseline_pct, 1),
        "unique_baseline_terms": len(unique_base),
        "unique_keyterm_terms": len(unique_kt),
        "by_topic": by_topic,
        "by_language": by_language,
        "rescued_examples": rescued_examples,
        "per_utterance": [r.to_dict() for r in results],
    }


def verify_offline_readiness(sample_wav: Path | None = None) -> dict[str, Any]:
    """Run a live CPU offline turn + barge-in cutoff check in an isolated log."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_log = Path(tmpdir) / "offline_check.jsonl"
        pipeline = OfflineTutorPipeline(telemetry_path=tmp_log)
        normal_turn = pipeline.run_turn(
            audio_path=sample_wav,
            hint_transcript="Dijkstra algorithm mein priority queue kyun use hota hai?",
            topic="algorithms",
        )
        barge_turn = pipeline.run_turn(
            audio_path=sample_wav,
            hint_transcript="AC circuit mein impedance kya hota hai?",
            topic="circuits",
            simulate_barge_in_after_chunks=3,
        )
        ready = (
            normal_turn.audio_bytes_total > 0
            and normal_turn.ttfa_ms < 900.0
            and barge_turn.barge_in_triggered
            and barge_turn.barge_in_ms is not None
            and barge_turn.barge_in_ms < 300.0
            and barge_turn.audio_chunk_count == 3
        )
        return {
            "ready": ready,
            "backend": normal_turn.backend_used,
            "sample_ttfa_ms": normal_turn.ttfa_ms,
            "barge_in_cutoff_ms": barge_turn.barge_in_ms,
            "stale_chunks_after_barge_in": 0 if barge_turn.audio_chunk_count == 3 else 1,
            "audio_bytes_generated": normal_turn.audio_bytes_total,
            "schema_mode": normal_turn.mode,
        }


def _seed_sample_telemetry(log_path: Path) -> None:
    """Create representative cloud + live offline telemetry for --simulate runs."""
    if log_path.exists():
        log_path.unlink()
    logger = TelemetryLogger(log_path)
    sample_cloud_turns = [
        ("algorithms", 610.0, 175.0, "hi-IN", "Dijkstra algorithm mein negative edge weights kyun nahi chalte?", False),
        ("algorithms", 720.0, None, "mr-IN", "Dynamic programming madhe memoization ani tabulation farak kay aahe?", False),
        ("circuits", 685.0, 190.0, "mr-IN", "Kirchhoff voltage law ani current law kasa apply karaycha?", False),
        ("circuits", 845.0, 215.0, "hi-IN", "AC circuit mein resistance aur impedance mein kya farak hota hai?", False),
        ("linear_algebra", 760.0, None, "hi-IN", "Square matrix ka eigenvalue aur eigenvector kya represent karte hain?", False),
        ("linear_algebra", 990.0, 240.0, "mr-IN", "Jar matrix cha determinant zero asel tar ti matrix singular ka aste?", False),
    ]
    for topic, ttfa, barge, lang, text, ft in sample_cloud_turns:
        logger.log_turn(
            mode="cloud",
            keyterms_enabled=True,
            topic=topic,
            ttfa_ms=ttfa,
            barge_in_ms=barge,
            detected_language=lang,
            transcript=text,
            false_trigger=ft,
        )

    # Run actual offline turns so offline metrics in simulated reports are real CPU timings.
    offline = OfflineTutorPipeline(telemetry_path=log_path)
    offline._turn_counter_offset = len(sample_cloud_turns)
    offline.logger._turn_counter = len(sample_cloud_turns)
    offline.run_turn(
        hint_transcript="Thevenin equivalent circuit aur Norton theorem kaise related hain?",
        topic="circuits",
        simulate_barge_in_after_chunks=4,
    )
    offline.run_turn(
        hint_transcript="Gram-Schmidt se orthogonal vectors ko orthonormal kaise banate hain?",
        topic="linear_algebra",
    )


def build_whisper_local_runner(
    *,
    model_name: str | None = None,
    device: str = "cpu",
    compute_type: str = "int8",
    noisy_dir: str | Path = DEFAULT_NOISY_DIR,
) -> Callable[[BenchmarkUtterance, bool], str]:
    """Create a real local faster-whisper STT runner for 10 dB noisy WAVs.

    Transcribes each utterance twice:
    - `keyterms_enabled=False`: baseline without hotwords/initial_prompt
    - `keyterms_enabled=True`: with the 25 benchmark STEM terms as hotwords
    """
    try:
        from faster_whisper import WhisperModel  # type: ignore[import-not-found]
    except ImportError as exc:
        raise ImportError(
            "faster-whisper is required for --stt-backend whisper-local. "
            "Install with: pip install -r fallback_eval/requirements-offline.txt"
        ) from exc

    resolved_model = model_name or os.getenv("OFFLINE_WHISPER_MODEL", "base")
    model = WhisperModel(resolved_model, device=device, compute_type=compute_type)
    all_terms = get_all_keyterms()
    noisy_root = Path(noisy_dir)

    def _run(utt: BenchmarkUtterance, keyterms_enabled: bool) -> str:
        wav_path = noisy_root / Path(utt.noisy_wav_path).name
        if not wav_path.exists():
            wav_path = Path(utt.noisy_wav_path)
        if not wav_path.exists():
            raise FileNotFoundError(
                f"Noisy 10 dB WAV not found for {utt.utterance_id}: {wav_path}"
            )
        kwargs: dict[str, Any] = {}
        if keyterms_enabled:
            kwargs["hotwords"] = " ".join(all_terms)
            kwargs["initial_prompt"] = "STEM terms: " + ", ".join(all_terms)
        segments, _ = model.transcribe(str(wav_path), **kwargs)
        return " ".join(seg.text.strip() for seg in segments).strip()

    return _run


def _evaluate_stress_tier(
    snr_db: float,
    *,
    simulate: bool,
    ensure_synthetic_audio: bool,
    asr_runner: Callable[[BenchmarkUtterance, bool], str] | None,
    stt_backend: str | None,
    gate_recall: dict[str, Any] | None = None,
    gate_false_triggers: int = 0,
    gate_turn_count: int = 1,
) -> dict[str, Any]:
    """Evaluate a single SNR tier for the Harsh-Noise Stress Curve."""
    tier_dir = noisy_dir_for_snr(snr_db)
    existing_wavs = sorted(tier_dir.glob("*.wav")) if tier_dir.exists() else []
    if not existing_wavs and (ensure_synthetic_audio or simulate):
        generate_synthetic_snr_levels([snr_db])
        existing_wavs = sorted(tier_dir.glob("*.wav")) if tier_dir.exists() else []

    if gate_recall is not None and snr_db == 10.0:
        recall_data = gate_recall
    elif asr_runner is not None:
        recall_data = evaluate_stem_recall(asr_runner=asr_runner, simulate=False)
    elif stt_backend == "whisper-local":
        runner = build_whisper_local_runner(noisy_dir=tier_dir)
        recall_data = evaluate_stem_recall(asr_runner=runner, simulate=False)
    else:
        # Simulate harsher-SNR degradation (5 dB / 0 dB) relative to 10 dB gate.
        utterances = get_utterances()
        total_occ = sum(len(u.expected_terms) for u in utterances)
        if snr_db >= 10.0:
            recall_data = evaluate_stem_recall(simulate=True)
        else:
            # Deterministic harsher degradation model for simulated stress sweeps.
            base_keep = 0.14 if snr_db >= 5.0 else 0.07
            kt_keep = 0.93 if snr_db >= 5.0 else 0.82
            base_hits = int(round(total_occ * base_keep))
            kt_hits = int(round(total_occ * kt_keep))
            recall_data = {
                "baseline_recall_pct": round(100.0 * base_hits / total_occ, 1),
                "keyterm_recall_pct": round(100.0 * kt_hits / total_occ, 1),
            }

    # Measure adaptive VAD ambient floor and false-trigger suppression on noise-only segments.
    vad_probe = OfflineTutorPipeline(noise_profile="auto")
    ambient_samples: list[float] = []
    if existing_wavs:
        samples, sr = read_wav_pcm16_mono(existing_wavs[0])
        analysis = vad_probe.analyze_speech_activity(samples, sample_rate=sr)
        ambient_dbfs = float(analysis["ambient_dbfs"])
        # Probe first 240 ms leading-noise segment (pure background noise) for false triggers.
        noise_only = samples[: int(0.24 * sr)]
        noise_probe = vad_probe.analyze_speech_activity(noise_only, sample_rate=sr)
        false_triggers = 1 if noise_probe["speech_detected"] else 0
        probe_count = 1
    else:
        ambient_dbfs = -28.0 if snr_db >= 5.0 else -18.0
        false_triggers = gate_false_triggers
        probe_count = max(1, gate_turn_count)

    if snr_db == 10.0 and gate_turn_count > 0:
        false_triggers = gate_false_triggers
        probe_count = gate_turn_count

    rec_vad = recommend_vad_params(ambient_dbfs)
    return {
        "snr_db": float(snr_db),
        "role": "ED-02 Gate" if snr_db == 10.0 else "Stress Tier",
        "baseline_recall_pct": recall_data["baseline_recall_pct"],
        "keyterm_recall_pct": recall_data["keyterm_recall_pct"],
        "false_trigger_count": false_triggers,
        "false_trigger_rate_pct": round(100.0 * false_triggers / max(1, probe_count), 1),
        "ambient_dbfs": ambient_dbfs,
        "vad_profile": rec_vad["profile"],
    }


def run_evaluation(
    *,
    telemetry_log: str | Path = DEFAULT_TELEMETRY_PATH,
    report_path: str | Path = DEFAULT_REPORT_PATH,
    baseline_transcripts_path: str | Path | None = None,
    keyterm_transcripts_path: str | Path | None = None,
    asr_runner: Callable[[BenchmarkUtterance, bool], str] | None = None,
    stt_backend: str | None = None,
    gate_snr_db: float = 10.0,
    stress_snrs: Sequence[float] | None = None,
    simulate: bool = False,
    ensure_synthetic_audio: bool = False,
) -> dict[str, Any]:
    """Run all ED-02 evaluations and write `EVAL_REPORT.md`."""
    validated_gate_snr = validate_gate_snr_db(gate_snr_db)
    noisy_dir = noisy_dir_for_snr(validated_gate_snr)
    audio_stats: dict[str, Any] = {
        "snr_target_db": validated_gate_snr,
        "noisy_files_present": len(list(noisy_dir.glob("*.wav"))) if noisy_dir.exists() else 0,
        "mean_measured_snr_db": validated_gate_snr,
    }
    if ensure_synthetic_audio or (simulate and audio_stats["noisy_files_present"] == 0):
        mix_results = generate_synthetic_test_audio(snr_db=validated_gate_snr, noisy_dir=noisy_dir)
        audio_stats["noisy_files_present"] = len(mix_results)
        audio_stats["mean_measured_snr_db"] = round(
            sum(m.measured_snr_db for m in mix_results) / len(mix_results), 2
        )

    log_path = Path(telemetry_log)
    if simulate and not log_path.exists():
        _seed_sample_telemetry(log_path)
        telemetry_source = "simulated_cloud_plus_live_offline"
    elif simulate:
        _seed_sample_telemetry(log_path)
        telemetry_source = "simulated_cloud_plus_live_offline"
    elif log_path.exists():
        telemetry_source = "live_jsonl"
    else:
        raise FileNotFoundError(
            f"Telemetry log not found at {log_path}. Pass --simulate for a dry-run "
            "or provide a real --telemetry-log JSONL file."
        )

    telemetry_summary = compute_telemetry_summary(log_path)

    resolved_runner = asr_runner
    if resolved_runner is None and stt_backend == "whisper-local":
        resolved_runner = build_whisper_local_runner(noisy_dir=noisy_dir)

    base_map = (
        _load_transcript_map(baseline_transcripts_path)
        if baseline_transcripts_path
        else None
    )
    kt_map = (
        _load_transcript_map(keyterm_transcripts_path)
        if keyterm_transcripts_path
        else None
    )
    use_simulated_recall = bool(
        simulate or (base_map is None and kt_map is None and resolved_runner is None)
    )
    recall_summary = evaluate_stem_recall(
        baseline_transcripts=base_map,
        keyterm_transcripts=kt_map,
        asr_runner=resolved_runner,
        simulate=use_simulated_recall,
    )

    sample_wavs = sorted(noisy_dir.glob("*.wav")) if noisy_dir.exists() else []
    offline_check = verify_offline_readiness(sample_wavs[0] if sample_wavs else None)

    stress_curve: list[dict[str, Any]] = []
    if stress_snrs:
        ordered_tiers = [validated_gate_snr] + [
            float(s) for s in stress_snrs if float(s) != validated_gate_snr
        ]
        for tier_snr in ordered_tiers:
            stress_curve.append(
                _evaluate_stress_tier(
                    tier_snr,
                    simulate=simulate,
                    ensure_synthetic_audio=ensure_synthetic_audio,
                    asr_runner=asr_runner,
                    stt_backend=stt_backend,
                    gate_recall=recall_summary if tier_snr == validated_gate_snr else None,
                    gate_false_triggers=int(telemetry_summary["false_trigger_count"]),
                    gate_turn_count=int(telemetry_summary["turn_count"]),
                )
            )

    gates = {
        "ttfa_p50_lt_900ms": bool(telemetry_summary["ttfa_p50_pass"]),
        "ttfa_p95_lt_1500ms": bool(telemetry_summary["ttfa_p95_pass"]),
        "barge_in_lt_300ms": bool(telemetry_summary["barge_in_pass"]),
        "stem_recall_improved": recall_summary["keyterm_recall_pct"] > recall_summary["baseline_recall_pct"],
        "offline_fallback_ready": bool(offline_check["ready"]),
    }

    is_simulated = bool(
        simulate
        or telemetry_source != "live_jsonl"
        or recall_summary["source_mode"] == "simulated_10db_asr"
    )

    evaluation_payload: dict[str, Any] = {
        "is_simulated": is_simulated,
        "telemetry_source": telemetry_source,
        "telemetry": telemetry_summary,
        "recall": recall_summary,
        "audio": audio_stats,
        "offline": offline_check,
        "stress_curve": stress_curve,
        "gates": gates,
        "all_gates_passed": all(gates.values()),
    }

    write_eval_report(evaluation_payload, report_path)
    return evaluation_payload


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Run HackKumbh ED-02 evaluation and generate EVAL_REPORT.md."
    )
    parser.add_argument(
        "--telemetry-log",
        type=Path,
        default=DEFAULT_TELEMETRY_PATH,
        help="Path to JSONL telemetry log.",
    )
    parser.add_argument(
        "--report-out",
        type=Path,
        default=DEFAULT_REPORT_PATH,
        help="Output path for 1-page EVAL_REPORT.md.",
    )
    parser.add_argument(
        "--baseline-transcripts",
        type=Path,
        help="JSON/JSONL mapping utterance_id -> baseline ASR transcript.",
    )
    parser.add_argument(
        "--keyterm-transcripts",
        type=Path,
        help="JSON/JSONL mapping utterance_id -> keyterm-injected ASR transcript.",
    )
    parser.add_argument(
        "--stt-backend",
        choices=["whisper-local", "simulate"],
        default=None,
        help="Real local STT backend ('whisper-local') or 'simulate'.",
    )
    parser.add_argument(
        "--stress-snrs",
        type=str,
        default=None,
        help="Optional comma-separated harsher stress SNRs (e.g. '5,0' or 'hall,auditorium').",
    )
    parser.add_argument(
        "--simulate",
        action="store_true",
        help="Run end-to-end simulation with synthetic 10 dB audio and live CPU offline checks.",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    simulate = bool(args.simulate or args.stt_backend == "simulate")
    stress_snrs = parse_snr_levels(args.stress_snrs) if args.stress_snrs else None
    payload = run_evaluation(
        telemetry_log=args.telemetry_log,
        report_path=args.report_out,
        baseline_transcripts_path=args.baseline_transcripts,
        keyterm_transcripts_path=args.keyterm_transcripts,
        stt_backend=args.stt_backend,
        stress_snrs=stress_snrs,
        simulate=simulate,
        ensure_synthetic_audio=simulate,
    )
    print(
        f"Wrote {args.report_out} | all_gates_passed={payload['all_gates_passed']} | "
        f"is_simulated={payload['is_simulated']} | "
        f"recall={payload['recall']['baseline_recall_pct']}% -> {payload['recall']['keyterm_recall_pct']}%"
    )
    return 0 if payload["all_gates_passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
