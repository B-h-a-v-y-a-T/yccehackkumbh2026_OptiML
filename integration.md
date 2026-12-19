# STEMina / VaniSTEM — Unified System Integration Guide (`main`)

This document describes the complete end-to-end architecture and integration across all modules in the repository:

1. **Real-Time Vernacular Voice Core** (`voice_full/`) — Pipecat + SmallWebRTC, local `"Edi"` wake word, optional Voice Lock, Sarvam STT/LLM/TTS, sub-300 ms barge-in fence, and full offline fallback.
2. **`stem_brain/` Domain & Visual Engine** (`voice_full/stem_brain/`, `voice_full/hooks/stem_sidecar.py`) — 5-subject NCERT/STEM tutor prompts (Physics, Chemistry, Biology, Math, CS), 7-domain keyterm packs + dynamic term extraction, topic-drift/interruption handling, non-blocking `VisualSidecar`, and optional NCERT/ExamBench FAISS index (`voice_full/knowledge_base/`).
3. **Frontend Studio & Choreographed Whiteboard UI** (`src/`) — React 18 + Vite + TypeScript + Tailwind + Framer Motion + KaTeX (`mhchem`) open dry-erase whiteboard, pen/duster choreography, Live Voice Orb, Telemetry HUD, and offline Demo Simulator.
4. **Adaptive Test Mode, Mastery Database & Remediation Feedback Loop** (`voice_full/learning_db/` + `src/components/test/`, `src/components/mastery/`) — Async SQLite mastery engine, misconception tracking, natural multilingual voice quiz endpoints, and one-click Voice Remediation inside Live Studio.

---

## 1. High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│  Browser — React + Vite UI (`src/`, :5173 dev / :4173 preview)          │
│                                                                         │
│  • Landing Page · Studio Header (`Live Studio` | `Test Mode` | `Mastery`)│
│  • Live Studio (`useVoiceSession` / `useMockVoiceSession` Demo parity)   │
│  • Open Whiteboard (`ChoreographedWhiteboard` + `Katex` + `mhchem`)      │
│  • Telemetry HUD (`TelemetryHUD`) · Notes Drawer (`LectureNotesDrawer`) │
└─────────────────────────┬───────────────────────────────┬───────────────┘
                          │ WebRTC Audio + RTVI "chat"    │ REST `/api/*`
                          │ (`POST /api/offer`)           │ (Vite proxy → :7860)
                          ▼                               ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  Unified FastAPI + Pipecat Server (`voice_full/bot.py`, :7860)          │
│                                                                         │
│  Voice Pipeline:                                                        │
│   transport.input → PrivacyWakeWordGate (sherpa-onnx KWS "Edi")         │
│     → BackgroundNoiseSuppressor (Person 4 noise gate + adaptive VAD)    │
│     → SarvamLiveKeytermSTTService (saaras:v4, codemix, live keyterms)   │
│     → TranscriptGuard (wake/sleep, Voice Lock, Terminator "Done" hold)  │
│     → user_agg (Silero VAD + turn strategies)                           │
│     → ContextShaper (superseded barge-in cleanup, [Reply language],     │
│                      per-turn [Tutor mode] + remediation hints)         │
│     → SarvamLLMService (sarvam-105b-conversations)                      │
│     → SarvamWarmTTSService (bulbul:v4-flash + `tts_sanitize_transform`)  │
│     → OutputController (`turn_id` stale-audio fence + `flush_audio`)    │
│     → transport.output → assistant_agg                                  │
│                                                                         │
│  Detached Non-Blocking Sidecar (`VoiceSession.launch_sidecar`):         │
│   StemBrainBridge → StemBrainController → VisualSidecar (JSON cards)    │
│                                                                         │
│  REST API Routers mounted on same FastAPI app:                          │
│   • `/api/learning/*`   → SQLite DB, adaptive tests, EMA mastery, TTS   │
│   • `/api/voice-test/*` → Dedicated Quiz TTS (`bulbul:v4-flash`) & STT  │
│   • `/api/voiceprint/*` → Ephemeral RAM speaker verification (ERes2Net) │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Quick Start

Requirements: **Node.js 18+** and **Python 3.11–3.13**.

### A. Backend (`voice_full/`)

```powershell
cd voice_full
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env                 # set SARVAM_API_KEY=... and MODE=cloud
.venv\Scripts\python setup_models.py   # local sherpa-onnx KWS + Voice Lock models & earcons
.venv\Scripts\python bot.py -t webrtc --host 127.0.0.1 --port 7860
```

*(macOS/Linux: `python3 -m venv .venv && source .venv/bin/activate`, then run the same scripts with `python`.)*

**Offline Mode (no Sarvam API key required):**

```powershell
.venv\Scripts\python -m pip install -r requirements-offline.txt
.venv\Scripts\python setup_models.py --offline
# Set MODE=offline in voice_full/.env, then start bot.py
```

**Optional NCERT + ExamBench FAISS Index (`voice_full/knowledge_base/`):**

```powershell
cd voice_full
.venv\Scripts\python knowledge_base/build_syllabus_index.py --quick-seed
.venv\Scripts\python knowledge_base/test_guardrail.py
```

### B. Frontend (Repository Root)

```powershell
npm install
npm run dev    # http://localhost:5173 (Studio: http://localhost:5173/#studio)
```

`vite.config.ts` proxies all `/api/*` traffic to `BOT_PROXY_TARGET` (default `http://localhost:7860`).

---

## 3. Voice Pipeline & `stem_brain/` Integration Contract

### A. Single Turn Ownership & Zero-Latency Isolation
- **`hooks/stem_sidecar.py` (`StemBrainBridge`)** integrates `stem_brain/` into `VoiceSession`:
  - `turn_id` is owned exclusively by `VoiceSession`.
  - Dynamic keyterms (`KeytermManager`) push directly via `SarvamLiveKeytermSTTService.update_keyterms_live()` (`config.update` over the open WebSocket—never triggers an STT reconnect mid-call).
  - Visual card generation (`VisualSidecar`) runs inside `VoiceSession.launch_sidecar()` as a detached, timeout-fenced `asyncio.Task` cancelled automatically on `UserStartedSpeakingFrame`.
  - The main voice LLM enforces STEM scope cleanly across **Physics**, **Chemistry**, **Biology**, **Mathematics**, and **Computer Science** via system instructions (`prompts.py`, `hooks/stem_sidecar.py`, `pipecat_adapter.py`) without adding extra per-turn LLM calls.

### B. Supported STEM Domains & Routing (`voice_full/stem_brain/keyterms.py`)
`DOMAIN_PACKS` includes up to 50 curated Sarvam `saaras:v4` keyterms per pack across 7 domains plus hybrid startup pack (`DEFAULT_HYBRID_PACK`):
- `algorithms`
- `circuits`
- `linear_algebra`
- `physics`
- `os_networking`
- `calculus`
- `chemistry`
- `biology`

Unmatched queries fall back cleanly to `general_stem` and are still handled dynamically by `VisualSidecar` LLM generation (never silently dropped).

### C. Whiteboard Sidecar (`voice_full/stem_brain/visual_sidecar.py`) & Frontend Rendering
- Uses Sarvam `response_format: {"type": "json_object"}` to skip reasoning-token stalls and return crisp JSON cards matching `src/types/rtvi.ts`:
  - `formula_card`
  - `code_highlight`
  - `mini_plot`
- `_sanitize_raw_json_latex()` protects single-escaped LaTeX and Chemistry notations (`\rightarrow`, `\rightleftharpoons`, `\text`, `\frac`, `\beta`, `\nabla`, `\ce{...}`) before `json.loads()`.
- `_wants_example_only()` tags worked-example requests with `board_layout: "example_only"` (and `target_zone: "right_steps"`, `action: "solve_example"` on `ui_morph`), expanding `ChoreographedWhiteboard.tsx` to 100% board width for the problem and complete worked steps.
- Frontend KaTeX (`src/components/common/Katex.tsx` + `src/lib/mathText.ts`) loads `katex/contrib/mhchem`, wraps rendering in a `try/catch` chemical-equation fallback, and auto-wraps bare un-delimited LaTeX in prose via `tokenizeRichMath()`.

### D. RTVI Data-Channel Contract (`voice_full/core/events.py` ↔ `src/hooks/useStemBrainEvents.ts`)

**Server → Client (`server-message`, stamped with `turn_id` and `ts_ms`):**

| Event `type` | Key Payload Fields | Frontend Consumer |
|---|---|---|
| `telemetry` | `session_state`, `mode`, `vad_state`, `ttfa_ms`, `barge_in_ms`, `detected_language`, `partial_transcript`, `final_transcript`, `cloud_audio_bytes_sent`, `active_keyterm_count` | `src/lib/liveAdapter.ts`, `TelemetryHUD.tsx` |
| `flush_audio` | `turn_id`, `ts_ms` | `useVoiceSession.ts` (immediate `< 50 ms` `<audio>` mute gate) |
| `keyterms_update` | `turn_id`, `topic`, `keyterms` | `KeytermRibbon.tsx`, `TelemetryHUD.tsx` |
| `ui_morph` | `turn_id`, `card`, optional `target_zone`, `action` | `ChoreographedWhiteboard.tsx`, `CompanionCanvas.tsx` |
| `mode_update` | `turn_id`, `personality`, `socratic` | `TeachingModePills.tsx` |
| `lecture_notes` | `turn_id`, `markdown` | `LectureNotesDrawer.tsx` |
| `guardrail_update` | `turn_id`, `decision`, `score`, `source`, `latency_ms`, `query` | `TelemetryHUD.tsx`, `ChoreographedWhiteboard.tsx` |

**Client → Server (`client-message`):**
- `force_wake`, `force_sleep`, `export_notes`, `set_mode` (`{ mode }`)
- `follow_up` (`{ text, turn_id }`) — chip/follow-up clicks run as full voice tutor turns (`TranscriptGuard.inject_text_turn`)
- `apply_remediation` (`{ payload, speak_first }`) / `clear_remediation` — applies Test Mode weak-topic context without touching voice pipeline latency

**Auto-Stop on Tab Switch:** `StudioPage.tsx` and `useVoiceSession.ts` call `setSuspended('app_tab' | 'hidden', true)` when switching away from Live Studio or hiding/minimizing the browser tab, silencing audio and triggering `force_sleep` cleanly.

---

## 4. Adaptive Learning Engine, Test Mode & Voice Quiz REST APIs

Mounted automatically in `voice_full/bot.py` (`learning_db/learning_routes.py` & `learning_db/voice_test_routes.py`). All SQLite operations execute off the asyncio event loop via `run_db` (`asyncio.to_thread`). In UI-only Demo Mode, `src/hooks/useLearningEngine.ts` mirrors the full workflow in `localStorage`.

### Database Schema (`voice_full/learning_db/schema.sql`)
- `students` — student profile, `preferred_language` (`hi-IN`, `mr-IN`, `ta-IN`, `en-IN`), default teaching personality
- `questions` — stemmed questions with `options_json`, `simple_hint`, distractor misconception mapping, `keyterms_json`, `whiteboard_card_json`
- `test_sessions` & `question_attempts` — per-question timing, selected option, input mode (`voice` / `tap`), detected misconception
- `topic_mastery` — EMA mastery score (`0–100`), status (`WEAK` / `DEVELOPING` / `MASTERED`), `wrong_streak`, `avg_time_sec`, spaced-repetition `next_review_at`
- `learning_feedback_events` — closed-loop timeline (`test_evaluated`, `weak_topic_flagged`, `voice_remediation_started`, `voice_remediation_completed`, `retest_improved`)

### HTTP Endpoints

| Endpoint | Purpose |
|---|---|
| `GET /api/learning/health` | SQLite health and DB path |
| `GET /api/learning/profile/{student_id}` | Overall stats, `topic_mastery`, ranked weak topics, feedback timeline |
| `POST /api/learning/tests/start` | Starts `diagnostic`, `topic_practice`, or `weak_retest` prioritizing weak concepts |
| `POST /api/learning/tests/{session_id}/check` | Instant per-question check during practice |
| `POST /api/learning/tests/{session_id}/submit` | Evaluates answers, updates EMA mastery, logs misconceptions & remediation plan |
| `POST /api/learning/remediation/context` | Builds lightweight remediation payload (`tutor_instructions`, `mode_update`, `keyterms_update`, `ui_morph`) |
| `POST /api/learning/remediation/complete` | Logs remediation completion and prepares 3-Q verification retest |
| `POST /api/learning/student/{student_id}/language` | Updates student preferred language |
| `POST /api/learning/tts` | Natural spoken explanation audio for Test Mode & Mastery review |
| `GET /api/voice-test/status` | Reports Cloud Sarvam TTS/STT availability for Quiz mode |
| `POST /api/voice-test/tts` | Question/option TTS synthesis (`bulbul:v4-flash`) with LRU cache |
| `POST /api/voice-test/stt` | Voice answer transcription (`saaras:v4`) |
| `GET/POST /api/voiceprint/{status,enroll,test,clear}` | Ephemeral speaker verification APIs |
| `POST /api/offer` | SmallWebRTC SDP offer/answer signaling |

---

## 5. Verification & Environment Configuration

### Environment Variables

Frontend (`.env.local`, template in `.env.example`):

| Variable | Default | Description |
|---|---|---|
| `VITE_VOICE_MODE` | `live` | `live` connects to `bot.py`; `demo` starts in mocked simulator mode |
| `VITE_BOT_URL` | *(empty → proxy)* | Override backend origin if frontend and backend run on different hosts |
| `BOT_PROXY_TARGET` | `http://localhost:7860` | Vite `/api` proxy target |
| `VITE_AUTO_WAKE` | `false` | `false` requires saying `"Edi"` first; `true` opens privacy gate immediately |

Backend (`voice_full/.env`, template in `voice_full/.env.example`):
- Set `SARVAM_API_KEY`, `MODE=cloud` (or `offline`), optional `LLM_MODEL` (`sarvam-105b-conversations`), `TTS_VOICE` / `TTS_VOICE_EN`, and `SIDECAR_CARD_LLM_TIMEOUT_S`.

### Test Suites

```powershell
# Frontend typecheck & production bundle
npm run typecheck
npm run build

# Backend pytest suite
cd voice_full
.venv\Scripts\python -m pytest -q

# Optional full multi-subject (Chem, Bio, Physics, Off-topic) end-to-end check
.venv\Scripts\python stem_brain/test_all_stem_subjects.py
```

---

## 6. Voice Commands at a Glance (wake · Terminator · sleep)

| Say | Effect | Where |
|---|---|---|
| **"Hi Edi"** / **"Hey Edi"** / **"Edi"** | Wakes Edi from `PRIVACY_STANDBY` (local sherpa-onnx KWS, nothing leaves the device before this) | `voice_full/setup_models.py` `WAKE_PHRASES` → `models/kws/keywords.txt` |
| *(speak, pause as long as needed)* … **"Done"** | In **Terminator Mode** the whole stitched sentence is held and committed to the tutor only on "Done" (also `हो गया`, `झालं`, `Space`, `Ctrl+Enter`) | `voice_full/core/terminator_mode.py`, `TranscriptGuard` |
| **"Bye Edi"** (also "bye bye edi", "goodbye edi", "sleep edi", "stop session", "thank you edi") | Ends the active session, clears any open Terminator draft, back to privacy standby | `voice_full/config.py` `SLEEP_PHRASES` |

> After pulling, regenerate the wake keywords once so **"Hi Edi"** is recognised:
> `cd voice_full && .venv\Scripts\python setup_models.py --keywords-only`

Toggle Terminator Mode from the **Terminator** pill in the Studio header (or `TERMINATOR_MODE_DEFAULT=true` in `voice_full/.env`).

---

## 7. Background-Noise Suppressor (Person 4 → live pipeline)

Person 4's `fallback_eval/` package (offline fallback, 10/5/0 dB classroom-noise mixer, evaluator, telemetry) is merged at the repo root. Its noise-resilience logic now also runs **live**:

| Piece | File | What it does |
|---|---|---|
| Core | `voice_full/core/noise_suppressor.py` | `AmbientNoiseTracker` (rolling 20th-percentile frame-RMS floor, same method as `fallback_eval.estimate_ambient_noise_dbfs`) and `NoiseGate` (soft gate at `max(profile.min_rms, ambient × margin)` from `fallback_eval.NOISE_PROFILES`, −24 dB on background-only audio, instant open, 300 ms hangover, click-free ramps) |
| Pipecat adapter | `voice_full/noise_suppressor.py` | `BackgroundNoiseSuppressor` between `PrivacyWakeWordGate` and STT; picks `standard_10db` / `noisy_hall_5db` / `auditorium_0db` via `fallback_eval.recommend_vad_params` and tightens Silero VAD `confidence` / `min_volume` live, **never below** the tuned `VAD_THRESHOLD` / `VAD_MIN_VOLUME`, and only while the student is silent (no mid-sentence VAD reset; `start_secs` stays 120 ms so "Done" still registers) |
| Telemetry / UI | `core/session.py`, `src/hooks/useVoiceSession.ts`, `LiveStatusPill.tsx` | Adds `noise_profile`, `ambient_noise_dbfs`, `noise_gate_open`, `noise_suppressed_pct` to every telemetry event, and `wake_event="NOISE_PROFILE_<PROFILE>"` on change; shown in the live status menu |

Privacy is unchanged: the suppressor only sees audio the wake gate already forwards, and Voice Lock still scores the raw post-wake audio inside the gate.

| Env Var | Default | Purpose |
|---|---|---|
| `NOISE_SUPPRESSOR_ENABLED` | `true` | Master switch (pass-through when `false`) |
| `NOISE_GATE_ATTENUATION_DB` | `24` | Cut applied to background-only audio |
| `NOISE_GATE_HANGOVER_MS` | `300` | Gate stays open across short pauses |
| `NOISE_FLOOR_WINDOW_S` | `4.0` | Rolling window for the ambient estimate |
| `NOISE_ADAPTIVE_VAD` | `true` | Tighten Silero VAD in loud rooms |

Offline evaluation tools (unchanged from `person-4`): see `fallback_eval/README.md` (`python -m fallback_eval.evaluator --simulate --stress-snrs 5,0`, `pytest fallback_eval/tests`).

---

## 8. Appendix — Wake Word, Voice Lock & Terminator Mode (from `Terminator` branch)

This document describes how the three core `voice_full` voice-layer features integrate with the React Studio frontend (`src/`) and the standalone test client (`voice_full/test_client.html`), without modifying the existing Person 3 RTVI contract (all additions are backwards-compatible additive telemetry fields and client actions).

---

### Architecture Overview

```mermaid
flowchart LR
    UI["STEMina UI (src/) / test_client.html"]
    UI -- "HTTP: /api/voiceprint/*" --> API["FastAPI (voice_full/bot.py)"]
    UI -- "RTVI client-message" --> Gate["PrivacyWakeWordGate\n(Local 'Edi' KWS + Voice Lock feed)"]
    Mic["WebRTC Mic Audio"] --> Gate
    Gate -- "ACTIVE_SESSION only" --> STT["SarvamLiveKeytermSTTService\n(saaras:v4 + 20s ping + keyterm boost)"]
    STT --> Guard["TranscriptGuard\n(Voice Lock check + Terminator draft/commit)"]
    Guard -- "Standard: pass-through\nTerminator: atomic LLMMessagesAppendFrame" --> Agg["LLMUserAggregator + SileroVAD"]
    Agg --> Shaper["ContextShaper"] --> LLM["SarvamLLMService"] --> TTS["SarvamWarmTTSService"] --> Out["OutputController"]
    Out -- "RTVI server-message (telemetry, flush_audio, ...)" --> UI
```

#### Shared Pipeline Order (`voice_full/bot.py`)
```text
transport.input()
  -> PrivacyWakeWordGate     (local "Edi" wake word + Voice Lock PCM collector + RTVI actions)
  -> SarvamLiveKeytermSTT    (cloud STT, live keyterm swaps, 20 s keepalive in Terminator Mode)
  -> TranscriptGuard         (sleep intent, Voice Lock gate, Terminator hold & atomic commit)
  -> user_aggregator         (SileroVAD + GuardedUserTurnStartStrategy + AdaptiveUserTurnStopStrategy)
  -> ContextShaper           (reply language + tutor mode + terminator directive)
  -> LLM -> TTS -> OutputController -> transport.output() -> assistant_aggregator
```

---

### 1. Wake Up "Edi" & Privacy Gate

Guarantees zero mic audio leaves the device until the student explicitly wakes Edi locally or clicks Wake.

#### Key Files
| Layer | File | Responsibility |
|---|---|---|
| Core (framework-free) | `voice_full/core/wake_engine.py` | `WakeEngine`, `RingBuffer`, `SherpaKeywordSpotter`, anti-false-trigger guards, idle sleep |
| Pipecat Adapter | `voice_full/wake_word_gate.py` | `PrivacyWakeWordGate` sitting immediately before STT; blocks `InputAudioRawFrame` in standby |
| Model Setup | `voice_full/setup_models.py` | Downloads `sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01` (~3.3 MB ONNX), generates `keywords.txt` & wake/sleep earcons |
| Frontend | `src/hooks/useVoiceSession.ts`, `src/components/studio/LiveStatusPill.tsx` | Sends `force_wake` / `force_sleep`, shows `PRIVACY_STANDBY` vs `ACTIVE_SESSION` |

#### States & Invariants
- **`PRIVACY_STANDBY` (default on connect unless `VITE_AUTO_WAKE=true`):**
  - Audio is pushed into a 1.5 s in-RAM `RingBuffer` and evaluated locally by `sherpa-onnx` KWS on CPU.
  - `PrivacyWakeWordGate` **never** pushes `InputAudioRawFrame` downstream, so `cloud_audio_bytes_sent` stays `0`.
  - Dead digital silence beyond `KWS_SILENCE_TAIL_MS` (`1000 ms`) skips KWS decoding to save CPU.
- **`ACTIVE_SESSION`:**
  - Triggered by saying `"Edi"` (or `"Hey Edi"`) locally, or by sending `force_wake`.
  - **Wake phrase variants in `keywords.txt`:** `EDI`, `EDDIE`, `EDDY`, `ADI`, `ADDY`, `AIDY`, `ADDIE`, `HEY EDI`, `HEY ADDY`, `HEY EDDIE` (tuned for natural Indian-English decoding; `EIGHTY` is deliberately excluded).
  - **Utterance preservation:** If the student keeps speaking right after `"Edi"` (`recent_peak_rms(150) >= POST_WAKE_SPEECH_RMS`), the last `400 ms` of the ring buffer is forwarded so the first word isn't clipped; downstream `strip_wake_prefix()` cleans any leftover `"Edi"`.
  - Plays local wake earcon (`assets/wake.wav`) and emits telemetry with `wake_event="EDI_DETECTED"`.
- **Returning to Standby (Sleep):**
  - **Spoken sleep intent** (checked before stripping in `TranscriptGuard`): `"bye edi"`, `"sleep edi"`, `"stop session"`, `"pause edi"`, `"thank you edi"` (plus Devanagari aliases in `core/text_utils.py`).
  - **Idle timeout:** `IDLE_SLEEP_SECONDS` (`60 s`), **paused** whenever `bot_speaking`, `user_speaking`, or `terminator_turn_open` is `True`.
  - **Manual:** RTVI action `force_sleep`.
  - Plays `assets/sleep.wav`, broadcasts interruption, calls `session.reset_for_standby()` (also clears any open Terminator draft), and emits `wake_event="SLEEP_<REASON>"`.

#### Anti-False-Trigger Guards & Config (`voice_full/config.py`)
| Env Var | Default | Purpose |
|---|---|---|
| `KWS_KEYWORDS_SCORE` | `1.5` | Boosting score in `keywords.txt` |
| `KWS_KEYWORDS_THRESHOLD` | `0.30` | Trigger sensitivity |
| `KWS_NUM_THREADS` | `1` | CPU threads for KWS |
| `COOLDOWN_MS` | `800` | Ignore repeat triggers inside cooldown |
| `RMS_FLOOR` | `0.0015` | Skip dead digital silence after tail |
| `WAKE_MIN_SPEECH_RMS` | `0.006` | Reject ultra-quiet false KWS hits |
| `POST_WAKE_TAIL_MS` | `400` | Audio carried across wake transition |
| `POST_WAKE_SPEECH_RMS` | `0.01` | Threshold for "still talking after Edi" |
| `IDLE_SLEEP_SECONDS` | `60.0` | Auto-sleep timer when idle |

#### RTVI Contract (Wake Gate)
- **Client → Server actions:**
  - `force_wake` (`{}`)
  - `force_sleep` (`{}`)
- **Server → Client telemetry fields:**
  - `session_state`: `"PRIVACY_STANDBY"` | `"ACTIVE_SESSION"`
  - `cloud_audio_bytes_sent`: `number` (must stay `0` in standby)
  - `wake_event`: `"EDI_DETECTED"` | `"SLEEP_IDLE_TIMEOUT"` | `"SLEEP_SLEEP_INTENT"` | `"SLEEP_FORCE_SLEEP"`
  - `wake_keyword`: e.g. `"EDI"` | `"FORCE_WAKE"`

---

### 2. Voice Fingerprint / Voice Lock ("My Voice Only")

Optional, 100% local, **RAM-only** speaker verification so Edi only responds to the enrolled student in a noisy room.

#### Privacy Invariants
- Enrollment audio is converted to **one L2-normalized `float32` centroid vector** on CPU via `sherpa-onnx` (`3dspeaker_speech_eres2net_sv_en_voxceleb_16k.onnx`).
- Raw PCM buffers are **zeroed immediately** (`fill(0.0)`) after embedding extraction.
- Voiceprints live **only in RAM** (`VoiceprintStore`) under an ephemeral random token — never written to disk, SQLite, `localStorage`, or `session_metrics.jsonl`.
- Tokens are erased on explicit delete, on WebRTC disconnect, or after `VOICEPRINT_TTL_S` (`1800 s`).
- Explicit consent (`consent: true`) is enforced server-side on `/api/voiceprint/enroll` (consent notice available in English, Hindi, and Marathi in `src/data/voiceConsent.ts`).

#### Key Files
| Layer | File | Responsibility |
|---|---|---|
| Core (framework-free) | `voice_full/core/voice_lock.py` | `SherpaSpeakerEmbedder`, `VoiceprintStore`, `VoiceLockEngine`, `VoiceLockCollector` (live background window verification + bounded adaptation) |
| HTTP API | `voice_full/bot.py` | `/api/voiceprint/status`, `/api/voiceprint/enroll`, `/api/voiceprint/test`, `/api/voiceprint/clear` |
| Gate / Guard | `voice_full/wake_word_gate.py`, `voice_full/turn_controller.py` | Feeds post-wake 16 kHz mono PCM to `voice_collector`; checks `_speaker_allowed()` before answering |
| Frontend | `src/lib/voiceprint.ts`, `src/data/voiceConsent.ts`, `src/components/studio/VoiceLockPill.tsx`, `src/components/studio/VoiceLockSetup.tsx`, `src/hooks/useVoiceSession.ts` | Consent modal, 2-clip recording, live mic test, header lock toggle, RAM deletion |

#### HTTP Enrollment API (`voice_full/bot.py`, proxied at `/api/*` by Vite)
| Endpoint | Method | Request Body | Response |
|---|---|---|---|
| `/api/voiceprint/status` | `GET` | — | `{ available: bool, threshold: float }` |
| `/api/voiceprint/enroll` | `POST` | `{ consent: true, sample_rate: 16000, clips_pcm16_b64: string[] }` (1–3 clips, 1.2–10 s each) | `{ token, clips_used, self_similarity, ... }` |
| `/api/voiceprint/test` | `POST` | `{ token, sample_rate: 16000, clip_pcm16_b64 }` | `{ score, threshold, matched }` |
| `/api/voiceprint/clear` | `POST` | `{ token }` | `{ cleared: true, existed: bool }` |

> Note: Enrollment sends `consent: true` strictly as JSON boolean; any other value returns HTTP `400`.

#### Live Verification Flow
1. User enrolls via `/api/voiceprint/enroll` (call mic is paused via `pauseCallMic(true)` so samples don't reach the tutor).
2. Frontend receives ephemeral `token` (held only in a React ref, never `localStorage`) and sends RTVI `attach_voiceprint` with `{ token }`.
3. While locked (`My Voice Only`), `PrivacyWakeWordGate` copies forwarded 16 kHz mono audio into `session.voice_collector`, which scores rolling `1.5 s` voiced windows (`0.5 s` hop) in a worker thread while the user is still speaking (usually 0 ms wait when the STT final arrives).
4. In `TranscriptGuard._speaker_allowed()`:
   - **Allowed:** marks turn allowed, emits telemetry with `speaker_verified=true`, proceeds normally.
   - **Blocked:** increments `speaker_blocked_count`, drops transcript & clears partial, marks turn blocked (no pending response), and emits `wake_event="VOICE_BLOCKED"`.
5. Live channel adaptation nudges the centroid slightly on high-confidence matches while capping drift from the original enrolled anchor (`VOICE_LOCK_ADAPT*`).
6. Short clips (`0.30–0.55 s`) and follow-ups right after a verified turn get small threshold leniency (`SHORT_THRESHOLD_DROP = 0.08`, `RECENT_THRESHOLD_DROP = 0.06`).

#### Config (`voice_full/config.py`)
| Env Var | Default | Purpose |
|---|---|---|
| `SPEAKER_MODEL_DIR` | `voice_full/models/speaker` | Directory containing `3dspeaker_speech_eres2net_sv_en_voxceleb_16k.onnx` |
| `SPEAKER_NUM_THREADS` | `1` | CPU threads for ERes2Net |
| `VOICE_LOCK_THRESHOLD` | `0.40` | Cosine similarity threshold (raise to block harder, lower if ignored) |
| `VOICE_LOCK_SAMPLE_S` | `1.0` | Voiced audio before first scored window |
| `VOICE_LOCK_WINDOW_S` | `1.5` | Rolling voiced window length |
| `VOICE_LOCK_HOP_S` | `0.5` | New voiced audio between scored windows |
| `VOICE_LOCK_WAIT_TIMEOUT_S` | `0.25` | Max wait for background scorer at STT final |
| `VOICE_LOCK_ADAPT` | `true` | Enable bounded live channel adaptation |
| `VOICEPRINT_TTL_S` | `1800.0` | TTL for unattached RAM tokens |

#### RTVI Contract (Voice Lock)
- **Client → Server actions:**
  - `attach_voiceprint` (`{ token: string }`)
  - `set_voice_lock` (`{ enabled: boolean }`) — toggles live with zero reconnect
  - `clear_voiceprint` (`{}`) — deletes from session & RAM store immediately
- **Server → Client telemetry fields:**
  - `voice_lock_enabled`: `boolean`
  - `voiceprint_enrolled`: `boolean`
  - `speaker_score`: `number | null`
  - `speaker_blocked_count`: `number`
  - `speaker_verified`: `boolean` (on final check)
  - `wake_event`: `"VOICEPRINT_ATTACHED"` | `"VOICEPRINT_NOT_FOUND"` | `"VOICE_LOCK_ON"` | `"VOICE_LOCK_OFF"` | `"VOICE_LOCK_UNAVAILABLE"` | `"VOICEPRINT_DELETED"` | `"VOICE_BLOCKED"`

---

### 3. Terminator ("Done") Mode

Inclusive turn-taking mode for students who stutter, pause mid-thought, or need unhurried processing time.

- **When OFF (default):** Standard sub-900 ms turn-taking runs untouched (0 ms added overhead; `AdaptiveUserTurnStopStrategy` forwards all 5 `BaseUserTurnStopStrategy` events from the wrapped `normal_strategy`).
- **When ON:** Uses the **Hold-in-`TranscriptGuard`, Atomic-Commit** architecture so `user_agg` holds **zero text** and **no open turn** during pauses — making premature LLM calls mathematically impossible.

#### Key Files
| Layer | File | Responsibility |
|---|---|---|
| Core (framework-free) | `voice_full/core/terminator_mode.py` | `extract_terminator()` (Unicode-safe 11-language detector), `TERMINATOR_KEYTERMS`, `merge_terminator_keyterms()`, `TerminatorDraftBuffer` |
| Pipeline Adapters | `voice_full/turn_controller.py` | `TranscriptGuard` holds drafts, owns timers, intercepts `TerminatorCommitSignalFrame` / `TerminatorCancelSignalFrame`, commits atomically via `LLMMessagesAppendFrame(run_llm=True)`; `GuardedUserTurnStartStrategy` & `AdaptiveUserTurnStopStrategy` stay inert when ON |
| STT Keepalive & Flush | `voice_full/sarvam_stt_live.py` | Sends `{"event": "ping"}` every 20 s while `session.terminator_turn_open` (prevents 60 s Sarvam WS drop); exposes `force_speech_end()` |
| Gate / Bot Wiring | `voice_full/wake_word_gate.py`, `voice_full/bot.py` | Handles `set_terminator_mode`, `terminator_commit`, `terminator_cancel`; resets any stale open `user_agg` turn when toggled ON; boosts keyterms live |
| Frontend | `src/components/studio/TerminatorModePill.tsx`, `src/components/studio/TerminatorModeBanner.tsx`, `src/hooks/useVoiceSession.ts`, `voice_full/test_client.html` | Header toggle, live draft banner, `Send now ("Done") [Space]`, `Clear draft`, 15 s warning, global `Space` / `Ctrl+Enter` shortcut |

#### How Hold & Atomic Commit Works
1. **Speaking & Long Pauses (`terminator_mode=True`, bot silent):**
   - `VADUserStartedSpeakingFrame` / `VADUserStoppedSpeakingFrame` travel **upstream** through `TranscriptGuard` to Sarvam (updating `session.vad_speaking` and HUD `vad_state`).
   - `GuardedUserTurnStartStrategy` ignores VAD/transcripts when Terminator Mode is ON — `user_agg` never opens a premature turn or starts a 4 s watchdog.
   - `TranscriptGuard` **swallows** `InterimTranscriptionFrame` (updates live preview) and `TranscriptionFrame` chunks (appends to `session.terminator_draft` and starts the single `180 s` safety timer).
   - `WakeEngine.idle_expired()` returns `False` while `session.terminator_turn_open` is `True` (no 60 s privacy auto-sleep mid-draft).
   - `SarvamLiveKeytermSTTService` sends `{"event": "ping"}` every 20 s while a draft is open.
2. **All 3 Commit Triggers Funnel Into `_commit_terminator_turn()`:**
   - **Spoken `"Done"` / vernacular terminator** (see 11-language rules below) — commits immediately (`TERMINATOR_CONFIRM_S = 0.0` default so background noise can never cancel `"Done"`).
   - **Manual button / shortcut (`Send now ("Done") [Space]` / `Ctrl+Enter`):** sends `terminator_commit` → intercepted directly by `TranscriptGuard`. If silent and no partial: **0 ms wait**. If `vad_speaking` or `partial_transcript` is non-empty: calls `stt.force_speech_end()` and waits up to `TERMINATOR_COMMIT_FINAL_WAIT_S` (`0.4 s`) in a non-blocking task, committing instantly when the final lands (or appending the cleaned partial on timeout).
   - **Safety timeout (`180 s`):** emits `terminator_warning=True` and ticks countdown every second during the final `15 s`, then auto-commits a non-empty draft (or clears silently if empty).
3. **Atomic Commit Execution:**
   - Cancels all timers, pops `full_text = session.terminator_draft.commit()`.
   - Detects reply language across the **complete** stitched question.
   - Calls `on_user_started_speaking()` (or reuses the barge-in `turn_id`), `on_user_stopped_speaking()` (opens TTS fence & TTFA clock), `on_final_transcript()`, applies Person 2 mode commands, routes TTS language, emits `wake_event="TERMINATOR_COMMITTED"` with cleared draft fields.
   - Pushes `LLMMessagesAppendFrame(messages=[{"role": "user", "content": full_text}], run_llm=True)` straight downstream (avoids spurious `UserStartedSpeakingFrame` races inside `OutputController`).
   - Launches Person 2's visual sidecar on the full stitched question.
   - While `response_pending` is true (`not bot_speaking`), drops stray trailing speech/noise so nothing opens a junk draft while Edi is answering.
4. **Cancel / Toggle OFF Mid-Draft:**
   - `terminator_cancel` or `set_terminator_mode({ enabled: false })` quietly cancels all timers, clears `session.terminator_draft` and `partial_transcript`, and never sends a half-finished sentence to the LLM.
   - Toggling **ON** clears any stale Standard Mode turn already open inside `user_agg` so Pipecat's watchdog cannot fire an empty-turn recovery prompt.
5. **Empathetic LLM Directive:**
   - `ContextShaper` appends `[Terminator mode: the student may stutter, repeat words, or pause. Silently look past repetitions and disfluencies, never comment on them, and reply calmly and warmly.]` to the latest user message only when ON, and strips it from older messages.

#### 11-Language Terminator Detection (`core/terminator_mode.py`)
Uses a **Unicode-safe span-preserving tokenizer** (no `\b` regex on Indic scripts; preserves contractions like `i'm`, `that's`, `don't`) and evaluates every trailing-filler trim longest-first (`ok`, `okay`, `ji`, `जी`, `hai`, `है`, `na`, `ना`, `please`, `अच्छा`, `ठीक`, `हो`, etc.):

- **Hard Negation Guard (never triggers):** `not`, `isn't`, `aren't`, `haven't`, `don't`, `didn't`, `won't`, `no`, `never`, `nahi`, `nahin`, `na`, `नहीं`, `नही`, `नाही`, `இல்லை`, `కాదు`, `ಇಲ್ಲ`, `না`, `નથી`, `ਨਹੀਂ`, `അല്ല`, `ନାହିଁ`.
- **Tier A — Immediate multi-word & native triggers** (`en-IN`, `hi-IN`, `mr-IN`, `ta-IN`, `te-IN`, `kn-IN`, `bn-IN`, `gu-IN`, `pa-IN`, `ml-IN`, `od-IN` — e.g. `"i'm done"`, `"all done"`, `"that's all"`, `"done hai"`, `"डन है"`, `"बस हो गया"`, `"माझं झालं"`, `"முடிஞ்சிடுச்சு"`, `"అయిపోయిందండి"`, `"ಮುಗಿದಿದೆ"`, `"হয়ে গেছে"`, `"મારું થઈ ગયું"`, `"ਮੇਰਾ ਹੋ ਗਿਆ"`, `"എന്റെ കഴിഞ്ഞു"`, `"ମୋର ହୋଇଗଲା"`, plus Romanized equivalents).
- **Tier B — Explicit `"Done"` loanword in all 11 scripts:** `done`, `डन`, `டன்`, `డన్`, `ಡನ್`, `ডান`, `ડન`, `ਡਨ`, `ഡൺ`, `ഡൻ`, `ଡନ୍`. Repeated standalone `"Done. Done."` cleans to `""`. Attached bare `"done"` still checks STEM/grammar guard words (`work`, `net`, `is`, `are`, `this`, `that`, `it`, `what`, `how`, `already`, etc.) so `"work done"` and `"how is this done?"` never trigger.
- **Tier C — Standalone-only vernacular & `saaras:v4` phonetic near-matches** (only when `has_existing_draft=True` and utterance is standalone): `"हो गया"`, `"झालं"`, `"முடிந்தது"`, `"అయిపోయింది"`, `"ಆಯ್ತು"`, `"শেষ"`, `"થઈ ગયું"`, `"ਹੋ ਗਿਆ"`, `"കഴിഞ്ഞു"`, `"ହୋଇଗଲା"`, `"finished"`, `"send"`, `"over"`, and phonetic `"dan"`, `"don"`, `"dun"`, `"dhan"`, `"dann"`, `"दन"`, `"धन"`, `"डन्"`, `"डान"`, `"डॉन"`. Mid-sentence phrases like `"voltage double ho gaya"` never trigger.

#### Live Keyterm Boost
- `TERMINATOR_KEYTERMS = ("done", "I'm done", "all done", "डन", "हो गया", "झालं")`
- Toggling Terminator Mode **ON** pins these to the front of Sarvam's active keyterms (capped at `MAX_KEYTERMS = 50`) via live `config.update` with zero reconnect.
- Preserved across Person 2 sidecar topic updates; removed (restoring `session.base_keyterms`) when toggled **OFF**.

#### Config (`voice_full/config.py`)
| Env Var | Default | Purpose |
|---|---|---|
| `TERMINATOR_MODE_DEFAULT` | `false` | Initial mode on session start |
| `TERMINATOR_MAX_TURN_SECONDS` | `180.0` | Safety cap before auto-commit |
| `TERMINATOR_WARN_BEFORE_SECONDS` | `15.0` | Warning countdown window |
| `TERMINATOR_CONFIRM_S` | `0.0` | Optional confirm delay for attached bare `"done"` (`0.0` = instant) |
| `TERMINATOR_COMMIT_FINAL_WAIT_S` | `0.4` | Max wait for final STT chunk on manual `Space` commit |
| `VAD_MIN_SPEECH_MS` | `120` | Tuned low enough to capture crisp standalone `"Done"` (~200 ms) |

#### RTVI Contract (Terminator Mode)
- **Client → Server actions:**
  - `set_terminator_mode` (`{ enabled: boolean }`)
  - `terminator_commit` (`{}`)
  - `terminator_cancel` (`{}`)
- **Server → Client telemetry fields:**
  - `terminator_mode`: `boolean`
  - `terminator_turn_open`: `boolean`
  - `terminator_draft`: `string`
  - `terminator_remaining_s`: `number | null`
  - `terminator_warning`: `boolean`
  - `wake_event`: `"TERMINATOR_MODE_ON"` | `"TERMINATOR_MODE_OFF"` | `"TERMINATOR_WARNING"` | `"TERMINATOR_COMMITTED"` | `"TERMINATOR_CANCELLED"`

---

### 4. Cross-Feature Interactions

| Interaction | Behavior |
|---|---|
| **Wake Gate + Terminator Mode** | `WakeEngine.idle_expired()` pauses the 60 s auto-sleep timer while `session.terminator_turn_open` is `True`. Saying `"bye edi"` or sending `force_sleep` still sleeps cleanly and clears any open draft. |
| **Voice Lock + Terminator Mode** | `extract_terminator()` runs before `_speaker_allowed()` in Terminator Mode. A short standalone `"Done"` / `"धन"` / `"हो गया"` arriving while a verified draft is already open bypasses short-clip Voice Lock rejection; normal non-terminator chunks remain Voice-Lock protected. |
| **Barge-In + Terminator Mode** | If the student starts speaking while `bot_speaking` is `True`, `TranscriptGuard` immediately fires `broadcast_interruption()` + `on_user_started_speaking()` (sub-300 ms cutoff + `flush_audio`), holds the interrupting question in `terminator_draft`, and reuses that `turn_id` on commit. |
| **Standard Mode (OFF)** | All three features keep Standard Mode untouched: zero buffering, 0 ms added latency, full `normal_strategy` event forwarding. |

---

### 5. Setup & Verification

```bash
# Backend setup (Python 3.11–3.13)
cd voice_full
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python setup_models.py          # downloads wake-word KWS + speaker ERes2Net models + earcons
.venv/bin/python bot.py -t webrtc --port 7861

# Frontend (repo root)
npm install
# in .env.local if backend is on 7861: BOT_PROXY_TARGET=http://localhost:7861
npm run dev                               # http://localhost:5173/#studio  (standalone: http://localhost:7861/edi)

# Tests & build
cd voice_full && .venv/bin/python -m pytest -q
npm run typecheck && npm run build
```

#### Quick Manual Smoke Test
1. **Wake Gate:** Connect with `VITE_AUTO_WAKE=false` → verify `cloud_audio_bytes_sent` stays `0`; say `"Edi"` (or click Wake) → wake chime plays and state switches to `ACTIVE_SESSION`.
2. **Voice Lock:** Click **All Voices** → **Setup / Enroll Voice** → accept consent → record 2 clips → verify **My Voice Only** locks out other voices and **Delete Voiceprint** wipes RAM immediately.
3. **Terminator Mode:** Toggle **Terminator Mode ON** → speak a sentence with long pauses → draft accumulates without cutting off → say `"Done"` (or `"हो गया"` / `"झालं"` / press `Space`) → input stops immediately and Edi answers the full stitched question.

