# STEMina — integrated voice STEM tutor (UI + `voice_full` backend)

A real-time, interruptible Indian vernacular voice STEM tutor. This branch (`integrated`) joins:

| Part | From branch | Where |
|---|---|---|
| React + Vite UI: landing page, Live Studio, morphing STEM cards, telemetry HUD, lecture notes | `Person2&3` | repo root (`src/`) |
| Python voice backend: Pipecat + SmallWebRTC, local "Edi" wake word, Sarvam STT/LLM/TTS, barge-in fence, `stem_brain` (keyterms, visual cards, teaching modes, notes), offline fallback | `voice_full` | `voice_full/` |

```
Browser (STEMina UI, :5173) ──WebRTC audio + RTVI data channel──► voice_full/bot.py (:7860)
        │  POST /api/offer  (Vite proxies /api → :7860)                 │
        ◄── telemetry · flush_audio · keyterms_update · ui_morph · mode_update · lecture_notes
        ──► client-message: force_wake · force_sleep · export_notes · set_mode · follow_up
```

## Quick start

Requirements: **Node 18+** and **Python 3.11–3.13**.

### 1. Backend (`voice_full/`)

```powershell
cd voice_full
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env        # set SARVAM_API_KEY=... (MODE=cloud)
.venv\Scripts\python setup_models.py   # wake-word model (~3 MB) + earcons
.venv\Scripts\python bot.py -t webrtc  # http://localhost:7860  (test page: /edi)
```

No Sarvam key? Run fully on-device instead:

```powershell
.venv\Scripts\python -m pip install -r requirements-offline.txt
.venv\Scripts\python setup_models.py --offline
# set MODE=offline in voice_full\.env, then start bot.py as above
```

(macOS/Linux: `python3 -m venv .venv && source .venv/bin/activate`, then the same commands with `python`.)

### 2. Frontend (repo root)

```powershell
npm install
npm run dev        # http://localhost:5173  → "Start" / http://localhost:5173/#studio
```

The Studio opens in **live** mode, connects to the backend, wakes the tutor, and you can talk (or click a doubt chip). Use the **live / demo** switch in the header to run the scripted demo without any backend. `Ctrl+Shift+D` opens the simulator in demo mode.

### Tests

```powershell
npm run typecheck; npm run build
cd voice_full; .venv\Scripts\python -m pytest -q     # 180 passed, 2 skipped (live Sarvam checks)
```

## How the integration works

| Piece | File | Notes |
|---|---|---|
| Live transport | `src/hooks/useVoiceSession.ts` | Returns the same `VoiceSession` as the mock. Raw `RTCPeerConnection` + `"chat"` data channel (same protocol as `voice_full/test_client.html`). Drives the orb from real mic / tutor-audio analysers. Falls back to **listen-only** if the mic is blocked (chips still work). |
| Telemetry adapter | `src/lib/liveAdapter.ts` | `voice_full` sends full telemetry snapshots; `sessionReducer` expects edges. The adapter diffs snapshots so captions, TTFA/barge-in history and turn ids update exactly once. |
| Barge-in fence | `useVoiceSession.ts` | `flush_audio` mutes tutor `<audio>` at once and marks `BARGE_IN`. It unmutes on `telemetry` with `turn_id >= flushedTurn` and `vad_state === "SILENT"`. Stale `bot-tts-text` is dropped. |
| stem_brain events | `src/hooks/useStemBrainEvents.ts` | `keyterms_update` / `ui_morph` / `mode_update` / `lecture_notes` go through the monotonic `turn_id` guard. Cards are normalised (`highlight_term: null`, missing `follow_ups`, …), and an error boundary keeps a bad card from blanking the Studio. |
| Follow-up chips | UI → `follow_up` client-message → `wake_word_gate.py` → `bot.py on_follow_up` → `TranscriptGuard.inject_text_turn` | A clicked chip or starter becomes a full tutor turn: new `turn_id`, `flush_audio` + barge-in timing if the tutor was speaking, mode commands, visual sidecar card, and an LLM run. |
| Session controls | `src/components/studio/LiveStatusPill.tsx` | Standby/listening status, wake / privacy standby, export notes now, cloud ⇄ offline (on reconnect), end session. |
| Proxy | `vite.config.ts` | `/api` → `BOT_PROXY_TARGET` (default `http://localhost:7860`) for `dev` and `preview`. |

### Configuration

Frontend (`.env.local`, see `.env.example`):

| Var | Default | |
|---|---|---|
| `VITE_VOICE_MODE` | `live` | `demo` starts in the scripted mock |
| `VITE_BOT_URL` | *(empty → proxy)* | Backend origin if UI and bot are hosted apart |
| `BOT_PROXY_TARGET` | `http://localhost:7860` | Dev/preview proxy target |
| `VITE_AUTO_WAKE` | `false` | The tutor starts only when the student says "Edi"; `true` opens the privacy gate on connect |

Backend: `voice_full/.env` (see `voice_full/.env.example` and `voice_full/config.py`).

More detail: `integration_readme.md` (UI contract) and `voice_full/integration_readme.md` (backend pipeline and events).

## Benchmarks
The landing page metrics in `src/data/benchmarks.ts` are placeholders. After real sessions, run `python scripts/latency_suite.py report` in `voice_full/` and copy the numbers from `EVAL_REPORT.md`.
