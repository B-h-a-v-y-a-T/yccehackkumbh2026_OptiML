"""Person 4 eval harness: produces the Markdown table for EVAL_REPORT.md.

Subcommands
  summary   p50/p95 TTFA, median/max barge-in, false triggers from logs/session_metrics.jsonl
  recall    25-term STEM recall on saaras:v4, with vs. without keyterms (needs SARVAM_API_KEY)
  noise     mix WAVs with noise at a target SNR (default 10 dB) for the stress suite
  leak      standby leak check: feed audio through the privacy gate, count cloud bytes (expect 0)
  report    run summary (+ recall/leak results if present) and write EVAL_REPORT.md

Typical flow
  1. python scripts/latency_suite.py noise --in data/clean --noise data/hall.wav --out data/noisy
  2. run bot.py, play/speak the 20 noisy utterances through test_client (TTFA + barge-in logged)
  3. python scripts/latency_suite.py recall --manifest scripts/stem_recall_manifest.json --wav-dir data/recall
  4. python scripts/latency_suite.py report
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import json
import statistics
import sys
import time
import wave
from pathlib import Path
from urllib.parse import urlencode

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import config  # noqa: E402
from core.metrics_log import read_records  # noqa: E402

RESULTS_DIR = ROOT / "logs"
RECALL_RESULT = RESULTS_DIR / "recall_result.json"
LEAK_RESULT = RESULTS_DIR / "leak_result.json"


# ------------------------------------------------------------------ stats
def percentile(values: list[float], p: float) -> float | None:
    if not values:
        return None
    s = sorted(values)
    k = (len(s) - 1) * p / 100
    lo, hi = int(k), min(int(k) + 1, len(s) - 1)
    return round(s[lo] + (s[hi] - s[lo]) * (k - lo), 1)


def summarize(records: list[dict]) -> dict:
    ttfa = [r["ttfa_ms"] for r in records if isinstance(r.get("ttfa_ms"), (int, float))]
    barge = [r["barge_in_ms"] for r in records if isinstance(r.get("barge_in_ms"), (int, float))]
    return {
        "turns": len(records),
        "ttfa_n": len(ttfa),
        "ttfa_p50": percentile(ttfa, 50),
        "ttfa_p95": percentile(ttfa, 95),
        "barge_n": len(barge),
        "barge_median": round(statistics.median(barge), 1) if barge else None,
        "barge_max": round(max(barge), 1) if barge else None,
        "false_triggers": sum(1 for r in records if r.get("false_trigger_flag")),
        "languages": sorted({r.get("detected_language") or "unknown" for r in records}),
    }


def _fmt(v, unit=" ms") -> str:
    return "n/a" if v is None else f"{v}{unit}"


def _gate(ok: bool | None) -> str:
    return "n/a" if ok is None else ("PASS" if ok else "FAIL")


def markdown_table(s: dict, recall: dict | None, leak: dict | None) -> str:
    rows = [
        ("TTFA p50", _fmt(s["ttfa_p50"]), "< 900 ms", _gate(None if s["ttfa_p50"] is None else s["ttfa_p50"] < 900)),
        ("TTFA p95", _fmt(s["ttfa_p95"]), "< 1500 ms", _gate(None if s["ttfa_p95"] is None else s["ttfa_p95"] < 1500)),
        ("Barge-in median", _fmt(s["barge_median"]), "< 300 ms", _gate(None if s["barge_median"] is None else s["barge_median"] < 300)),
        ("Barge-in max", _fmt(s["barge_max"]), "< 300 ms", _gate(None if s["barge_max"] is None else s["barge_max"] < 300)),
    ]
    if recall:
        lift = round(recall["with"] - recall["without"], 1)
        rows.append(("STEM recall without keyterms", f"{recall['without']}%", "baseline", "n/a"))
        rows.append(("STEM recall with keyterms", f"{recall['with']}%", "> baseline", _gate(lift > 0)))
        rows.append(("Keyterm recall lift", f"+{lift} pts", "> 0", _gate(lift > 0)))
    else:
        rows.append(("STEM recall (with vs. without keyterms)", "not run", "> baseline", "n/a"))
    if leak:
        rows.append(("Standby cloud-byte leak", f"{leak['cloud_audio_bytes_sent']} bytes", "0", _gate(leak["cloud_audio_bytes_sent"] == 0)))
    else:
        rows.append(("Standby cloud-byte leak", "not run", "0", "n/a"))
    rows.append(("Wake false triggers", str(s["false_triggers"]), "0", _gate(s["false_triggers"] == 0 if s["turns"] else None)))
    out = ["| Metric | Value | Gate | Result |", "|---|---|---|---|"]
    out += [f"| {a} | {b} | {c} | {d} |" for a, b, c, d in rows]
    out.append("")
    out.append(f"Samples: {s['ttfa_n']} TTFA turns, {s['barge_n']} barge-ins, {s['turns']} logged turns. "
               f"Languages seen: {', '.join(s['languages']) or 'none'}.")
    return "\n".join(out)


# ------------------------------------------------------------------ audio io
def read_wav_16k(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as w:
        sr, ch, sw = w.getframerate(), w.getnchannels(), w.getsampwidth()
        raw = w.readframes(w.getnframes())
    if sw != 2:
        raise ValueError(f"{path}: need 16-bit PCM")
    x = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if ch > 1:
        x = x.reshape(-1, ch).mean(axis=1)
    if sr != 16000:
        from scipy.signal import resample_poly

        g = np.gcd(sr, 16000)
        x = resample_poly(x, 16000 // g, sr // g).astype(np.float32)
    return x


def write_wav_16k(path: Path, x: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    pcm = (np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes()
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(pcm)


def mix_snr(clean: np.ndarray, noise: np.ndarray, snr_db: float) -> np.ndarray:
    if noise.size < clean.size:
        noise = np.tile(noise, int(np.ceil(clean.size / max(1, noise.size))))
    noise = noise[: clean.size]
    p_clean = np.mean(clean**2) + 1e-12
    p_noise = np.mean(noise**2) + 1e-12
    scale = np.sqrt(p_clean / (p_noise * 10 ** (snr_db / 10)))
    return clean + noise * scale


# ------------------------------------------------------------------ recall
async def transcribe_realtime(pcm16: bytes, keyterms: list[str] | None, timeout: float = 8.0) -> str:
    import websockets

    params = {
        "language_code": "auto",
        "stream_type": config.STT_STREAM_TYPE,
        "endpointing": "vad",
        "encoding": "linear16",
        "sample_rate": 16000,
        "model": config.STT_MODEL,
        "mode": config.STT_MODE,
    }
    if keyterms:
        params["keyterms"] = json.dumps(keyterms)
    url = "wss://api.sarvam.ai/speech-to-text-realtime/ws?" + urlencode(params)
    finals: list[str] = []
    async with websockets.connect(url, additional_headers={"API-SUBSCRIPTION-KEY": config.SARVAM_API_KEY}) as ws:

        async def sender():
            chunk = 1600 * 2  # 100 ms
            for i in range(0, len(pcm16), chunk):
                await ws.send(json.dumps({"event": "audio_input", "audio": base64.b64encode(pcm16[i : i + chunk]).decode()}))
                await asyncio.sleep(0.05)  # 2x real time
            silence = bytes(chunk)
            for _ in range(15):  # 1.5 s trailing silence for server VAD
                await ws.send(json.dumps({"event": "audio_input", "audio": base64.b64encode(silence).decode()}))
                await asyncio.sleep(0.05)

        send_task = asyncio.create_task(sender())
        deadline = time.monotonic() + len(pcm16) / 32000 + timeout
        try:
            while time.monotonic() < deadline:
                try:
                    msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=1.0))
                except asyncio.TimeoutError:
                    if send_task.done() and finals:
                        break
                    continue
                if msg.get("event") == "transcript.final" and msg.get("text"):
                    finals.append(msg["text"].strip())
        finally:
            send_task.cancel()
    return " ".join(finals)


def term_hit(term: str, transcript: str) -> bool:
    norm = lambda s: "".join(ch for ch in s.casefold() if ch.isalnum())  # noqa: E731
    return norm(term) in norm(transcript)


async def run_recall(manifest: Path, wav_dir: Path) -> dict:
    items = json.loads(manifest.read_text(encoding="utf-8"))
    all_terms = []
    for it in items:
        all_terms += it["terms"]
    from core.text_utils import clean_keyterms

    keyterms = clean_keyterms(all_terms)
    res = {"without": 0.0, "with": 0.0, "details": []}
    for label, kt in (("without", None), ("with", keyterms)):
        hits = total = 0
        for it in items:
            wav = wav_dir / it["wav"]
            if not wav.exists():
                print(f"  skip missing {wav}")
                continue
            pcm = (read_wav_16k(wav) * 32767).astype(np.int16).tobytes()
            text = await transcribe_realtime(pcm, kt)
            got = [t for t in it["terms"] if term_hit(t, text)]
            hits += len(got)
            total += len(it["terms"])
            res["details"].append({"mode": label, "wav": it["wav"], "transcript": text, "hit": got, "terms": it["terms"]})
            print(f"  [{label}] {it['wav']}: {len(got)}/{len(it['terms'])}  {text}")
        res[label] = round(100 * hits / total, 1) if total else 0.0
        res[f"{label}_total_terms"] = total
    return res


# ------------------------------------------------------------------ leak
def run_leak(wavs: list[Path], seconds_of_noise: float = 30.0) -> dict:
    from core.session import VoiceSession
    from core.wake_engine import WakeEngine

    class _NeverSpotter:
        def accept(self, samples):
            return None

        def reset(self):
            pass

    spotter = _NeverSpotter()
    try:
        from core.wake_engine import SherpaKeywordSpotter

        spotter = SherpaKeywordSpotter()  # real KWS if installed
    except Exception:
        pass
    session = VoiceSession(mode="cloud")
    session.metrics.path = RESULTS_DIR / "leak_scratch.jsonl"
    engine = WakeEngine(session, spotter)
    rng = np.random.default_rng(0)
    signals = [read_wav_16k(p) for p in wavs] or [rng.normal(0, 0.05, int(16000 * seconds_of_noise)).astype(np.float32)]
    frames = forwarded = 0
    for sig in signals:
        pcm = (np.clip(sig, -1, 1) * 32767).astype(np.int16).tobytes()
        for i in range(0, len(pcm), 640):  # 20 ms frames
            res = engine.process(pcm[i : i + 640])
            frames += 1
            if session.session_state != "PRIVACY_STANDBY":
                break  # a real "Edi" in the audio woke it; stop counting standby
            forwarded += sum(len(c) for c in res.forward)
    return {"frames": frames, "forwarded_bytes": forwarded, "cloud_audio_bytes_sent": session.cloud_audio_bytes_sent}


# ------------------------------------------------------------------ cli
def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("summary")
    s.add_argument("--log", type=Path, default=config.METRICS_FILE)
    r = sub.add_parser("recall")
    r.add_argument("--manifest", type=Path, default=ROOT / "scripts" / "stem_recall_manifest.json")
    r.add_argument("--wav-dir", type=Path, required=True)
    n = sub.add_parser("noise")
    n.add_argument("--in", dest="inp", type=Path, required=True)
    n.add_argument("--noise", type=Path, required=True)
    n.add_argument("--out", type=Path, required=True)
    n.add_argument("--snr", type=float, default=10.0)
    lk = sub.add_parser("leak")
    lk.add_argument("wavs", nargs="*", type=Path)
    rp = sub.add_parser("report")
    rp.add_argument("--log", type=Path, default=config.METRICS_FILE)
    rp.add_argument("--out", type=Path, default=ROOT / "EVAL_REPORT.md")
    a = ap.parse_args()

    if a.cmd == "summary":
        print(markdown_table(summarize(read_records(a.log)), None, None))
    elif a.cmd == "recall":
        if not config.SARVAM_API_KEY:
            sys.exit("SARVAM_API_KEY missing")
        res = asyncio.run(run_recall(a.manifest, a.wav_dir))
        RECALL_RESULT.parent.mkdir(parents=True, exist_ok=True)
        RECALL_RESULT.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"recall without={res['without']}%  with={res['with']}%  -> {RECALL_RESULT}")
    elif a.cmd == "noise":
        noise = read_wav_16k(a.noise)
        for f in sorted(a.inp.glob("*.wav")):
            write_wav_16k(a.out / f.name, mix_snr(read_wav_16k(f), noise, a.snr))
            print(f"  {f.name} @ {a.snr} dB SNR")
    elif a.cmd == "leak":
        res = run_leak(a.wavs)
        LEAK_RESULT.parent.mkdir(parents=True, exist_ok=True)
        LEAK_RESULT.write_text(json.dumps(res, indent=2), encoding="utf-8")
        print(json.dumps(res))
        sys.exit(0 if res["cloud_audio_bytes_sent"] == 0 else 1)
    elif a.cmd == "report":
        recall = json.loads(RECALL_RESULT.read_text()) if RECALL_RESULT.exists() else None
        leak = json.loads(LEAK_RESULT.read_text()) if LEAK_RESULT.exists() else None
        table = markdown_table(summarize(read_records(a.log)), recall, leak)
        a.out.write_text("# Edi Voice Core: Eval Report\n\n" + table + "\n", encoding="utf-8")
        print(table)
        print(f"\nwrote {a.out}")


if __name__ == "__main__":
    main()
