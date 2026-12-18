"""Person 4 drop-in package: Offline Fallback, Noise Resilience & Evaluation."""

from __future__ import annotations

import importlib
from typing import Any

_EXPORTS: dict[str, tuple[str, str]] = {
    "MixResult": ("fallback_eval.audio_mixer", "MixResult"),
    "batch_mix_benchmark": ("fallback_eval.audio_mixer", "batch_mix_benchmark"),
    "batch_mix_snr_levels": ("fallback_eval.audio_mixer", "batch_mix_snr_levels"),
    "compute_active_speech_rms": ("fallback_eval.audio_mixer", "compute_active_speech_rms"),
    "generate_synthetic_snr_levels": ("fallback_eval.audio_mixer", "generate_synthetic_snr_levels"),
    "generate_synthetic_test_audio": ("fallback_eval.audio_mixer", "generate_synthetic_test_audio"),
    "mix_wav_at_snr": ("fallback_eval.audio_mixer", "mix_wav_at_snr"),
    "parse_snr_levels": ("fallback_eval.audio_mixer", "parse_snr_levels"),
    "validate_gate_snr_db": ("fallback_eval.audio_mixer", "validate_gate_snr_db"),
    "BenchmarkUtterance": ("fallback_eval.benchmark", "BenchmarkUtterance"),
    "get_all_keyterms": ("fallback_eval.benchmark", "get_all_keyterms"),
    "get_keyterm_packs": ("fallback_eval.benchmark", "get_keyterm_packs"),
    "get_utterances": ("fallback_eval.benchmark", "get_utterances"),
    "load_benchmark": ("fallback_eval.benchmark", "load_benchmark"),
    "validate_benchmark": ("fallback_eval.benchmark", "validate_benchmark"),
    "evaluate_stem_recall": ("fallback_eval.evaluator", "evaluate_stem_recall"),
    "run_evaluation": ("fallback_eval.evaluator", "run_evaluation"),
    "verify_offline_readiness": ("fallback_eval.evaluator", "verify_offline_readiness"),
    "OfflineModeSwitch": ("fallback_eval.offline_fallback", "OfflineModeSwitch"),
    "OfflineTurnResult": ("fallback_eval.offline_fallback", "OfflineTurnResult"),
    "OfflineTutorPipeline": ("fallback_eval.offline_fallback", "OfflineTutorPipeline"),
    "create_offline_stack": ("fallback_eval.offline_fallback", "create_offline_stack"),
    "estimate_ambient_noise_dbfs": ("fallback_eval.offline_fallback", "estimate_ambient_noise_dbfs"),
    "recommend_vad_params": ("fallback_eval.offline_fallback", "recommend_vad_params"),
    "rescue_stem_terms": ("fallback_eval.offline_fallback", "rescue_stem_terms"),
    "run_with_cloud_fallback": ("fallback_eval.offline_fallback", "run_with_cloud_fallback"),
    "render_eval_report": ("fallback_eval.report_generator", "render_eval_report"),
    "write_eval_report": ("fallback_eval.report_generator", "write_eval_report"),
    "TelemetryLogger": ("fallback_eval.telemetry_logger", "TelemetryLogger"),
    "TelemetryRecord": ("fallback_eval.telemetry_logger", "TelemetryRecord"),
    "compute_telemetry_summary": ("fallback_eval.telemetry_logger", "compute_telemetry_summary"),
    "log_turn": ("fallback_eval.telemetry_logger", "log_turn"),
    "log_turn_async": ("fallback_eval.telemetry_logger", "log_turn_async"),
    "read_turns": ("fallback_eval.telemetry_logger", "read_turns"),
    "to_hud_snapshot": ("fallback_eval.telemetry_logger", "to_hud_snapshot"),
}

__all__ = sorted(_EXPORTS.keys())


def __getattr__(name: str) -> Any:
    if name not in _EXPORTS:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    module_name, attr_name = _EXPORTS[name]
    module = importlib.import_module(module_name)
    value = getattr(module, attr_name)
    globals()[name] = value
    return value
