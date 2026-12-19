"""Download + cache everything that runs locally. Run once before the demo.

    python setup_models.py            # KWS model, keywords.txt, earcons, speaker model
    python setup_models.py --skip-speaker  # without the Voice Lock speaker model
    python setup_models.py --offline  # + faster-whisper weights for MODE=offline

KWS model: sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01 (~3.3 MB of ONNX).
Speaker model (Voice Lock): 3dspeaker ERes2Net VoxCeleb 16 kHz (~25 MB of ONNX).
"""

from __future__ import annotations

import argparse
import shutil
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

# Windows consoles default to cp1252, which cannot print BPE tokens ("\u2581EDI").
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[attr-defined]
    except (AttributeError, ValueError):
        pass

import config  # noqa: E402
from core.earcons import sleep_chime, wake_chime, write_wav  # noqa: E402

KWS_NAME = "sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01"
KWS_URL = f"https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/{KWS_NAME}.tar.bz2"

# (phrase, boosting score, trigger threshold).
# The KWS model is English (GigaSpeech). Measured on a natural Indian-English
# "Edi" (Sarvam TTS), it decodes the word as "ADDY"/"ADI"/"EIGHTY", never
# "EDI", so a keywords file with only EDI/EDDIE NEVER fires. We list the
# spellings the model actually produces. "EIGHTY" is left out on purpose
# (numbers are common in STEM chatter). Measured: 3/3 natural "Edi" hits
# (also at 30% volume), 0 false triggers on Hindi speech.
_S, _T = config.KWS_KEYWORDS_SCORE, config.KWS_KEYWORDS_THRESHOLD
WAKE_PHRASES: list[tuple[str, float, float]] = [
    (p, _S, _T) for p in ("EDI", "EDDIE", "EDDY", "ADI", "ADDY", "AIDY", "ADDIE")
] + [(p, _S, _T) for p in ("HEY EDI", "HEY ADDY", "HEY EDDIE", "HI EDI", "HI ADDY", "HI EDDIE")]


def download_kws(dest: Path, force: bool = False) -> None:
    if (dest / "tokens.txt").exists() and any(dest.glob("encoder*.onnx")) and not force:
        print(f"[kws] already cached in {dest}")
        return
    dest.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        archive = Path(tmp) / f"{KWS_NAME}.tar.bz2"
        print(f"[kws] downloading {KWS_URL}")
        urllib.request.urlretrieve(KWS_URL, archive)
        with tarfile.open(archive, "r:bz2") as tf:
            tf.extractall(tmp, filter="data")
        src = Path(tmp) / KWS_NAME
        for f in src.iterdir():
            if f.is_file() and (f.suffix in {".onnx", ".txt", ".model"}):
                shutil.copy2(f, dest / f.name)
    print(f"[kws] cached in {dest}")

# Upstream release tag really is spelled "recongition".
SPEAKER_URL = (
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/"
    f"{config.SPEAKER_MODEL_NAME}"
)


def download_speaker_model(dest: Path, force: bool = False) -> None:
    target = dest / config.SPEAKER_MODEL_NAME
    if target.exists() and target.stat().st_size > 1_000_000 and not force:
        print(f"[speaker] already cached: {target}")
        return
    dest.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(".onnx.part")
    print(f"[speaker] downloading {SPEAKER_URL}")
    urllib.request.urlretrieve(SPEAKER_URL, tmp)
    tmp.replace(target)
    print(f"[speaker] cached: {target} ({target.stat().st_size / 1e6:.1f} MB)")


def write_keywords(dest: Path) -> None:
    try:
        from sherpa_onnx import text2token
    except ImportError:
        sys.exit("[kws] sherpa-onnx (and sentencepiece) required: pip install sherpa-onnx sentencepiece")
    bpe = dest / "bpe.model"
    if not bpe.exists():
        sys.exit(f"[kws] {bpe} missing; re-run with --force")
    phrases = [p for p, _, _ in WAKE_PHRASES]
    tokenized = text2token(phrases, tokens=str(dest / "tokens.txt"), tokens_type="bpe", bpe_model=str(bpe))
    lines = []
    for (phrase, score, thr), toks in zip(WAKE_PHRASES, tokenized):
        lines.append(f"{' '.join(map(str, toks))} :{score} #{thr} @{phrase.replace(' ', '_')}")
    (dest / "keywords_raw.txt").write_text("\n".join(phrases) + "\n", encoding="utf-8")
    config.KWS_KEYWORDS_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"[kws] wrote {config.KWS_KEYWORDS_FILE}:")
    for line in lines:
        print("      " + line)


def write_earcons() -> None:
    write_wav(config.EARCON_DIR / "wake.wav", wake_chime())
    write_wav(config.EARCON_DIR / "sleep.wav", sleep_chime())
    print(f"[earcons] wrote {config.EARCON_DIR}/wake.wav, sleep.wav")


def cache_offline() -> None:
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        sys.exit("[offline] pip install -r requirements-offline.txt first")
    print(f"[offline] caching faster-whisper '{config.OFFLINE_WHISPER_MODEL}' (int8)")
    WhisperModel(config.OFFLINE_WHISPER_MODEL, device="cpu", compute_type="int8")
    if not shutil.which("espeak-ng"):
        print("[offline] note: espeak-ng not on PATH (last-resort voice). e.g. `sudo dnf install espeak-ng`")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="re-download the KWS and speaker models")
    ap.add_argument("--offline", action="store_true", help="also cache offline parachute models")
    ap.add_argument("--keywords-only", action="store_true", help="only regenerate keywords.txt")
    ap.add_argument("--skip-speaker", action="store_true", help="skip the Voice Lock speaker model")
    args = ap.parse_args()
    if not args.keywords_only:
        download_kws(config.KWS_MODEL_DIR, force=args.force)
        write_earcons()
        if not args.skip_speaker:
            download_speaker_model(config.SPEAKER_MODEL_DIR, force=args.force)
    write_keywords(config.KWS_MODEL_DIR)
    if args.offline:
        cache_offline()
    print("done.")


if __name__ == "__main__":
    main()
