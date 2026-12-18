"""10 dB SNR classroom noise mixer and synthetic WAV generator (pure Python stdlib).

Produces 16 kHz mono PCM16 WAV files scaled precisely to target SNR using
active-speech RMS and uniform peak normalization to prevent clipping.
"""

from __future__ import annotations

import argparse
import array
import math
import random
import sys
import wave
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Sequence

from fallback_eval.benchmark import PACKAGE_DIR, get_utterances

SAMPLE_RATE_HZ = 16000
FRAME_MS = 20
FRAME_SAMPLES = (SAMPLE_RATE_HZ * FRAME_MS) // 1000  # 320 samples
PCM16_MAX = 32767.0
PEAK_CEILING = 32760.0

DEFAULT_CLEAN_DIR = PACKAGE_DIR / "data" / "clean"
DEFAULT_NOISE_WAV = PACKAGE_DIR / "data" / "noise" / "classroom_noise_16k.wav"
DEFAULT_NOISY_DIR = PACKAGE_DIR / "data" / "noisy_10db"

MAX_ALLOWED_GATE_SNR_DB = 10.0
SNR_PRESETS: dict[str, float] = {
    "classroom": 10.0,
    "hall": 5.0,
    "auditorium": 0.0,
}


def validate_gate_snr_db(snr_db: float) -> float:
    """Enforce that the mandatory ED-02 gate SNR is never weakened above 10.0 dB."""
    val = float(snr_db)
    if val > MAX_ALLOWED_GATE_SNR_DB:
        raise ValueError(
            f"Mandatory ED-02 gate SNR cannot exceed {MAX_ALLOWED_GATE_SNR_DB:.1f} dB "
            f"(got {val:.1f} dB; lower dB is harsher)."
        )
    return val


def noisy_dir_for_snr(snr_db: float) -> Path:
    """Return the tier output directory `fallback_eval/data/noisy_<int>db/`."""
    return PACKAGE_DIR / "data" / f"noisy_{int(round(snr_db))}db"


def parse_snr_levels(spec: str | Sequence[str | float]) -> list[float]:
    """Parse comma-separated SNR numbers or preset names (classroom, hall, auditorium)."""
    raw_items = (
        [part.strip() for part in spec.split(",") if part.strip()]
        if isinstance(spec, str)
        else list(spec)
    )
    if not raw_items:
        return [10.0]
    levels: list[float] = []
    seen: set[float] = set()
    for item in raw_items:
        if isinstance(item, (int, float)):
            val = float(item)
        else:
            key = str(item).strip().lower()
            val = SNR_PRESETS[key] if key in SNR_PRESETS else float(key)
        if val not in seen:
            seen.add(val)
            levels.append(val)
    return levels


@dataclass(frozen=True, slots=True)
class MixResult:
    """Metadata and measured SNR metrics for a single mixed audio file."""

    clean_path: str
    noise_path: str
    output_path: str
    sample_rate_hz: int
    duration_s: float
    target_snr_db: float
    measured_snr_db: float
    active_speech_rms: float
    scaled_noise_rms: float
    active_frame_ratio: float
    peak_normalization_gain: float
    clipping_prevented: bool

    def to_dict(self) -> dict[str, object]:
        return asdict(self)


def read_wav_pcm16_mono(path: str | Path) -> tuple[list[float], int]:
    """Read a 16-bit PCM WAV file and return mono float samples + sample rate."""
    wav_path = Path(path)
    with wave.open(str(wav_path), "rb") as wf:
        channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        sample_rate = wf.getframerate()
        nframes = wf.getnframes()
        raw = wf.readframes(nframes)

    if sampwidth != 2:
        raise ValueError(
            f"{wav_path}: expected 16-bit PCM (sampwidth=2), got sampwidth={sampwidth}"
        )
    if sample_rate != SAMPLE_RATE_HZ:
        raise ValueError(
            f"{wav_path}: expected {SAMPLE_RATE_HZ} Hz WAV, got {sample_rate} Hz"
        )

    samples_i16 = array.array("h")
    samples_i16.frombytes(raw)
    if sys.byteorder != "little":
        samples_i16.byteswap()

    if channels == 1:
        return [float(s) for s in samples_i16], sample_rate

    if channels == 2:
        mono: list[float] = []
        for idx in range(0, len(samples_i16), 2):
            mono.append(0.5 * (samples_i16[idx] + samples_i16[idx + 1]))
        return mono, sample_rate

    raise ValueError(f"{wav_path}: expected mono or stereo WAV, got {channels} channels")


def write_wav_pcm16_mono(
    path: str | Path,
    samples: Sequence[float],
    sample_rate: int = SAMPLE_RATE_HZ,
) -> Path:
    """Write float PCM samples (clamped to int16) to a mono 16 kHz WAV file."""
    out_path = Path(path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    clamped = array.array(
        "h",
        (max(-32768, min(32767, int(round(s)))) for s in samples),
    )
    if sys.byteorder != "little":
        clamped.byteswap()

    with wave.open(str(out_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(clamped.tobytes())
    return out_path


def _rms(samples: Sequence[float]) -> float:
    if not samples:
        return 0.0
    return math.sqrt(sum(s * s for s in samples) / len(samples))


def compute_active_speech_rms(
    samples: Sequence[float],
    frame_size: int = FRAME_SAMPLES,
    relative_threshold: float = 0.1,
) -> tuple[float, float]:
    """Compute RMS over active speech frames (ignoring leading/trailing silence).

    Returns `(active_rms, active_frame_ratio)`.
    """
    if not samples:
        raise ValueError("Cannot compute active speech RMS on empty audio")

    frames = [
        samples[i : i + frame_size]
        for i in range(0, len(samples), frame_size)
        if len(samples[i : i + frame_size]) > 0
    ]
    frame_rms_values = [_rms(frame) for frame in frames]
    peak_frame_rms = max(frame_rms_values)
    if peak_frame_rms <= 0.0:
        raise ValueError("Clean speech audio has zero energy")

    gate = peak_frame_rms * relative_threshold
    active_samples: list[float] = []
    active_frames = 0
    for frame, frm_rms in zip(frames, frame_rms_values):
        if frm_rms >= gate:
            active_frames += 1
            active_samples.extend(frame)

    if not active_samples:
        return _rms(samples), 1.0

    return _rms(active_samples), active_frames / len(frames)


def match_noise_length(noise: Sequence[float], target_len: int) -> list[float]:
    """Loop or trim noise samples to exactly `target_len`."""
    if not noise:
        raise ValueError("Noise audio is empty")
    if target_len <= 0:
        return []
    if len(noise) >= target_len:
        return list(noise[:target_len])
    repeats = (target_len // len(noise)) + 1
    extended = (list(noise) * repeats)[:target_len]
    return extended


def mix_samples_at_snr(
    clean_samples: Sequence[float],
    noise_samples: Sequence[float],
    snr_db: float = 10.0,
) -> tuple[list[float], dict[str, float | bool]]:
    """Mix clean speech and noise at exact `snr_db` using active speech RMS."""
    if not clean_samples:
        raise ValueError("Clean speech audio is empty")

    active_rms, active_ratio = compute_active_speech_rms(clean_samples)
    matched_noise = match_noise_length(noise_samples, len(clean_samples))
    raw_noise_rms = _rms(matched_noise)
    if raw_noise_rms <= 0.0:
        raise ValueError("Noise audio has zero energy")

    target_noise_rms = active_rms / (10.0 ** (snr_db / 20.0))
    noise_scale = target_noise_rms / raw_noise_rms

    scaled_noise = [n * noise_scale for n in matched_noise]
    mixed = [c + n for c, n in zip(clean_samples, scaled_noise)]

    peak = max((abs(s) for s in mixed), default=0.0)
    norm_gain = 1.0
    clipping_prevented = False
    if peak > PCM16_MAX:
        norm_gain = PEAK_CEILING / peak
        mixed = [s * norm_gain for s in mixed]
        clipping_prevented = True

    final_speech_rms = active_rms * norm_gain
    final_noise_rms = _rms(scaled_noise) * norm_gain
    measured_snr_db = 20.0 * math.log10(final_speech_rms / final_noise_rms)

    return mixed, {
        "measured_snr_db": round(measured_snr_db, 4),
        "active_speech_rms": round(final_speech_rms, 3),
        "scaled_noise_rms": round(final_noise_rms, 3),
        "active_frame_ratio": round(active_ratio, 4),
        "peak_normalization_gain": round(norm_gain, 6),
        "clipping_prevented": clipping_prevented,
    }


def mix_wav_at_snr(
    clean_wav: str | Path,
    noise_wav: str | Path,
    output_wav: str | Path,
    snr_db: float = 10.0,
) -> MixResult:
    """Load clean + noise WAVs, mix at exact `snr_db`, normalize, and write WAV."""
    clean_samples, sr = read_wav_pcm16_mono(clean_wav)
    noise_samples, _ = read_wav_pcm16_mono(noise_wav)
    mixed, stats = mix_samples_at_snr(clean_samples, noise_samples, snr_db=snr_db)
    out_path = write_wav_pcm16_mono(output_wav, mixed, sample_rate=sr)

    return MixResult(
        clean_path=str(clean_wav),
        noise_path=str(noise_wav),
        output_path=str(out_path),
        sample_rate_hz=sr,
        duration_s=round(len(mixed) / sr, 3),
        target_snr_db=snr_db,
        measured_snr_db=float(stats["measured_snr_db"]),
        active_speech_rms=float(stats["active_speech_rms"]),
        scaled_noise_rms=float(stats["scaled_noise_rms"]),
        active_frame_ratio=float(stats["active_frame_ratio"]),
        peak_normalization_gain=float(stats["peak_normalization_gain"]),
        clipping_prevented=bool(stats["clipping_prevented"]),
    )


def _generate_synthetic_speech_samples(
    duration_s: float,
    seed: int,
    sample_rate: int = SAMPLE_RATE_HZ,
) -> list[float]:
    """Generate synthetic speech-like voiced syllables with realistic pauses."""
    rng = random.Random(seed)
    n_samples = int(duration_s * sample_rate)
    samples = [0.0] * n_samples

    # 250 ms leading and trailing silence to test active-speech RMS gating.
    lead = int(0.25 * sample_rate)
    tail = int(0.25 * sample_rate)
    f0 = rng.uniform(125.0, 210.0)
    syllable_hz = rng.uniform(3.2, 4.6)

    for i in range(lead, max(lead, n_samples - tail)):
        t = i / sample_rate
        # Syllabic envelope with occasional mid-sentence micro-pauses.
        syll_env = max(0.0, math.sin(2.0 * math.pi * syllable_hz * t)) ** 0.75
        pause_mod = 0.0 if (1.35 <= t <= 1.52) else 1.0
        pitch = f0 * (1.0 + 0.08 * math.sin(2.0 * math.pi * 1.4 * t))
        voiced = (
            0.55 * math.sin(2.0 * math.pi * pitch * t)
            + 0.30 * math.sin(2.0 * math.pi * (2.2 * pitch) * t)
            + 0.15 * math.sin(2.0 * math.pi * (4.1 * pitch) * t)
        )
        samples[i] = 9500.0 * syll_env * pause_mod * voiced
    return samples


def _generate_synthetic_classroom_noise(
    duration_s: float = 6.0,
    seed: int = 2026,
    sample_rate: int = SAMPLE_RATE_HZ,
) -> list[float]:
    """Generate pink/babble-style classroom murmur noise WAV samples."""
    rng = random.Random(seed)
    n_samples = int(duration_s * sample_rate)
    samples: list[float] = []
    lp1 = 0.0
    lp2 = 0.0
    for i in range(n_samples):
        t = i / sample_rate
        white = rng.uniform(-1.0, 1.0)
        lp1 = 0.85 * lp1 + 0.15 * white
        lp2 = 0.94 * lp2 + 0.06 * lp1
        # Slow crowd babble modulation + subtle HVAC hum.
        babble_mod = 0.75 + 0.25 * math.sin(2.0 * math.pi * 0.9 * t + 0.4)
        hvac_hum = 0.08 * math.sin(2.0 * math.pi * 100.0 * t)
        samples.append(6000.0 * (lp2 * babble_mod + hvac_hum))
    return samples


def generate_synthetic_test_audio(
    *,
    clean_dir: str | Path = DEFAULT_CLEAN_DIR,
    noise_wav: str | Path = DEFAULT_NOISE_WAV,
    noisy_dir: str | Path = DEFAULT_NOISY_DIR,
    snr_db: float = 10.0,
) -> list[MixResult]:
    """Create synthetic clean speech + classroom noise WAVs and mix at 10 dB SNR."""
    clean_root = Path(clean_dir)
    noisy_root = Path(noisy_dir)
    noise_path = Path(noise_wav)

    noise_samples = _generate_synthetic_classroom_noise()
    write_wav_pcm16_mono(noise_path, noise_samples, sample_rate=SAMPLE_RATE_HZ)

    results: list[MixResult] = []
    for idx, utt in enumerate(get_utterances(), start=1):
        duration = 2.6 + (idx % 4) * 0.25
        clean_samples = _generate_synthetic_speech_samples(duration, seed=100 + idx)
        clean_file = clean_root / Path(utt.clean_wav_path).name
        noisy_file = noisy_root / Path(utt.noisy_wav_path).name
        write_wav_pcm16_mono(clean_file, clean_samples, sample_rate=SAMPLE_RATE_HZ)
        results.append(
            mix_wav_at_snr(clean_file, noise_path, noisy_file, snr_db=snr_db)
        )
    return results


def batch_mix_benchmark(
    *,
    clean_dir: str | Path = DEFAULT_CLEAN_DIR,
    noise_wav: str | Path = DEFAULT_NOISE_WAV,
    noisy_dir: str | Path | None = None,
    snr_db: float = 10.0,
) -> list[MixResult]:
    """Mix all existing clean benchmark WAVs with classroom noise at `snr_db`."""
    clean_root = Path(clean_dir)
    noisy_root = Path(noisy_dir) if noisy_dir is not None else noisy_dir_for_snr(snr_db)
    snr_tag = f"_{int(round(snr_db))}db.wav"
    results: list[MixResult] = []
    for utt in get_utterances():
        clean_file = clean_root / Path(utt.clean_wav_path).name
        if not clean_file.exists():
            raise FileNotFoundError(
                f"Missing clean WAV {clean_file}. Record clips or run with "
                "--generate-synthetic-test-audio."
            )
        stem = Path(utt.clean_wav_path).stem
        noisy_file = noisy_root / f"{stem}{snr_tag}"
        results.append(
            mix_wav_at_snr(clean_file, noise_wav, noisy_file, snr_db=snr_db)
        )
    return results


def generate_synthetic_snr_levels(
    snr_levels: Sequence[float] = (10.0, 5.0, 0.0),
    *,
    clean_dir: str | Path = DEFAULT_CLEAN_DIR,
    noise_wav: str | Path = DEFAULT_NOISE_WAV,
) -> dict[float, list[MixResult]]:
    """Generate synthetic clean + noise WAVs once, then mix across multiple SNR tiers."""
    clean_root = Path(clean_dir)
    noise_path = Path(noise_wav)
    noise_samples = _generate_synthetic_classroom_noise()
    write_wav_pcm16_mono(noise_path, noise_samples, sample_rate=SAMPLE_RATE_HZ)

    for idx, utt in enumerate(get_utterances(), start=1):
        duration = 2.6 + (idx % 4) * 0.25
        clean_samples = _generate_synthetic_speech_samples(duration, seed=100 + idx)
        clean_file = clean_root / Path(utt.clean_wav_path).name
        write_wav_pcm16_mono(clean_file, clean_samples, sample_rate=SAMPLE_RATE_HZ)

    all_results: dict[float, list[MixResult]] = {}
    for snr_db in snr_levels:
        all_results[float(snr_db)] = batch_mix_benchmark(
            clean_dir=clean_root,
            noise_wav=noise_path,
            noisy_dir=noisy_dir_for_snr(snr_db),
            snr_db=float(snr_db),
        )
    return all_results


def batch_mix_snr_levels(
    snr_levels: Sequence[float] = (10.0, 5.0, 0.0),
    *,
    clean_dir: str | Path = DEFAULT_CLEAN_DIR,
    noise_wav: str | Path = DEFAULT_NOISE_WAV,
) -> dict[float, list[MixResult]]:
    """Mix existing clean WAVs across multiple SNR tiers into `noisy_<snr>db/`."""
    return {
        float(snr_db): batch_mix_benchmark(
            clean_dir=clean_dir,
            noise_wav=noise_wav,
            noisy_dir=noisy_dir_for_snr(snr_db),
            snr_db=float(snr_db),
        )
        for snr_db in snr_levels
    }


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Mix 16 kHz mono WAV speech with classroom noise at exact SNR."
    )
    parser.add_argument("--clean", type=Path, help="Path to a single clean 16 kHz mono WAV.")
    parser.add_argument(
        "--noise",
        type=Path,
        default=DEFAULT_NOISE_WAV,
        help="Path to background classroom/crowd noise WAV.",
    )
    parser.add_argument("--out", type=Path, help="Output mixed WAV path (for --clean mode).")
    parser.add_argument(
        "--snr-db",
        type=float,
        default=10.0,
        help="Target SNR in dB using active speech RMS (default: 10.0).",
    )
    parser.add_argument(
        "--snr-levels",
        type=str,
        default=None,
        help="Comma-separated SNR tiers or presets (e.g. '10,5,0' or 'classroom,hall,auditorium').",
    )
    parser.add_argument(
        "--batch",
        action="store_true",
        help="Mix all 20 benchmark clean WAVs into fallback_eval/data/noisy_<snr>db/.",
    )
    parser.add_argument(
        "--generate-synthetic-test-audio",
        action="store_true",
        help="Generate synthetic speech + classroom noise WAVs and mix at target SNR(s).",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    if args.generate_synthetic_test_audio:
        if args.snr_levels:
            levels = parse_snr_levels(args.snr_levels)
            tiered = generate_synthetic_snr_levels(levels, noise_wav=args.noise)
            for snr_db, results in tiered.items():
                avg_snr = sum(r.measured_snr_db for r in results) / len(results)
                print(
                    f"Generated {len(results)} synthetic {snr_db:.1f} dB WAVs "
                    f"(mean measured SNR: {avg_snr:.2f} dB) in {noisy_dir_for_snr(snr_db)}"
                )
            return 0
        results = generate_synthetic_test_audio(
            noise_wav=args.noise, snr_db=args.snr_db
        )
        avg_snr = sum(r.measured_snr_db for r in results) / len(results)
        print(
            f"Generated and mixed {len(results)} synthetic 10 dB SNR WAVs "
            f"(mean measured SNR: {avg_snr:.2f} dB) in {DEFAULT_NOISY_DIR}"
        )
        return 0

    if args.batch:
        if args.snr_levels:
            levels = parse_snr_levels(args.snr_levels)
            tiered = batch_mix_snr_levels(levels, noise_wav=args.noise)
            for snr_db, results in tiered.items():
                avg_snr = sum(r.measured_snr_db for r in results) / len(results)
                print(
                    f"Mixed {len(results)} benchmark WAVs at {snr_db:.1f} dB SNR "
                    f"(mean measured SNR: {avg_snr:.2f} dB) in {noisy_dir_for_snr(snr_db)}"
                )
            return 0
        results = batch_mix_benchmark(noise_wav=args.noise, snr_db=args.snr_db)
        avg_snr = sum(r.measured_snr_db for r in results) / len(results)
        print(
            f"Mixed {len(results)} benchmark WAVs at {args.snr_db:.1f} dB SNR "
            f"(mean measured SNR: {avg_snr:.2f} dB)"
        )
        return 0

    if args.clean and args.out:
        res = mix_wav_at_snr(args.clean, args.noise, args.out, snr_db=args.snr_db)
        print(
            f"Wrote {res.output_path} | measured_snr={res.measured_snr_db:.2f} dB | "
            f"clipping_prevented={res.clipping_prevented}"
        )
        return 0

    print(
        "Specify --generate-synthetic-test-audio, --batch, or both --clean and --out.",
        file=sys.stderr,
    )
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
