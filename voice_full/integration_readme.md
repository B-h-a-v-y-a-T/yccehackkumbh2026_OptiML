# Edi Voice Core + STEM Brain — Integration Guide (`voice_full`)

Complete backend voice pipeline combining **Person 1 (Voice Core)** and **Person 2 (`stem_brain/`)**, ready for **Person 3 (React/WebRTC Frontend)** and **Person 4 (Eval & Latency)**.

---

## 1. Quick Start

Requires **Python 3.11–3.13** (`onnxruntime` and `sherpa-onnx` wheels).

```bash
uv venv --python 3.12 && source .venv/bin/activate
uv pip install -r requirements.txt
cp .env.example .env          # set SARVAM_API_KEY=... and MODE=cloud
python setup_models.py        # downloads local sherpa-onnx KWS (~3.3 MB) + earcons
python bot.py -t webrtc       # starts FastAPI + SmallWebRTC on http://localhost:7860
```

- **Built-in test harness:** `http://localhost:7860/edi` (`test_client.html`)
- **Offline fallback (no API key):**
  ```bash
  uv pip install -r requirements-offline.txt
  python setup_models.py --offline
  # set MODE=offline in .env, then:
  python bot.py -t webrtc
  ```
- **Tests:** `pytest -v` (`176 passed, 2 skipped` live-API checks when `SARVAM_API_KEY` is unset)

---

## 2. Pipeline Architecture

```
transport.input
  → PrivacyWakeWordGate   (local sherpa-onnx "Edi" KWS; 0 bytes sent in standby)
  → SarvamLiveKeytermSTTService  (saaras:v4, codemix, auto-LID, live config.update keyterms)
  → TranscriptGuard       (noise filter, sleep intent, language route, mode commands, sidecar)
  → user_agg              (Silero VAD + External/VAD turn strategies)
  → ContextShaper         (injects [Reply language] + [Tutor mode] tags)
  → SarvamLLMService      (sarvam-105b-conversations)
  → SarvamWarmTTSService  (bulbul:v4-flash, 16 kHz, text sanitized via stem_sidecar)
  → OutputController      (stale-audio turn_id fence + barge-in flush)
  → transport.output → assistant_agg
```

### Key Modules
| Path | Responsibility |
|---|---|
| `bot.py` | Entry point, FastAPI/WebRTC runner, cloud/offline service wiring |
| `config.py` | All `.env`-backed tunables (VAD, KWS, Sarvam models, timeouts) |
| `wake_word_gate.py` / `core/wake_engine.py` | Local wake-word gate (`EDI` / `EDDIE` / `HEY EDI`), 1.5s ring buffer, sleep/idle watcher |
| `sarvam_stt_live.py` | Realtime STT with live `config.update` keyterm swaps (no reconnect) |
| `sarvam_tts_warm.py` | Streaming Sarvam TTS with warm socket handling & stall timeout |
| `turn_controller.py` | `TranscriptGuard`, `ContextShaper`, `OutputController`, `LatencyObserver` |
| `language_router.py` / `core/lang_detect.py` | Per-turn language detection & safe v4 TTS language routing |
| `hooks/stem_sidecar.py` | Bridge between Person 1 `VoiceSession` and Person 2 `stem_brain` |
| `stem_brain/` | Person 2 STEM tutor prompts, 50-term keyterm packs, visual sidecar, lecture notes |
| `fallback_offline.py` / `core/offline_tutor.py` | On-device `faster-whisper` + rule tutor + Piper/`espeak-ng` |

---

## 3. Frontend Integration (Person 3 — WebRTC & RTVI)

### A. WebRTC Connection
1. Capture mono 16 kHz microphone audio (`echoCancellation: true, noiseSuppression: true, autoGainControl: true`).
2. Create an `RTCPeerConnection` with an ordered data channel (`"chat"`), attach the audio track, and add a `recvonly` video transceiver (or audio-only offer).
3. Exchange SDP via:
   - **`POST /api/offer`** with `{ "sdp": ..., "type": "offer" }` → returns `{ "sdp": ..., "type": "answer" }`.
4. Send `rtvi-ai` `client-ready` once the data channel opens.

### B. Client → Server Actions (`client-message`)
Send over the RTVI data channel as:
```json
{ "label": "rtvi-ai", "type": "client-message", "id": "<uuid>", "data": { "t": "<action>", "d": { "action": "<action>" } } }
```

| Action | Extra `d` fields | Effect |
|---|---|---|
| `force_wake` | — | Wakes session immediately (`PRIVACY_STANDBY` → `ACTIVE_SESSION`) |
| `force_sleep` | — | Forces standby immediately (`cloud_audio_bytes_sent` stops) |
| `export_notes` | — | Triggers immediate `lecture_notes` event |
| `set_mode` | `"mode": "cloud" \| "offline"` | Switches mode for the next WebRTC connection |

### C. Server → Client Events (`server-message`)
All events arrive wrapped in `{ "label": "rtvi-ai", "type": "server-message", "data": { ... } }` and include **`turn_id`** (int) and **`ts_ms`** (Unix ms).

**Turn-fencing rule (important for barge-in):**
- Maintain `latestTurnId` and `flushedTurn` on the client.
- On `flush_audio`: set `flushedTurn = ev.turn_id` and **mute bot `<audio>` immediately** (`< 50 ms` gate). Unmute when a `telemetry` event arrives with `turn_id >= flushedTurn` and `vad_state === "SILENT"`.
- For `keyterms_update`, `ui_morph`, `mode_update`, `lecture_notes`: ignore any payload with `ev.turn_id < latestTurnId`.

| Event `type` | Payload fields |
|---|---|
| `telemetry` | `turn_id`, `ts_ms`, `session_state` (`PRIVACY_STANDBY` \| `ACTIVE_SESSION`), `mode`, `vad_state` (`IDLE` \| `SPEAKING` \| `SILENT` \| `BARGE_IN`), `ttfa_ms`, `barge_in_ms`, `detected_language`, `partial_transcript`, `final_transcript`, `cloud_audio_bytes_sent`, `active_keyterm_count`, optional `wake_event` / `error` |
| `flush_audio` | `turn_id`, `ts_ms` |
| `keyterms_update` | `turn_id`, `ts_ms`, `topic`, `keyterms` (`string[]`) |
| `ui_morph` | `turn_id`, `ts_ms`, `card` (`formula_card` \| `code_highlight` \| `mini_plot`, plus optional `follow_ups: string[]` and `misconception_alert: { claimed, correction } \| null`) |
| `mode_update` | `turn_id`, `ts_ms`, `personality` (`intuition` \| `analogy` \| `exam_shortcut` \| `beginner` \| `professor`), `socratic` (`bool`) |
| `lecture_notes` | `turn_id`, `ts_ms`, `markdown` (also saved to `logs/lecture_notes_<session_id>.md` on disconnect) |

*(See `stem_brain/INTEGRATION_README.md` for full JSON examples of each `ui_morph` card schema.)*

---

## 4. Person 2 (`stem_brain/`) Integration Notes

`hooks/stem_sidecar.py` (`StemBrainBridge`) integrates `stem_brain` without introducing a second `turn_id` or reconnecting the STT socket:
- `VoiceSession.turn_id` is the single source of truth across telemetry, barge-in, and sidecar cards.
- Topic shifts call `SarvamLiveKeytermSTTService.update_keyterms_live()` (`config.update` over the open WebSocket).
- Visual sidecar tasks run detached under `VoiceSession.launch_sidecar()` with timeout and automatic cancellation on barge-in.

---

## 5. Evaluation & Latency (Person 4)

Session metrics are appended to `logs/session_metrics.jsonl`. Run the eval suite via `scripts/latency_suite.py`:

```bash
python scripts/latency_suite.py summary
python scripts/latency_suite.py leak     # verifies cloud_audio_bytes_sent == 0 in standby
python scripts/latency_suite.py report   # writes EVAL_REPORT.md
```
