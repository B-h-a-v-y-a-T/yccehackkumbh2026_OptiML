# `stem_brain/` Integration Guide (Person 1 & Person 3)

## 1. For Person 1 (`agent.py` Pipecat Pipeline)

Add these 4 lines to wire the STEM brain, initial 50-term keyterm pack, system prompt, and non-blocking UI sidecar into `Pipeline([...])`:

```python
from stem_brain.pipecat_adapter import StemSidecarProcessor, create_stem_tutor_llm_settings, get_initial_keyterms

stt = SarvamRealtimeSTTService(..., keyterms=get_initial_keyterms())
llm = SarvamLLMService(..., system_instruction=create_stem_tutor_llm_settings())
stem_sidecar = StemSidecarProcessor(stt_service=stt)
# Place `stem_sidecar` right after `stt` (before `context_aggregator.user()`) in `Pipeline([...])`.
```

- **Zero TTFA Impact:** `StemSidecarProcessor` forwards `TranscriptionFrame` downstream immediately (`< 5 ms`) and runs `VisualSidecar` asynchronously.
- **Dynamic Keyterms:** On domain shifts, `stem_sidecar` updates `stt._keyterms` and schedules a non-blocking reconnect only at idle turn boundaries.
- **Barge-In:** `UserStartedSpeakingFrame` increments `turn_id` and cancels any in-flight sidecar task before forwarding the frame.

---

## 2. For Person 3 (React Frontend & RTVI Listener)

Listen for `server-message` events from `@pipecat-ai/client-js` / `@pipecat-ai/client-react`.

### `turn_id` Filtering Rule (Barge-In Safety)
Maintain `latestTurnIdRef.current = 0` in React state/ref:
1. On every incoming `keyterms_update` or `ui_morph` payload, if `payload.turn_id < latestTurnIdRef.current`, **ignore it**.
2. Otherwise set `latestTurnIdRef.current = payload.turn_id` and apply the update.
3. On local VAD `userStartedSpeaking` / barge-in, optionally clear any pending spinner without wiping `currentCard`.

### Event Payloads

#### A. `keyterms_update` (Active STEM Keyterms Ribbon)
```json
{
  "type": "keyterms_update",
  "turn_id": 1,
  "topic": "algorithms",
  "keyterms": ["Dijkstra", "priority queue", "min-heap", "..."]
}
```

#### B. `ui_morph` (3 Locked Morphing Card Schemas)

1. **`formula_card`**
```json
{
  "type": "ui_morph",
  "turn_id": 3,
  "card": {
    "card_type": "formula_card",
    "title": "Kirchhoff's Voltage Law (KVL)",
    "latex": "\\sum V_{loop} = V_{source} - I R_1 - I R_2 = 0",
    "highlight_term": "V_{source}",
    "note": "Sum of all voltage rises and drops around a closed loop equals zero."
  }
}
```

2. **`code_highlight`**
```json
{
  "type": "ui_morph",
  "turn_id": 2,
  "card": {
    "card_type": "code_highlight",
    "title": "Dijkstra's Shortest Path (Min-Heap)",
    "language": "python",
    "code": ["pq = [(0, src)]", "while pq:", "..."],
    "highlight_lines": [4]
  }
}
```

3. **`mini_plot`**
```json
{
  "type": "ui_morph",
  "turn_id": 5,
  "card": {
    "card_type": "mini_plot",
    "title": "Time Complexity: O(n log n) vs O(n^2)",
    "plot_kind": "bigo_comparison",
    "series": [{ "name": "O(n log n)", "points": [{ "x": 2, "y": 2.0 }] }],
    "x_label": "Input Size (n)",
    "y_label": "Operations",
    "params": { "max_n": 16 }
  }
}
```

#### Optional Fields on Every `ui_morph.card`
Every card now includes two backwards-compatible fields:
- `"follow_ups": string[]` — 2–3 clickable/voice-triggerable Hinglish/English follow-up chips.
- `"misconception_alert": { "claimed": string, "correction": string } | null` — Populated when a conceptual mistake is intercepted.

#### C. `mode_update` (Teaching Personality & Socratic Toggle)
```json
{
  "type": "mode_update",
  "turn_id": 4,
  "personality": "analogy",
  "socratic": true
}
```
Supported `personality` values: `"intuition"`, `"analogy"`, `"exam_shortcut"`, `"beginner"`, `"professor"`.

#### D. `lecture_notes` (Triggered by `"export notes"` / `"notes bana do"`)
```json
{
  "type": "lecture_notes",
  "turn_id": 6,
  "markdown": "# STEM Voice Session Notes\n..."
}
```
