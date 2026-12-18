# `fallback_eval/` — Person 4 Drop-In Package (HackKumbh 2026 ED-02)

Self-contained Python 3.11+ package (zero mandatory third-party dependencies) providing:
- Shared 25-term / 20-utterance Hinglish & Marathi-English STEM benchmark (`data/stem_benchmark.json`)
- 10 dB SNR classroom noise mixer + synthetic WAV generator (`audio_mixer.py`)
- Thread-safe / async-safe JSONL telemetry logger (`telemetry_logger.py`)
- 1-switch CPU-friendly offline fallback with `< 300 ms` barge-in (`offline_fallback.py`)
- Automated evaluator + 1-page `EVAL_REPORT.md` generator (`evaluator.py`, `report_generator.py`)

---

## `< 15-Minute` Team Integration Snippets

### Person 2 (`stem_brain/`) — Pull Exact 25 Keyterms
```python
from fallback_eval import get_keyterm_packs, get_all_keyterms

packs = get_keyterm_packs()          # {"algorithms": [...], "circuits": [...], "linear_algebra": [...]}
algo_terms = get_keyterm_packs("algorithms")
all_25_terms = get_all_keyterms()    # Merge into your 50-term Sarvam keyterm pack
```

### Person 1 (Pipecat Voice Core) — Telemetry + 1-Switch Offline Fallback
```python
from fallback_eval import (
    OfflineModeSwitch,
    OfflineTutorPipeline,
    create_offline_stack,
    log_turn,
    log_turn_async,
    run_with_cloud_fallback,
)

# 1) Log every turn in one line (sync or async):
await log_turn_async(
    mode="cloud",
    keyterms_enabled=True,
    topic="algorithms",
    ttfa_ms=640.5,
    barge_in_ms=185.0,
    detected_language="hi-IN",
    transcript="Dijkstra algorithm mein priority queue kyun use hota hai",
    false_trigger=False,
)

# 2) Real Pipecat local offline stack (lazy-imported; requires requirements-offline.txt):
# IMPORTANT: Keep local SileroVADAnalyzer active when switching to offline mode,
# because WhisperSTTService is a segmented STT service that relies on VAD boundaries.
offline_services = create_offline_stack(keyterms=all_25_terms)
# offline_services["stt"], offline_services["llm"], offline_services["tts"]

# 3) Loud Auditorium Quick-Fix (1-line VAD tuning from ambient noise dBFS):
from fallback_eval import OfflineTutorPipeline, recommend_vad_params
vad_tuning = recommend_vad_params(ambient_noise_dbfs=-18.0)  # -> {"profile": "auditorium_0db", "confidence": 0.85, "min_volume": 0.80, "min_words": 3, ...}
offline_loud = OfflineTutorPipeline(noise_profile="auditorium_0db")
```

### Person 3 (React Frontend & Telemetry HUD) — Read Live Metrics
```python
from fallback_eval import to_hud_snapshot

snapshot = to_hud_snapshot()
# Returns {"status_badge": "cloud"|"offline", "latest_turn": {...}, "summary": {"ttfa_p50_ms": ..., "ttfa_p95_ms": ..., ...}}
```

---

## CLI Quick Commands

```bash
# 1. Generate synthetic 16 kHz clean + classroom noise WAVs & mix at 10 dB (or multi-tier 10/5/0 dB)
python3 -m fallback_eval.audio_mixer --generate-synthetic-test-audio
python3 -m fallback_eval.audio_mixer --generate-synthetic-test-audio --snr-levels 10,5,0

# 2. Mix real 16 kHz mono WAV recordings in fallback_eval/data/clean/
python3 -m fallback_eval.audio_mixer --batch --noise fallback_eval/data/noise/classroom_noise_16k.wav --snr-db 10.0

# 3. Run dry-run evaluation & generate [DRY-RUN] EVAL_REPORT.md (with optional harsh-noise stress curve)
python3 -m fallback_eval.evaluator --simulate --stress-snrs 5,0

# 4. Run real evaluation on 20 noisy WAVs with Faster-Whisper + real telemetry JSONL
python3 -m fallback_eval.evaluator \
  --telemetry-log fallback_eval/logs/telemetry.jsonl \
  --stt-backend whisper-local

# 5. Smoke test local Ollama, Piper voice cache, and Faster-Whisper CPU latency
python3 -m fallback_eval.smoke_test_offline

# 6. Run unit & integration tests (zero-dependency stdlib)
pytest -v fallback_eval/tests
```
