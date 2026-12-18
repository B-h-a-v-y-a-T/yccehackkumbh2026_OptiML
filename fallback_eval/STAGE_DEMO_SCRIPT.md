# HackKumbh 2026 (ED-02) — 3-Minute Noisy-Auditorium Stage Demo Script

> **Pre-Flight (T-2 min):** Verify microphone gain, confirm `Cloud` badge is green on HUD, confirm `Active Keyterms` ribbon is visible, and have the 1-switch `Offline` toggle ready in case venue Wi-Fi drops.
>
> **Loud Auditorium Quick-Fix:** If hall/crowd noise spikes above `-22 dBFS`, call `recommend_vad_params(ambient_dbfs)` (`confidence=0.85`, `min_volume=0.80`, `min_words=3`) or switch `OfflineTutorPipeline(noise_profile="auditorium_0db")` to suppress crowd false triggers while keeping barge-in `< 300 ms`.

---

### `0:00 – 0:45` | Topic 1 (`algorithms`): Code-Mixed Query -> `code_highlight` Card
- **Action:** Speak naturally in Hinglish over auditorium ambient noise:
  > *"Dijkstra algorithm mein negative edge weights kyun nahi chalte, aur priority queue kaise help karta hai?"*
- **What Judges See:**
  - `saaras:v4` + dynamic `algorithms` keyterms accurately capture **`Dijkstra`** (zero phonetic drift).
  - Spoken Hinglish explanation starts in `< 900 ms` TTFA.
  - Companion UI morphs to a **`code_highlight`** card showing the greedy relaxation invariant (`dist[v] = min(dist[v], dist[u] + w(u,v)), w >= 0`).

### `0:45 – 1:30` | Topic 2 (`circuits`): Live Keyterm Swap & `formula_card`
- **Action:** Switch topic / ask a Marathi-English circuits question:
  > *"Load resistance badaltana Thevenin equivalent circuit ani Norton theorem kadhi vapraycha?"*
- **What Judges See:**
  - **Active Keyterms Ribbon** swaps live from `algorithms` terms to `circuits` terms (`Kirchhoff`, `Thevenin`, `Norton`, `impedance`, `phasor`, `reactance`).
  - Language detection updates cleanly (`mr-IN` / code-mixed) while preserving **`Thevenin`** and **`Norton`**.
  - Companion UI morphs to a **`formula_card`** (`I_L = V_th / (R_th + R_L)`).

### `1:30 – 2:10` | Deliberate `< 300 ms` Mid-Sentence Barge-In
- **Action:** While the tutor is mid-sentence explaining Thevenin/Norton, interrupt directly into the mic:
  > *"Ruko, pehle Kirchhoff voltage law batao!"*
- **What Judges See:**
  - `SileroVADAnalyzer` triggers `vad.speech_start` -> audio halts in **`< 300 ms`** with **zero stale audio bleed**.
  - Tutor immediately pivots to **`Kirchhoff`** and updates the HUD `barge_in_ms` readout live.

### `2:10 – 3:00` | Judge Telemetry HUD & 1-Switch Offline Failover Check
- **Action:**
  1. Point to the **Judge Telemetry HUD**: highlight live `ttfa_ms` (`p50 < 900 ms`), `barge_in_ms` (`< 300 ms`), `detected_language`, and `0` false triggers despite auditorium noise.
  2. Flip the **1-Switch Offline Toggle** (or simulate Wi-Fi drop): badge flips `Cloud -> Offline`.
  3. Ask: *"Square matrix ka eigenvalue kya represent karta hai?"*
  - **What Judges See:** Local CPU stack (`WhisperSTTService` + `OLLamaLLMService` + `PiperTTSService`) responds with zero cloud calls and logs the exact same JSONL telemetry schema (`mode: "offline"`).
