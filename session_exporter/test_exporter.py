"""Comprehensive pytest suite for session_exporter SDK, tap, exporters, and FastAPI server."""

from __future__ import annotations

import asyncio
import base64
import io
import time
import wave
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from session_exporter import (
    PIPECAT_AVAILABLE,
    AudioChunk,
    MasteryScore,
    MisconceptionRecord,
    MP4Exporter,
    PDFExporter,
    SessionData,
    SessionExporter,
    TranscriptTurn,
    VisualCard,
    VoicePipelineTap,
    mix_audio_timeline,
    render_latex_to_png,
    sanitize_latex_for_mathtext,
)
from session_exporter.api import create_app
from session_exporter.summarizer import SessionSummarizer


def _tone_pcm(duration_sec: float, rate: int, freq: float = 260.0, amp: float = 0.4) -> bytes:
    n = int(round(duration_sec * rate))
    t = np.linspace(0.0, duration_sec, n, endpoint=False)
    samples = (np.sin(2.0 * np.pi * freq * t) * amp * 32767.0).astype("<i2")
    return samples.tobytes()


def _wav_bytes(pcm: bytes, rate: int, channels: int = 1) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        wf.writeframes(pcm)
    return buf.getvalue()


def _sample_session(session_id: str = "test_sess_01") -> SessionData:
    return SessionData(
        session_id=session_id,
        title="Ohm's Law & RC Circuits <Intro>",
        subject="Physics",
        languages=["Hinglish", "English"],
        topics=["Ohm's Law", "RC Time Constant"],
        stem_terms=["Ohm's Law", "Time Constant", "Kirchhoff"],
        turns=[
            TranscriptTurn(
                turn_id="t1",
                speaker="student",
                timestamp_sec=0.2,
                text="Sir, V = IR mein resistance constant rehta hai kya?",
                topic="Ohm's Law",
            ),
            TranscriptTurn(
                turn_id="t2",
                speaker="tutor",
                timestamp_sec=2.0,
                text="Draft incomplete answer",
                topic="Ohm's Law",
            ),
            TranscriptTurn(
                turn_id="t2",  # Supersedes earlier t2
                speaker="tutor",
                timestamp_sec=2.5,
                text="Ohmic conductors mein R constant rehta hai at constant temperature. Formula $$V = I R$$ lagta hai.",
                topic="Ohm's Law",
            ),
            TranscriptTurn(
                turn_id="t3_noise",
                speaker="student",
                timestamp_sec=4.0,
                text="haan ok",
                interrupted=True,
                topic="Ohm's Law",
            ),
            TranscriptTurn(
                turn_id="t4_superseded",
                speaker="tutor",
                timestamp_sec=4.5,
                text="Earlier superseded explanation that should not appear",
                superseded_by="t5",
                topic="RC Time Constant",
            ),
            TranscriptTurn(
                turn_id="t5",
                speaker="tutor",
                timestamp_sec=5.0,
                text="RC circuit mein capacitor 63.2% charge hota hai in one time constant tau = R * C.",
                topic="RC Time Constant",
            ),
        ],
        visual_cards=[
            VisualCard(
                card_id="c1",
                card_type="formula",
                title="RC Time Constant",
                timestamp_sec=5.2,
                topic="RC Time Constant",
                latex=r"\displaystyle \tau = R \cdot C \quad \text{seconds}",
                variables=["tau", "R", "C"],
                highlight_variable="tau",
                intuition="Time required to reach 63.2% of final steady-state voltage.",
            ),
            VisualCard(
                card_id="c2",
                card_type="code",
                title="RC Charging Curve Step",
                timestamp_sec=6.0,
                topic="RC Time Constant",
                language="python",
                highlight_lines=[2],
                code="if dt > 0 & (r * c) > 0:\n    v_next = v_cap + (v_in - v_cap) * (dt / (r * c))\nreturn v_next",
            ),
        ],
        misconceptions=[
            MisconceptionRecord(
                topic="Ohm's Law",
                initial_assumption="V = IR implies resistance always increases when voltage increases.",
                correct_concept="For ohmic materials at fixed temperature, R is constant and current I scales linearly with V.",
            )
        ],
        mastery_scores=[
            MasteryScore(topic="Ohm's Law", score=0.9),
            MasteryScore(topic="RC Time Constant", score=65),  # tests 0-100 normalization
        ],
        audio_chunks=[
            AudioChunk(
                speaker="student",
                timestamp_sec=0.2,
                sample_rate=16000,
                data=_tone_pcm(1.5, 16000, freq=220.0, amp=0.6),
            ),
            AudioChunk(
                speaker="tutor",
                timestamp_sec=1.2,  # 0.5s overlap with student audio
                sample_rate=24000,
                data=_tone_pcm(1.8, 24000, freq=340.0, amp=0.6),
            ),
            AudioChunk(
                speaker="tutor",
                timestamp_sec=3.2,
                sample_rate=24000,
                audio_format="wav",
                data=_wav_bytes(_tone_pcm(1.0, 24000, freq=400.0, amp=0.5), 24000),
            ),
        ],
    )


def test_summarizer_cleanup_and_determinism() -> None:
    session = _sample_session()
    summarizer = SessionSummarizer()

    t0 = time.perf_counter()
    summary = summarizer.summarize(session)
    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    assert elapsed_ms < 500.0
    assert summary.summarizer_mode == "deterministic"
    assert summary.stats["superseded_turns_removed"] == 2
    assert summary.stats["interrupted_turns_filtered"] == 1

    highlight_texts = " ".join(h.text for h in summary.conversation_highlights)
    assert "Draft incomplete answer" not in highlight_texts
    assert "Earlier superseded explanation" not in highlight_texts
    assert "haan ok" not in highlight_texts
    assert "Ohmic conductors" in highlight_texts

    # Deduplicated formulas: card formula + inline $$V = I R$$
    assert len(summary.formula_sheet) == 2
    assert summary.mastery_progress[1].score == pytest.approx(0.65)
    assert summary.mastery_progress[1].resolved_status() == "Developing"
    assert "## Formulae Sheet" in summary.markdown


def test_summarizer_llm_hooks_and_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    session = _sample_session()

    async def async_enhancer(_sess, base):
        return {"executive_summary": "Polished async summary."}

    summarizer = SessionSummarizer()
    enhanced = asyncio.run(summarizer.asummarize(session, llm_enhancer=async_enhancer))
    assert enhanced.summarizer_mode == "llm_enhanced"
    assert enhanced.executive_summary == "Polished async summary."

    def failing_enhancer(_sess, _base):
        raise RuntimeError("LLM unavailable")

    fallback = summarizer.summarize(session, llm_enhancer=failing_enhancer)
    assert fallback.summarizer_mode == "deterministic"

    # Bad endpoint timeout/connection error should safely fall back
    monkeypatch.setenv("LLM_API_KEY", "sk-test-fake")
    monkeypatch.setenv("LLM_BASE_URL", "http://127.0.0.1:1/v1")
    net_fallback = SessionSummarizer(timeout_sec=0.2).summarize(session)
    assert net_fallback.summarizer_mode == "deterministic"


def test_audio_timeline_mixing_and_mp4_export(tmp_path: Path) -> None:
    session = _sample_session()
    # Add a stereo chunk too to verify channel downmix
    stereo_pcm = np.column_stack(
        [
            np.frombuffer(_tone_pcm(0.5, 16000, freq=500.0, amp=0.5), dtype="<i2"),
            np.frombuffer(_tone_pcm(0.5, 16000, freq=500.0, amp=0.5), dtype="<i2"),
        ]
    ).tobytes()
    session.audio_chunks.append(
        AudioChunk(speaker="student", timestamp_sec=4.3, sample_rate=16000, channels=2, data=stereo_pcm)
    )

    pcm_s16, dur = mix_audio_timeline(session.audio_chunks)
    assert dur >= 4.7
    assert pcm_s16.dtype == np.dtype("<i2")
    # Overlapping 0.6 + 0.6 amplitudes must never wrap/clip beyond int16 bounds
    assert int(np.max(np.abs(pcm_s16))) <= 32767

    summary = SessionSummarizer().summarize(session)
    mp4_path, exported_dur = MP4Exporter().export(session, summary, tmp_path / "out.mp4")
    assert mp4_path.exists()
    assert mp4_path.stat().st_size > 4000
    assert exported_dur >= 4.7
    # Standard ISO BMFF MP4 signature contains 'ftyp' in bytes 4..8
    header = mp4_path.read_bytes()[:16]
    assert b"ftyp" in header


def test_mp4_export_without_audio(tmp_path: Path) -> None:
    session = _sample_session()
    session.audio_chunks.clear()
    summary = SessionSummarizer().summarize(session)
    mp4_path, dur = MP4Exporter().export(session, summary, tmp_path / "silent.mp4")
    assert mp4_path.exists()
    assert dur >= 1.0
    assert b"ftyp" in mp4_path.read_bytes()[:16]


def test_latex_sanitizer_and_pdf_export(tmp_path: Path) -> None:
    sanitized = sanitize_latex_for_mathtext(r"$$\displaystyle \text{Power } P = I^2 R$$")
    assert r"\text" not in sanitized
    assert r"\displaystyle" not in sanitized
    assert r"\mathrm{Power }" in sanitized

    png = render_latex_to_png(r"\displaystyle \text{KE} = \frac{1}{2} m v^2")
    assert png is not None and png.startswith(b"\x89PNG")

    # Exotic unsupported command returns None instead of throwing
    assert render_latex_to_png(r"\begin{exoticmatrix} a & b \end{exoticmatrix}") is None

    session = _sample_session()
    session.visual_cards.append(
        VisualCard(
            card_type="formula",
            title="Fallback Formula",
            latex=r"\begin{cases} x & x>0 \\ 0 & x\leq 0 \end{cases}",
            intuition="Tests graceful monospace fallback in PDF.",
        )
    )
    summary = SessionSummarizer().summarize(session)
    pdf_path = PDFExporter().export(session, summary, tmp_path / "notes.pdf")
    assert pdf_path.exists()
    assert pdf_path.stat().st_size > 3000
    assert pdf_path.read_bytes()[:5] == b"%PDF-"


def test_pipeline_tap_standalone_duck_typed(tmp_path: Path) -> None:
    @dataclass
    class InputAudioRawFrame:
        audio: bytes
        sample_rate: int = 16000
        num_channels: int = 1

    @dataclass
    class TTSAudioRawFrame:
        audio: bytes
        sample_rate: int = 24000
        num_channels: int = 1

    @dataclass
    class TranscriptionFrame:
        text: str
        language: str = "Hinglish"

    @dataclass
    class TTSTextFrame:
        text: str

    @dataclass
    class InterruptionFrame:
        pass

    @dataclass
    class TTSStoppedFrame:
        pass

    class DownstreamSink:
        def __init__(self) -> None:
            self.seen: list[str] = []

        async def process_frame(self, frame, direction=None) -> None:
            self.seen.append(type(frame).__name__)

    async def _run() -> None:
        exporter = SessionExporter(export_dir=tmp_path)
        tap = VoicePipelineTap(exporter, session_id="tap_standalone", title="Tap Test")
        sink = DownstreamSink()
        processor = tap.as_pipecat_processor(force_standalone=True, downstream=sink)

        await tap.start()
        await processor.process_frame(InputAudioRawFrame(audio=_tone_pcm(0.5, 16000)))
        await processor.process_frame(TranscriptionFrame(text="Sir, Newton's second law kya hai?"))
        await processor.process_frame(TTSTextFrame(text="Force equals mass times "))
        await processor.process_frame(InterruptionFrame())  # marks tutor draft interrupted
        await processor.process_frame(
            TTSTextFrame(text="Force equals mass times acceleration, F = ma.")
        )
        await processor.process_frame(TTSAudioRawFrame(audio=_tone_pcm(0.6, 24000)))
        await processor.process_frame(TTSStoppedFrame())

        tap.on_visual_card(
            VisualCard(
                card_type="formula",
                title="Newton's Second Law",
                latex=r"F = m \cdot a",
                highlight_variable="a",
            )
        )

        bundle = await tap.afinalize()
        assert sink.seen == [
            "InputAudioRawFrame",
            "TranscriptionFrame",
            "TTSTextFrame",
            "InterruptionFrame",
            "TTSTextFrame",
            "TTSAudioRawFrame",
            "TTSStoppedFrame",
        ]
        assert Path(bundle.mp4_path).exists()
        assert Path(bundle.pdf_path).exists()
        assert len(bundle.summary.formula_sheet) == 1

    asyncio.run(_run())


def test_pipeline_tap_pipecat_adapter_when_installed(tmp_path: Path) -> None:
    if not PIPECAT_AVAILABLE:
        pytest.skip("pipecat-ai not installed in this environment")

    from pipecat.frames.frames import (
        InputAudioRawFrame,
        TTSAudioRawFrame,
        TTSStoppedFrame,
        TTSTextFrame,
        TextType,
        TranscriptionFrame,
    )
    from pipecat.processors.frame_processor import FrameProcessor

    async def _run() -> None:
        exporter = SessionExporter(export_dir=tmp_path)
        tap = VoicePipelineTap(exporter, session_id="tap_pipecat", title="Pipecat Native Tap")
        proc = tap.as_pipecat_processor()
        assert isinstance(proc, FrameProcessor)

        # Observe frames via observe_frame_nowait using real Pipecat frame instances
        tap.observe_frame_nowait(InputAudioRawFrame(audio=_tone_pcm(0.4, 16000), sample_rate=16000, num_channels=1))
        tap.observe_frame_nowait(TranscriptionFrame(text="What is Ohm's law?", user_id="u1", timestamp="0"))
        tap.observe_frame_nowait(
            TTSTextFrame(text="Voltage equals current times resistance.", text_type=TextType.SENTENCE)
        )
        tap.observe_frame_nowait(TTSStoppedFrame())
        tap.observe_frame_nowait(TTSAudioRawFrame(audio=_tone_pcm(0.5, 24000), sample_rate=24000, num_channels=1))
        bundle = await tap.afinalize()
        assert Path(bundle.mp4_path).exists()
        assert Path(bundle.pdf_path).exists()
        assert len(bundle.summary.conversation_highlights) >= 2

    asyncio.run(_run())


def test_fastapi_rest_endpoints(tmp_path: Path) -> None:
    app = create_app(export_dir=tmp_path)
    client = TestClient(app)

    assert client.get("/health").status_code == 200

    res = client.post(
        "/sessions",
        json={"session_id": "rest_01", "title": "Quadratic Equations", "subject": "Math"},
    )
    assert res.status_code == 201

    assert (
        client.post(
            "/sessions/rest_01/turns",
            json={
                "speaker": "student",
                "text": "Discriminant negative ho toh roots kya hote hain?",
                "timestamp_sec": 0.5,
                "topic": "Quadratic Equations",
            },
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/sessions/rest_01/cards",
            json={
                "card_type": "formula",
                "title": "Quadratic Formula",
                "latex": r"x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}",
                "highlight_variable": "b^2 - 4ac",
            },
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/sessions/rest_01/misconceptions",
            json={
                "topic": "Quadratic Equations",
                "initial_assumption": "Negative discriminant means no roots exist at all.",
                "correct_concept": "No real roots exist; instead, there are two complex conjugate roots.",
            },
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/sessions/rest_01/mastery",
            json=[{"topic": "Quadratic Equations", "score": 0.88}],
        ).status_code
        == 201
    )

    pcm_b64 = base64.b64encode(_tone_pcm(0.8, 16000)).decode("ascii")
    assert (
        client.post(
            "/sessions/rest_01/audio",
            json={"speaker": "student", "timestamp_sec": 0.5, "sample_rate": 16000, "data": pcm_b64},
        ).status_code
        == 201
    )

    exp_res = client.post("/sessions/rest_01/export", json={"include_mp4": True, "include_pdf": True})
    assert exp_res.status_code == 200
    body = exp_res.json()
    assert body["mp4_download_url"] == "/sessions/rest_01/download/mp4"
    assert body["pdf_download_url"] == "/sessions/rest_01/download/pdf"

    mp4_dl = client.get(body["mp4_download_url"])
    assert mp4_dl.status_code == 200
    assert mp4_dl.headers["content-type"] == "video/mp4"
    assert b"ftyp" in mp4_dl.content[:16]

    pdf_dl = client.get(body["pdf_download_url"])
    assert pdf_dl.status_code == 200
    assert pdf_dl.headers["content-type"] == "application/pdf"
    assert pdf_dl.content[:5] == b"%PDF-"

    md_res = client.get("/sessions/rest_01/summary?format=markdown")
    assert md_res.status_code == 200
    assert "# Quadratic Equations" in md_res.text

    assert client.get("/sessions/missing_id/download/pdf").status_code == 404
    assert client.delete("/sessions/rest_01?remove_files=true").status_code == 200


def test_stem_brain_card_contract_compatibility(tmp_path: Path) -> None:
    import av

    session = SessionData(
        session_id="stem_brain_contract",
        title="Dijkstra, Calculus & KVL Contract Test",
        subject="STEM",
        languages=["Hinglish", "English"],
        turns=[
            TranscriptTurn(
                turn_id="t1",
                speaker="student",
                timestamp_sec=0.2,
                text="Sir, derivative aur integral ka difference samjhao.",
            ),
            TranscriptTurn(
                turn_id="t2",
                speaker="tutor",
                timestamp_sec=1.5,
                text="Sure, derivative gives slope and",
                interrupted=True,
            ),
            TranscriptTurn(
                turn_id="t3",
                speaker="tutor",
                timestamp_sec=3.0,
                text="Derivative measures instantaneous rate of change while integral accumulates area.",
            ),
        ],
        visual_cards=[
            VisualCard(
                card_id="sb_formula_1",
                card_type="formula_card",
                title="Derivative vs Integral",
                timestamp_sec=3.5,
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
                card_id="sb_code_1",
                card_type="code_highlight",
                title="Dijkstra Shortest Path",
                timestamp_sec=5.0,
                language="python",
                code=(
                    "import heapq\n"
                    "def dijkstra(graph, src):\n"
                    "    dist = {src: 0}\n"
                    "    pq = [(0, src)]\n"
                    "    return dist"
                ),
                highlight_lines=[1, 4],
                follow_ups=["What happens if the graph contains negative edge weights?"],
            ),
        ],
        audio_chunks=[
            AudioChunk(
                speaker="student",
                timestamp_sec=0.2,
                sample_rate=16000,
                data=_tone_pcm(2.0, 16000, freq=210.0, amp=0.45),
            ),
            AudioChunk(
                speaker="tutor",
                timestamp_sec=1.5,
                sample_rate=24000,
                data=_tone_pcm(2.5, 24000, freq=320.0, amp=0.45),
            ),
        ],
    )

    exporter = SessionExporter(export_dir=tmp_path)
    bundle = exporter.export(session)

    assert len(bundle.summary.formula_sheet) == 1
    assert len(bundle.summary.code_snippets) == 1
    assert bundle.summary.code_snippets[0].highlight_lines == [1, 4]
    assert len(bundle.summary.misconceptions) == 1
    assert "Forgetting the constant of integration + C." in bundle.summary.misconceptions[0].initial_assumption
    assert len(bundle.summary.mastery_progress) == 1
    assert bundle.summary.mastery_progress[0].score == pytest.approx(0.30)
    assert bundle.summary.mastery_progress[0].resolved_status() == "Needs Review"
    assert any("negative edge weights" in q for q in bundle.summary.revision_questions)

    pdf_bytes = Path(bundle.pdf_path).read_bytes()
    assert pdf_bytes[:5] == b"%PDF-"
    assert len(pdf_bytes) > 15360
    assert b"/Image" in pdf_bytes

    container = av.open(bundle.mp4_path)
    v_stream = next(s for s in container.streams if s.type == "video")
    a_stream = next(s for s in container.streams if s.type == "audio")
    assert v_stream.codec_context.name == "h264"
    assert v_stream.codec_context.pix_fmt == "yuv420p"
    assert (v_stream.codec_context.width, v_stream.codec_context.height) == (1280, 720)
    assert a_stream.codec_context.name == "aac"
    assert a_stream.codec_context.sample_rate == 24000
    audio_frames = [frame.to_ndarray() for frame in container.decode(audio=0)]
    samples = np.concatenate([fr.reshape(-1) for fr in audio_frames]).astype(np.float32)
    rms = float(np.sqrt(np.mean(samples**2)))
    assert rms > 0.01
