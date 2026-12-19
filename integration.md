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
│     → SarvamLiveKeytermSTTService (saaras:v4, codemix, live keyterms)   │
│     → TranscriptGuard (noise/wake filter, Voice Lock, lang, sidecar)    │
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
