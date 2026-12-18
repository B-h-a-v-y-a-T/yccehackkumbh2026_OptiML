# STEMina UI — Integration Guide (`Person2&3`)

Frontend React + Vite + Tailwind app for **STEMina** (`src/`), combining the Landing Page, Live Studio whiteboard (`CompanionCanvas`), WebGL/ring voice orb (`VaniVoiceOrb`), Judge Telemetry HUD (`TelemetryHUD`), Teaching Mode pills, and Session Notes drawer.

Out of the box, the Studio runs completely standalone in **Demo Mode** via `useMockVoiceSession()`. **Person 2's `stem_brain/` RTVI listener is already wired** in `src/hooks/useStemBrainEvents.ts`.

---

## 1. Quick Start & Verification

```bash
npm install
npm run dev        # http://localhost:5173 (Studio: http://localhost:5173/#studio)
npm run typecheck  # tsc -b --noEmit
npm run build      # tsc -b && vite build
```

- **Interactive Demo Simulator:** press `Ctrl + Shift + D` inside `#studio` to open `SimulatorBar` and trigger `keyterms_update`, `ui_morph` (`code_highlight`, `formula_card`, `mini_plot`), `mode_update`, `lecture_notes`, stale-turn guard tests, `< 300 ms` barge-in, and noisy-room recovery.
- **Judge Telemetry:** click **Telemetry** in the Studio header to inspect live `VAD State`, `TTFA`, `Barge-in cutoff`, `Detected language`, `Dynamic keyterms` (`50`-term budget), and the turn-stamped feed (`DROP` badge on stale events).

---

## 2. What Is Already Wired (Person 2 `stem_brain/` Contract)

`@pipecat-ai/client-js` and `@pipecat-ai/client-react` are installed in `package.json`, and `src/hooks/useStemBrainEvents.ts` already implements the client side of Person 2's contract:

- **Single handler:** `handleStemBrainMessage(payload)` (accepts a parsed object or JSON string via `parseStemBrainMessage`).
- **Live RTVI subscriptions:** when mounted inside `<PipecatClientProvider>`, `useStemBrainEvents` automatically listens to:
  - `RTVIEvent.ServerMessage` → `handleStemBrainMessage`
  - `RTVIEvent.UserStartedSpeaking` → clears `cardLoading` spinner without wiping the visible card
  - `RTVIEvent.UserStoppedSpeaking` → sets `cardLoading = true` (auto-clears after 10 s if no visual arrives)
  - Without a `<PipecatClientProvider>`, these hooks are safe no-ops so Demo Mode works with zero backend.
- **Monotonic `turn_id` guard (Barge-In Safety):** for `keyterms_update` and `ui_morph`, any payload with `msg.turn_id < latestTurnIdRef.current` is dropped, logged to `TelemetryHUD` as `DROP`, and surfaced via a warning toast (`NoticeToast`).
- **Interactive follow-up chips:** clicking a chip in `CardView` calls `stem.chooseFollowUp(text)`. When `client.connected` is true, it emits:
  ```ts
  client.sendClientMessage('follow_up', { text, turn_id: latestTurnIdRef.current });
  ```
  Otherwise it prompts the student to say it aloud.

### Supported Person 2 Server Payloads (`src/types/rtvi.ts`)

| `type` | Required Fields | Rendered In |
|---|---|---|
| `keyterms_update` | `turn_id`, `topic`, `keyterms: string[]` | `KeytermRibbon` + `TelemetryHUD` |
| `ui_morph` (`formula_card`) | `turn_id`, `card: { card_type, title, latex, highlight_term, note, follow_ups?, misconception_alert? }` | `FormulaCardView` (KaTeX spotlight + misconception banner + follow-up chips) |
| `ui_morph` (`code_highlight`) | `turn_id`, `card: { card_type, title, language, code: string[], highlight_lines: number[], follow_ups?, misconception_alert? }` | `CodeHighlightView` |
| `ui_morph` (`mini_plot`) | `turn_id`, `card: { card_type, title, plot_kind, series: [{ name, points: [{ x, y }] }], x_label, y_label, params?, follow_ups?, misconception_alert? }` | `MiniPlotView` (Recharts) |
| `mode_update` | `turn_id`, `personality` (`"intuition" \| "analogy" \| "exam_shortcut" \| "beginner" \| "professor"`), `socratic: boolean` | `TeachingModePills` |
| `lecture_notes` | `turn_id`, `markdown: string` | `LectureNotesDrawer` (auto-opens on new notes, Copy Markdown + `.md` download) |

> **Note:** `recovery_prompt` in `src/types/rtvi.ts` is a UI-only card used by the local mock demo for noisy-room disambiguation.

---

## 3. Wiring Person 1 (`voice_full` Backend) to This UI

`src/components/studio/StudioPage.tsx` reads **only** the `VoiceSession` interface returned by `useMockVoiceSession()` (line 77). To go live against `voice_full` (`python bot.py -t webrtc` on port `7860`):

### Step A — Create `src/hooks/useVoiceSession.ts`
Return the exact `VoiceSession` shape defined in `src/hooks/useMockVoiceSession.ts`:
- `state: SessionState` (from `sessionReducer` + `stem.state`)
- `stem: StemBrainEvents` (from `useStemBrainEvents({ onLog: (e) => dispatch({ kind: 'stem_log', ...e }) })`)
- `levelRef: MutableRefObject<number>` (0..1 amplitude driven from a WebAudio `AnalyserNode`, or pass `micAnalyser` directly to `<VaniVoiceOrb />`)
- `muted`, `keytermsEnabled`, `noiseFloorDb`, `micDevices`, `selectedMicId`, `controls`, `simulator`

### Step B — WebRTC + RTVI Signaling (`voice_full` Backend)
`voice_full` exposes SmallWebRTC signaling and RTVI data-channel messages:
- **SDP Offer/Answer:** `POST http://localhost:7860/api/offer` with `{ sdp, type: "offer" }`.
- **Data channel:** ordered `"chat"` channel; send `{ label: "rtvi-ai", type: "client-ready", ... }` on open (or mount `<PipecatClientProvider>` with `@pipecat-ai/small-webrtc-transport`).
- **Incoming `server-message` wrapper:** `{ label: "rtvi-ai", type: "server-message", data: ev }`.

### Step C — Exact Payload Adapter (`voice_full/core/events.py` → `src/types/rtvi.ts`)
Person 2 events (`keyterms_update`, `ui_morph`, `mode_update`, `lecture_notes`) already match `useStemBrainEvents.ts` 1:1 (extra fields like `ts_ms` are safely ignored).

Map Person 1's `telemetry` and `flush_audio` events into `sessionReducer` before calling `dispatch({ kind: 'server', msg })`:

| `voice_full` event / field | UI target (`CoreServerMessage`) | Notes |
|---|---|---|
| `telemetry.vad_state` | `telemetry.vad` | `'IDLE' \| 'SPEAKING' \| 'SILENT' \| 'BARGE_IN'` |
| `telemetry.detected_language` | `telemetry.language` | e.g. `"hi-IN / en-IN"` |
| `telemetry.ttfa_ms`, `barge_in_ms`, `partial_transcript`, `final_transcript` | Same names in `TelemetryMessage` | Pass straight through |
| `flush_audio` (`{ type: 'flush_audio', turn_id, ts_ms }`) | Mute bot `<audio>` immediately (`< 50 ms`) & dispatch `{ type: 'telemetry', turn_id, vad: 'BARGE_IN' }` | Unmute bot `<audio>` once `telemetry` arrives with `turn_id >= flushedTurn` and `vad_state === 'SILENT'` |
| `bot-started-speaking`, `bot-tts-text`, `bot-stopped-speaking` | `RtviBotEvent` | Attach `turn_id` from the active turn if the RTVI event omits it so `sessionReducer` staleness checks work |

### Step D — Client → Server Actions (`client-message`)
- **UI → `voice_full`:**
  - `force_wake`, `force_sleep`, `export_notes`, `set_mode` (`{ mode: 'cloud' | 'offline' }`) can be sent via `client.sendClientMessage(action, { action, ...extra })`.
- **`follow_up` chip clicks (`useStemBrainEvents.ts` → `voice_full/bot.py`):**
  - The UI emits `client.sendClientMessage('follow_up', { text, turn_id })`.
  - In `voice_full/bot.py`, handle `msg.type == "follow_up"` inside `@worker.rtvi.event_handler("on_client_message")` if you want chip clicks to enqueue `msg.data["text"]` as a user turn automatically.

### Step E — Swap the One Hook Call in `StudioPage.tsx`
In `src/components/studio/StudioPage.tsx`:
```tsx
// Switch between mock and live via env flag or direct replacement:
const session = import.meta.env.VITE_LIVE_VOICE === 'true' ? useVoiceSession() : useMockVoiceSession();
```
*(Remember to wrap the Studio or `<App />` in `<PipecatClientProvider>` if using `@pipecat-ai/client-react` transport hooks.)*

---

## 4. Optional Sibling Module Integration

- **Session Exporter (`session_summary` branch → `session_exporter/api.py`, port `8010`):**
  - REST endpoints: `POST /sessions`, `POST /sessions/{id}/turns`, `POST /sessions/{id}/cards`, `POST /sessions/{id}/audio`, `POST /sessions/{id}/export`, `GET /sessions/{id}/summary`, `GET /sessions/{id}/download/mp4`, `GET /sessions/{id}/download/pdf`.
  - `VisualCard` already accepts `formula_card` and `code_highlight` payloads (`title`, `latex`, `language`, `code`, `highlight_lines`, `follow_ups`). Note that if sending UI `misconception_alert` (`{ claimed, correction }`) to `session_exporter`, format it as a string if `VisualCard.misconception_alert` expects `str`.
- **Adaptive Learning Path (`learning_path` branch):**
  - Emits `learning_path_update` events and adds `card.learning_path` (`{ route, mastery_pct, why }`) on `ui_morph.card`. Add `'learning_path_update'` to `src/types/rtvi.ts` and render `card.learning_path` in `CardView.tsx` if wiring adaptive mastery badges.
- **Benchmarks (`person-4` branch → `fallback_eval`):**
  - Landing page metrics in `src/data/benchmarks.ts` (`BENCHMARKS` and `EVAL_SOURCE`) are placeholders—replace them with measured values from `EVAL_REPORT.md` after running evaluation.

---

## 5. Key Frontend Files Reference

| File | Responsibility |
|---|---|
| `src/types/rtvi.ts` | Wire types for `stem_brain`, `telemetry`, `recovery_prompt`, and `bot-*` events |
| `src/hooks/useStemBrainEvents.ts` | Live RTVI listener + `turn_id` guard + `mode_update` + `lecture_notes` + `follow_up` sender |
| `src/hooks/useMockVoiceSession.ts` | Mock `VoiceSession` transport (the seam to mirror in `useVoiceSession.ts`) |
| `src/lib/sessionReducer.ts` | Pure state machine for VAD, orb state, captions, TTFA/barge-in percentiles, and feed log |
| `src/components/studio/StudioPage.tsx` | Live Studio layout, `NoticeToast`, `LectureNotesDrawer`, and `SimulatorBar` (`Ctrl+Shift+D`) |
| `src/components/studio/CompanionCanvas.tsx` | Cross-morphing whiteboard container + loading indicator |
| `src/components/cards/CardView.tsx` | Dispatches `formula_card`, `code_highlight`, `mini_plot`, `recovery_prompt` + misconception banner + follow-up chips |
| `src/components/voice/VaniVoiceOrb.tsx` | `IDLE` / `LISTENING` / `PROCESSING` / `SPEAKING` / `BARGE_IN` voice orb adapter |
| `src/data/benchmarks.ts` | Landing page TTFA / barge-in / STEM recall metrics (`EVAL_REPORT.md`) |
