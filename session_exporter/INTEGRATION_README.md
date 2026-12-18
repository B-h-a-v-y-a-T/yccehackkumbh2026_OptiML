# Session Exporter Integration Guide

Standalone backend service and SDK for summarizing voice STEM tutoring sessions and exporting universally playable `.mp4` recordings + LaTeX-rendered `.pdf` study guides—with **zero external system binary installs** (`ffmpeg`, `TeXLive`, `GTK` not required).

---

## Quick Start

```bash
pip install -r requirements.txt

# Run the self-contained demo (writes exports/demo_projectile_001/)
python -m session_exporter.demo_generate

# Run full verification suite
pytest -v session_exporter/test_exporter.py
```

---

## 1. Person 1 — Pipecat Voice Pipeline (`VoicePipelineTap` + `create_pipecat_processor`)

Adds **0 ms** to live voice latency: incoming frames and events are pushed into an in-memory `queue.SimpleQueue` via `put_nowait`, drained asynchronously in the background, and finalized when the call ends. Works natively inside Pipecat `Pipeline([...])` and also falls back cleanly via duck-typing when `pipecat-ai` is not installed.

```python
from session_exporter import (
    SessionExporter,
    VoicePipelineTap,
    create_pipecat_processor,
)

exporter = SessionExporter(export_dir="exports")
tap = VoicePipelineTap(
    exporter,
    session_id="call_42",
    title="Hinglish Calculus Doubt Session",
    subject="Mathematics",
    languages=["Hinglish", "English"],
)

# Attach inside a Pipecat Pipeline (non-blocking O(1) frame tap):
tap_processor = create_pipecat_processor(tap, name="SessionExporterTap")
# pipeline = Pipeline([transport.input(), stt, tap_processor, llm, tts, transport.output()])

await tap.start()

# When the call finishes:
bundle = await tap.afinalize()
print(bundle.mp4_path, bundle.pdf_path)
```

---

## 2. Person 2 — `stem_brain` / `adaptive_learning_path` Compatibility

`VisualCard` natively accepts `stem_brain` `ui_morph` payloads—including `card_type="formula_card"`, `card_type="code_highlight"`, `misconception_alert`, `learning_path`, and `follow_ups`—without manual mapping.

```python
from session_exporter import (
    AudioChunk,
    SessionData,
    SessionExporter,
    TranscriptTurn,
    VisualCard,
)

exporter = SessionExporter(export_dir="exports")

session = SessionData(
    session_id="sess_stem_brain_01",
    title="Dijkstra & Calculus Revision",
    subject="STEM",
    languages=["Hinglish", "English"],
    turns=[
        TranscriptTurn(
            speaker="student",
            timestamp_sec=0.5,
            text="Sir, derivative aur integral ka difference samjhao.",
        ),
        TranscriptTurn(
            speaker="tutor",
            timestamp_sec=2.0,
            text="Derivative measures instantaneous rate of change while integral accumulates area.",
        ),
    ],
    visual_cards=[
        VisualCard(
            card_type="formula_card",
            title="Derivative vs Integral",
            timestamp_sec=3.0,
            latex=r"\frac{d}{dx}(x^2) = 2x \quad \text{vs.} \quad \int x^2\,dx = \frac{x^3}{3} + C",
            misconception_alert="Forgetting the constant of integration + C.",
            learning_path={
                "route": "remedial",
                "mastery_pct": 30,
                "why": "Needs practice on indefinite integrals.",
            },
            follow_ups=["Evaluate the integral of 3x^2 + 1 with + C."],
        ),
        VisualCard(
            card_type="code_highlight",
            title="Dijkstra Shortest Path",
            timestamp_sec=5.0,
            language="python",
            code="import heapq\ndef dijkstra(g, src):\n    dist = {src: 0}\n    pq = [(0, src)]\n    return dist",
            highlight_lines=[1, 4],
            follow_ups=["What happens with negative edge weights?"],
        ),
    ],
    audio_chunks=[
        # Mixes 16 kHz student mic + 24 kHz tutor TTS automatically to 24 kHz mono
        AudioChunk(speaker="student", timestamp_sec=0.5, sample_rate=16000, data=b"..."),
        AudioChunk(speaker="tutor", timestamp_sec=2.0, sample_rate=24000, data=b"..."),
    ],
)

# Or push cards live onto an active tap:
# tap.on_visual_card(VisualCard(card_type="formula_card", ...))

bundle = exporter.export(session)
print(bundle.mp4_path, bundle.pdf_path)
```

For async backends (`await exporter.aexport(session)`), MP4 and PDF generation run concurrently in worker threads.

---

## 3. Person 3 — React Frontend (`api.py` REST Microservice)

Start the CORS-enabled FastAPI microservice:

```bash
uvicorn session_exporter.api:app --host 0.0.0.0 --port 8010
```

### Live Endpoints
- `POST /sessions` — create or register a session (`session_id`, `title`, `subject`, `languages`)
- `POST /sessions/{session_id}/turns` — append a `TranscriptTurn`
- `POST /sessions/{session_id}/cards` — append a `VisualCard` (supports `formula_card`, `code_highlight`, `formula`, `code`, `plot`, `concept`)
- `POST /sessions/{session_id}/audio` — append a timestamped `AudioChunk` (base64-encoded PCM or WAV bytes in `data`)
- `POST /sessions/{session_id}/export` — trigger concurrent `.mp4` + `.pdf` generation and return download URLs
- `GET /sessions/{session_id}/summary` — fetch structured JSON summary (or Markdown via `?format=markdown`)
- `GET /sessions/{session_id}/download/mp4` — stream/download `video/mp4`
- `GET /sessions/{session_id}/download/pdf` — stream/download `application/pdf`

```ts
const BASE = "http://localhost:8010";

await fetch(`${BASE}/sessions`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    session_id: "web_001",
    title: "Binary Search & Complexity",
    subject: "Computer Science",
    languages: ["Hinglish", "English"],
  }),
});

await fetch(`${BASE}/sessions/web_001/turns`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    speaker: "student",
    text: "Binary search O(log n) kyun hota hai?",
    timestamp_sec: 0.5,
  }),
});

await fetch(`${BASE}/sessions/web_001/cards`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    card_type: "formula_card",
    title: "Binary Search Recurrence",
    latex: "T(n) = T(n/2) + O(1)",
  }),
});

const exp = await fetch(`${BASE}/sessions/web_001/export`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ include_mp4: true, include_pdf: true }),
}).then((r) => r.json());

// Ready to download or bind directly to <video src={...} /> / <a href={...} />:
const mp4Url = `${BASE}${exp.mp4_download_url}`; // /sessions/web_001/download/mp4
const pdfUrl = `${BASE}${exp.pdf_download_url}`; // /sessions/web_001/download/pdf
```

---

## 4. Optional LLM Summary Polish

By default, `SessionSummarizer` runs a **deterministic local engine** (`< 50 ms`, zero network dependencies). To enable optional LLM polishing with automatic fallback to deterministic mode on error/timeout:

```powershell
$env:LLM_API_KEY="your_api_key"
$env:LLM_BASE_URL="https://api.sarvam.ai/v1"   # or https://api.openai.com/v1
$env:LLM_MODEL="sarvam-m"                      # or gpt-4o-mini
```

Or pass a custom sync/async `llm_enhancer(session, draft_summary)` callback directly to `exporter.export(session, llm_enhancer=...)`.
