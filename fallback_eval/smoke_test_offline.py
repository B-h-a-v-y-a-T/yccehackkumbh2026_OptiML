"""Smoke test for local offline runtime (Ollama, Piper voice cache, Faster-Whisper)."""

from __future__ import annotations

import argparse
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Sequence

from fallback_eval.benchmark import PACKAGE_DIR

DEFAULT_PIPER_CACHE = PACKAGE_DIR / ".cache" / "piper"
DEFAULT_SMOKE_WAV = PACKAGE_DIR / "data" / "noisy_10db" / "u01_10db.wav"


def check_ollama_reachability(
    base_url: str | None = None,
    timeout_s: float = 2.0,
) -> dict[str, Any]:
    """Check if local Ollama OpenAI-compatible endpoint responds."""
    url = (base_url or os.getenv("OLLAMA_BASE_URL", "http://localhost:11434/v1")).rstrip("/")
    models_url = f"{url}/models"
    try:
        req = urllib.request.Request(models_url, method="GET")
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
            models = [m.get("id") for m in payload.get("data", []) if isinstance(m, dict)]
            return {"ok": True, "url": models_url, "models": models}
    except (urllib.error.URLError, TimeoutError, ValueError) as exc:
        return {"ok": False, "url": models_url, "error": str(exc)}


def check_piper_voice_cache(
    cache_dir: str | Path = DEFAULT_PIPER_CACHE,
    voice: str | None = None,
) -> dict[str, Any]:
    """Check whether Piper voice .onnx files exist in the local cache directory."""
    voice_name = voice or os.getenv("OFFLINE_PIPER_VOICE", "en_US-lessac-medium")
    root = Path(cache_dir)
    if not root.exists():
        return {"ok": False, "cache_dir": str(root), "voice": voice_name, "files": []}
    onnx_files = sorted(str(p.name) for p in root.glob("*.onnx"))
    matching = [f for f in onnx_files if voice_name in f]
    return {
        "ok": bool(matching or onnx_files),
        "cache_dir": str(root),
        "voice": voice_name,
        "files": matching or onnx_files,
    }


def check_faster_whisper_latency(
    wav_path: str | Path = DEFAULT_SMOKE_WAV,
    model_name: str | None = None,
) -> dict[str, Any]:
    """Transcribe one WAV file on CPU with faster-whisper and measure latency."""
    target_wav = Path(wav_path)
    if not target_wav.exists():
        return {"ok": False, "wav_path": str(target_wav), "error": "WAV file not found"}
    try:
        from faster_whisper import WhisperModel  # type: ignore[import-not-found]
    except ImportError as exc:
        return {"ok": False, "wav_path": str(target_wav), "error": f"faster-whisper not installed: {exc}"}

    resolved_model = model_name or os.getenv("OFFLINE_WHISPER_MODEL", "base")
    t0 = time.perf_counter()
    model = WhisperModel(resolved_model, device="cpu", compute_type="int8")
    load_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    t1 = time.perf_counter()
    segments, info = model.transcribe(str(target_wav))
    transcript = " ".join(seg.text.strip() for seg in segments).strip()
    transcribe_ms = round((time.perf_counter() - t1) * 1000.0, 2)

    return {
        "ok": True,
        "model": resolved_model,
        "wav_path": str(target_wav),
        "load_ms": load_ms,
        "transcribe_ms": transcribe_ms,
        "language": getattr(info, "language", "unknown"),
        "transcript": transcript,
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Smoke test local Ollama, Piper cache, and Faster-Whisper CPU latency."
    )
    parser.add_argument("--wav", type=Path, default=DEFAULT_SMOKE_WAV, help="WAV file to transcribe.")
    parser.add_argument("--ollama-url", type=str, default=None, help="Ollama OpenAI base URL.")
    parser.add_argument("--whisper-model", type=str, default=None, help="Faster-Whisper model size.")
    parser.add_argument("--piper-cache", type=Path, default=DEFAULT_PIPER_CACHE, help="Piper cache dir.")
    args = parser.parse_args(argv)

    ollama = check_ollama_reachability(args.ollama_url)
    piper = check_piper_voice_cache(args.piper_cache)
    whisper = check_faster_whisper_latency(args.wav, args.whisper_model)

    print("Ollama :", json.dumps(ollama))
    print("Piper  :", json.dumps(piper))
    print("Whisper:", json.dumps(whisper))
    return 0 if (ollama["ok"] and piper["ok"] and whisper["ok"]) else 1


if __name__ == "__main__":
    raise SystemExit(main())
