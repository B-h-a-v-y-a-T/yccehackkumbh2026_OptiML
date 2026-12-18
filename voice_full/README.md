# Edi: Person 1 Voice Core (HackKumbh 2026 · ED-02)

Full-duplex WebRTC voice tutor with a 100% local "Edi" wake-word privacy gate, sub-300 ms barge-in,
and code-mixed Indic + English STEM speech. The only cloud key is `SARVAM_API_KEY`.

## Quick start

Use **Python 3.11–3.13**: onnxruntime and sherpa-onnx wheels lag behind the newest CPython.

```bash
uv venv --python 3.12 && source .venv/bin/activate      # or python3.12 -m venv .venv
uv pip install -r requirements.txt
cp .env.example .env   # add SARVAM_API_KEY
python setup_models.py # KWS model (~3.3 MB) + keywords.txt (EDI / EDDIE / HEY EDI) + earcons
python bot.py -t webrtc
# open http://localhost:7860/edi   (test harness + telemetry HUD)
pytest -v
```

Offline parachute: `uv pip install -r requirements-offline.txt && python setup_models.py --offline`,
then `MODE=offline python bot.py -t webrtc`.

## Pipeline

```
transport.input → PrivacyWakeWordGate → SarvamLiveKeytermSTTService (saaras:v4, codemix, auto-LID)
  → TranscriptGuard → user_aggregator → SarvamLLMService (sarvam-105b-conversations)
  → SarvamTTSService (bulbul:v4-flash, 16 kHz) → OutputController → transport.output
LatencyObserver (PipelineWorker observer): TTFA = UserStoppedSpeakingFrame → first TTSAudioRawFrame leaving OutputController
```

| File | Role |
|---|---|
| `core/wake_engine.py` | Standby/active state machine, 1.5 s RAM ring, RMS floor, cooldown, one-shot carry, sherpa-onnx spotter |
| `core/session.py` | `turn_id` fencing, barge-in timing, stale-audio fence, sidecar isolation, JSONL writer |
| `core/events.py` | The 4 Person 3 RTVI events: `telemetry`, `keyterms_update`, `ui_morph`, `flush_audio` |
| `wake_word_gate.py` | Pipecat adapter for the gate, plus `force_wake` / `force_sleep` / `set_mode` client actions and the idle watcher |
| `sarvam_stt_live.py` | Live `config.update` keyterm swaps on the open socket, cached across reconnects |
| `turn_controller.py` | `TranscriptGuard` (noise filter, sleep intent, sidecar, TTS language route), `OutputController`, `LatencyObserver` |
| `language_router.py` | `resolve_tts_language()`: 23 STT codes mapped onto 9 v4 TTS codes, never a 400 |
| `hooks/stem_sidecar.py` | Person 2 contract, with working defaults |
| `fallback_offline.py` | faster-whisper int8 + rule tutor + Piper or espeak-ng |
| `scripts/latency_suite.py` | Person 4: `summary`, `recall`, `noise`, `leak`, `report`, which writes `EVAL_REPORT.md` |

## Where the code differs from the spec (verified against Pipecat `main` source)

- **Interruption frame:** `StartInterruptionFrame` no longer exists. Pipecat uses `InterruptionFrame`, sent with `broadcast_interruption()`.
- **`config.update` message key:** Sarvam's realtime socket uses `{"event": "config.update", ...}`, not `"type"`. Audio goes as `{"event": "audio_input", "audio": <b64>}`.
- **Server VAD tuning:** these are `Settings(threshold=, min_speech_duration_ms=, silence_duration_ms=)`. Recent Pipecat can also update them live.
- **Local VAD:** Pipecat requires a local VAD analyzer even with `endpointing="vad"`, so Silero is added to the user aggregator. It is used for timing only.
- **Standby keepalive:** standby is truly 0 bytes. The STT socket's keepalive is a JSON `ping` and carries no audio.
- **Barge-in timing:** measured from `UserStartedSpeakingFrame` until either the `InterruptionFrame` reaches the output (where the transport drops its queue) or `BotStoppedSpeakingFrame`, whichever comes first. The browser then mutes playback on `flush_audio` and unmutes when the new turn's user speech ends.
- **`BARGE_IN_START=local_vad`:** with the default external start strategy, barge-in waits for Sarvam's server `vad.speech_start` round trip. If venue Wi-Fi pushes it past 300 ms, set `BARGE_IN_START=local_vad` to start turns with local Silero instead.
- **`set_mode`:** takes effect on the next WebRTC connection (reload the page). Changing mode mid-call would need a hot pipeline swap.
- **Multi-script TTS:** `ENABLE_MULTI_SCRIPT_TTS_POOL` is not implemented yet. Tamil, Telugu and Kannada routing only switches the TTS language when a v4 voice is set in `TTS_VOICE_TA_IN`, `TTS_VOICE_TE_IN` or `TTS_VOICE_KN_IN`. Otherwise it stays on the hi-IN socket rather than risk an invalid voice.
- **Pronunciation dictionary:** check the endpoint path in `setup_pronunciation_dict.py` against Sarvam's docs. `dict_id` is attached only after `--verify` passes and `SARVAM_PRONUNCIATION_DICT_VERIFIED=true` is set.

## Person 2 integration (`stem_brain/`)

`stem_brain/` is vendored unchanged in substance from the `person_2` branch (commit in
`stem_brain/UPSTREAM_COMMIT`; their guide is `stem_brain/INTEGRATION_README.md`).
`hooks/stem_sidecar.py` is the bridge that runs it inside the voice core:

| Person 2 feature | How it runs here |
|---|---|
| 50-term hybrid keyterm pack | initial `keyterms` of the Sarvam STT socket |
| Topic detection + dynamic keyterms | `keyterms_update` → live `config.update` on the open STT socket (no reconnect) |
| Tutor prompt (hygiene, noisy-room, misconceptions) | LLM system prompt, with Person 1's `[Reply language]` rule on top |
| Personalities + Socratic | voice commands ("analogy mode", "socratic on") applied **before** the LLM runs; per-turn `[Tutor mode: …]` tag; `mode_update` event |
| Visual sidecar (3 locked card types, follow-ups, misconception alerts) | detached task per turn under `SIDECAR_TIMEOUT_S`, cancelled on barge-in; `ui_morph` event |
| Tier-2 LLM card for unseen topics | same model as the voice LLM; `SIDECAR_LLM_CARDS=false` turns it off |
| Lecture notes | "notes bana do" / "export notes", or the client action `export_notes`; `lecture_notes` event; saved to `logs/lecture_notes_<session>.md` on disconnect |
| `sanitize_for_tts` | TTS `text_transforms`, so no Markdown/LaTeX reaches the voice |

One turn_id source (the voice session) for all six events (`telemetry`, `keyterms_update`,
`ui_morph`, `flush_audio`, `mode_update`, `lecture_notes`), each with `turn_id` + `ts_ms`.
`StemSidecarProcessor` (their Pipecat adapter) is not placed in the pipeline, because it keeps
its own turn counter and reconnects STT for keyterms. The bridge drives the same controller.

Changes made to Person 2's files (all marked `[integration]`): the tier-2 card call
falls back on any error (not only network/JSON errors), also sends the `api-subscription-key`
header and handles a null `content`. Their two direct-`process_frame` smoke tests are skipped
under real Pipecat (they only work with the shim); `tests/test_stem_brain_integration.py`
covers the same guarantees in a real pipeline.

## Eval (Person 4)

```bash
python scripts/latency_suite.py noise --in data/clean --noise data/hall.wav --out data/noisy  # 10 dB SNR
# run the 20 noisy utterances through /edi (speak or play them), barging in on some
python scripts/latency_suite.py recall --wav-dir data/recall   # 25 terms, scripts/stem_recall_manifest.json
python scripts/latency_suite.py leak                           # standby leak: must print cloud_audio_bytes_sent 0
python scripts/latency_suite.py report                         # writes EVAL_REPORT.md
```
