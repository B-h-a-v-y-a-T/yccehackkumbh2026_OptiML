# `adaptive_learning_path/` — Real-Time Topic Mastery & Adaptive Learning Path

A self-contained wrapper package around `stem_brain/` that adds `< 1 ms` per-turn mastery scoring, three-way rule-based path routing (`remedial` / `standard` / `advanced_skip`), transparent *"Why this step?"* explanations, active card preservation on acknowledgment turns, and enriched lecture notes—with **zero modifications** to `stem_brain/`.

---

## 1. 2-Line Drop-In Usage (Person 1)

Replace `StemSidecarProcessor` (or `StemBrainController`) with the adaptive wrapper:

```python
from adaptive_learning_path import AdaptiveSidecarProcessor

stem_sidecar = AdaptiveSidecarProcessor(stt_service=stt)
# Place `stem_sidecar` right after `stt` in `Pipeline([...])`, identical to StemSidecarProcessor.
```

Or wrap an existing `StemBrainController` standalone:

```python
from adaptive_learning_path import AdaptiveStemController

controller = AdaptiveStemController()
```

### Routing Thresholds & Auto-Personality Adaptation
- **`remedial`** (`mastery_score < 0.40`): Auto-shifts personality to `"analogy"` (unless manually overridden) and prepends `"Step-by-step basic example dikhao"` to `card.follow_ups`.
- **`standard`** (`0.40 <= mastery_score < 0.75`): Balanced `"intuition"` walkthrough.
- **`advanced_skip`** (`mastery_score >= 0.75`): Auto-shifts personality to `"exam_shortcut"` (unless manually overridden) and prepends `"Skip basics -> <next_topic>"` to `card.follow_ups`.

---

## 2. RTVI Event & Card Payloads (Person 3)

### A. `learning_path_update` Event
Emitted over RTVI whenever a topic's mastery score or active route updates:

```json
{
  "type": "learning_path_update",
  "turn_id": 4,
  "topic": "circuits",
  "mastery_score": 0.75,
  "route": "advanced_skip",
  "why": "Mastery reached 75% on circuits -> skipping basics to Exam Shortcuts & edge cases (next: Thevenin & Norton Equivalent Circuits)",
  "next_topic": "Thevenin & Norton Equivalent Circuits"
}
```

### B. `card.learning_path` Badge on `ui_morph`
Every outgoing `ui_morph.card` includes a transparent badge object:

```json
{
  "type": "ui_morph",
  "turn_id": 4,
  "card": {
    "card_type": "formula_card",
    "title": "Kirchhoff's Voltage Law (KVL)",
    "latex": "\\sum V_{loop} = V_{source} - I R_1 - I R_2 = 0",
    "follow_ups": [
      "Skip basics -> Thevenin & Norton Equivalent Circuits",
      "Second term highlight karo",
      "Real-world analogy batao"
    ],
    "learning_path": {
      "route": "advanced_skip",
      "mastery_pct": 75,
      "why": "Mastery reached 75% on circuits -> skipping basics to Exam Shortcuts & edge cases (next: Thevenin & Norton Equivalent Circuits)"
    }
  }
}
```
