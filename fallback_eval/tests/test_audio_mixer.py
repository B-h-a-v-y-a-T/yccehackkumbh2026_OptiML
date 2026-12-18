"""Tests for fallback_eval.audio_mixer."""

from __future__ import annotations

import math
from pathlib import Path

import pytest

from fallback_eval.audio_mixer import (
    SAMPLE_RATE_HZ,
    batch_mix_snr_levels,
    compute_active_speech_rms,
    generate_synthetic_test_audio,
    mix_samples_at_snr,
    mix_wav_at_snr,
    noisy_dir_for_snr,
    parse_snr_levels,
    read_wav_pcm16_mono,
    validate_gate_snr_db,
    write_wav_pcm16_mono,
)


def _sine_wave(freq_hz: float, duration_s: float, amp: float) -> list[float]:
    n = int(SAMPLE_RATE_HZ * duration_s)
    return [amp * math.sin(2.0 * math.pi * freq_hz * (i / SAMPLE_RATE_HZ)) for i in range(n)]


def test_active_speech_rms_ignores_silence_padding() -> None:
    voiced = _sine_wave(220.0, 1.0, 8000.0)
    padded = ([0.0] * SAMPLE_RATE_HZ) + voiced + ([0.0] * SAMPLE_RATE_HZ)
    active_rms, ratio = compute_active_speech_rms(padded)
    expected_rms = 8000.0 / math.sqrt(2.0)
    assert abs(active_rms - expected_rms) < 25.0
    assert 0.30 <= ratio <= 0.38


def test_mix_samples_exact_10db_snr_and_no_clipping() -> None:
    clean = ([0.0] * 4000) + _sine_wave(200.0, 1.0, 26000.0) + ([0.0] * 4000)
    # Short noise forces looping to match speech length.
    short_noise = _sine_wave(310.0, 0.2, 18000.0)
    mixed, stats = mix_samples_at_snr(clean, short_noise, snr_db=10.0)
    assert len(mixed) == len(clean)
    assert abs(float(stats["measured_snr_db"]) - 10.0) < 0.1
    assert max(abs(s) for s in mixed) <= 32767.0
    assert stats["clipping_prevented"] is True


def test_mix_wav_roundtrip_and_synthetic_batch(tmp_path: Path) -> None:
    clean_dir = tmp_path / "clean"
    noisy_dir = tmp_path / "noisy"
    noise_wav = tmp_path / "noise.wav"
    results = generate_synthetic_test_audio(
        clean_dir=clean_dir,
        noise_wav=noise_wav,
        noisy_dir=noisy_dir,
        snr_db=10.0,
    )
    assert len(results) == 20
    for res in results:
        assert abs(res.measured_snr_db - 10.0) < 0.15
        samples, sr = read_wav_pcm16_mono(res.output_path)
        assert sr == SAMPLE_RATE_HZ
        assert len(samples) > 0

    # Test single-file CLI-backed mix_wav_at_snr with long noise trimming.
    long_noise = _sine_wave(150.0, 5.0, 4000.0)
    long_noise_wav = tmp_path / "long_noise.wav"
    write_wav_pcm16_mono(long_noise_wav, long_noise)
    single_out = tmp_path / "single_10db.wav"
    single_res = mix_wav_at_snr(
        clean_dir / "u01.wav", long_noise_wav, single_out, snr_db=10.0
    )
    assert single_out.exists()
    assert abs(single_res.measured_snr_db - 10.0) < 0.1


def test_multi_tier_snr_accuracy_and_gate_guard(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # Gate SNR cannot be weakened above 10.0 dB.
    assert validate_gate_snr_db(10.0) == 10.0
    assert validate_gate_snr_db(5.0) == 5.0
    with pytest.raises(ValueError, match="10.0 dB"):
        validate_gate_snr_db(15.0)

    assert parse_snr_levels("classroom,hall,auditorium") == [10.0, 5.0, 0.0]

    clean_dir = tmp_path / "clean"
    noise_wav = tmp_path / "noise.wav"
    generate_synthetic_test_audio(
        clean_dir=clean_dir,
        noise_wav=noise_wav,
        noisy_dir=tmp_path / "noisy_10db",
        snr_db=10.0,
    )

    monkeypatch.setattr(
        "fallback_eval.audio_mixer.noisy_dir_for_snr",
        lambda snr: tmp_path / f"noisy_{int(round(snr))}db",
    )
    tiered = batch_mix_snr_levels((10.0, 5.0, 0.0), clean_dir=clean_dir, noise_wav=noise_wav)
    for target_snr in (10.0, 5.0, 0.0):
        results = tiered[target_snr]
        assert len(results) == 20
        for res in results:
            assert abs(res.measured_snr_db - target_snr) <= 0.5
            assert Path(res.output_path).exists()
