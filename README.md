# VaniSTEM — UI-only frontend

A real-time, interruptible Indian vernacular voice STEM tutor: landing page + Live Studio. No backend or API keys needed. Everything live runs on a mock transport.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build
```

## Architecture

| Layer | File | Role |
|---|---|---|
| Wire contract | `src/types/rtvi.ts` | `telemetry`, `keyterms_update`, `ui_morph` + 4 card types, plus the standard RTVI `bot-*` speaking events |
| State machine | `src/lib/sessionReducer.ts` | Pure reducer: `ServerMessage` → `SessionState`. Enforces **turn_id staleness**: a barge-in advances `turnId`, and any later `ui_morph` / `keyterms_update` / `bot-*` carrying an older `turn_id` is dropped and logged as `DROP` in the HUD |
| Transport (mock) | `src/hooks/useMockVoiceSession.ts` | Plays scripted timelines that emit contract messages into the reducer, plus the simulated audio level for the orb |
| UI | `src/components/**` | Reads `SessionState` only and never talks to the transport |

### Swapping in a real backend
1. Write `useVoiceSession()` that returns the same `VoiceSession` interface.
2. In your Pipecat/RTVI client's server-message and bot-event callbacks, call `dispatch({ kind: 'server', msg })`.
3. Drive `levelRef.current` from a WebAudio `AnalyserNode`.
4. Change the one hook call in `src/components/studio/StudioPage.tsx`.

## Voice orb animation
The orb (listening ring + WebGL speaking sphere) is ported from [B-h-a-v-y-a-T/yccehackkumbh2026_OptiML](https://github.com/B-h-a-v-y-a-T/yccehackkumbh2026_OptiML) (`main`, commit `2e094c6`) and lives in `src/components/voice/`. `VaniVoiceOrb` maps session states onto it: IDLE / LISTENING / PROCESSING (waiting for first audio) → `voice-ring`, SPEAKING → sphere (brand `vani` palette), BARGE_IN → rose-tinted ring snap. In the Studio, **Use my mic** lets the ring react to your real microphone (audio stays in the browser; the turns are still scripted by the mock).

## Studio shortcuts
- **Ctrl + Shift + D**: toggle the UI Demo Simulator bar.
- **Watch Interactive Demo** on the landing page autoplays DSA turn → barge-in → circuits → noisy-room recovery.
- Turn **Keyterms OFF** in the HUD and rerun a turn to see raw ASR, for example "dike stra" in place of "Dijkstra".

## Benchmarks
The landing page metrics are placeholders in `src/data/benchmarks.ts`. Update them from `EVAL_REPORT.md`.
