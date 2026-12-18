"""Orchestrator service coordinating session ingestion, summarization, and concurrent MP4/PDF export."""

from __future__ import annotations

import asyncio
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from .models import (
    AudioChunk,
    ExportBundle,
    MasteryScore,
    MisconceptionRecord,
    SessionData,
    SessionSummary,
    TranscriptTurn,
    VisualCard,
)
from .mp4_exporter import MP4Exporter
from .pdf_exporter import PDFExporter
from .storage import SessionStore
from .summarizer import LLMEnhancer, SessionSummarizer


class SessionExportService:
    """High-level SDK & service orchestrator for voice session export."""

    def __init__(
        self,
        export_dir: str | Path = "exports",
        store: SessionStore | None = None,
        summarizer: SessionSummarizer | None = None,
        mp4_exporter: MP4Exporter | None = None,
        pdf_exporter: PDFExporter | None = None,
    ) -> None:
        self.store = store or SessionStore(base_dir=export_dir)
        self.summarizer = summarizer or SessionSummarizer()
        self.mp4_exporter = mp4_exporter or MP4Exporter()
        self.pdf_exporter = pdf_exporter or PDFExporter()

    def create_session(self, session: SessionData | None = None, **kwargs: Any) -> SessionData:
        """Create or register a tutoring session."""
        return self.store.create_session(session=session, **kwargs)

    def ingest_session(self, session: SessionData) -> SessionData:
        """Insert or replace a full SessionData payload."""
        return self.store.upsert_session(session)

    def get_session(self, session_id: str) -> SessionData:
        """Fetch a recorded session by ID."""
        return self.store.get_session(session_id)

    def record_turn(
        self, session_id: str, turn: TranscriptTurn | dict[str, Any]
    ) -> TranscriptTurn:
        """Record a transcript turn onto a session."""
        obj = turn if isinstance(turn, TranscriptTurn) else TranscriptTurn.model_validate(turn)
        return self.store.append_turn(session_id, obj)

    def record_visual_card(
        self, session_id: str, card: VisualCard | dict[str, Any]
    ) -> VisualCard:
        """Record a visual STEM card onto a session."""
        obj = card if isinstance(card, VisualCard) else VisualCard.model_validate(card)
        return self.store.append_card(session_id, obj)

    def record_misconception(
        self, session_id: str, misconception: MisconceptionRecord | dict[str, Any]
    ) -> MisconceptionRecord:
        """Record an intercepted student misconception."""
        obj = (
            misconception
            if isinstance(misconception, MisconceptionRecord)
            else MisconceptionRecord.model_validate(misconception)
        )
        return self.store.append_misconception(session_id, obj)

    def record_audio(self, session_id: str, chunk: AudioChunk | dict[str, Any]) -> None:
        """Record a timestamped audio chunk."""
        obj = chunk if isinstance(chunk, AudioChunk) else AudioChunk.model_validate(chunk)
        self.store.append_audio_chunk(session_id, obj)

    def record_mastery(
        self, session_id: str, scores: list[MasteryScore | dict[str, Any]]
    ) -> None:
        """Record or update topic mastery scores."""
        parsed = [
            s if isinstance(s, MasteryScore) else MasteryScore.model_validate(s) for s in scores
        ]
        self.store.set_mastery_scores(session_id, parsed)

    def _resolve_session(self, session_or_id: SessionData | str) -> SessionData:
        if isinstance(session_or_id, SessionData):
            return self.store.upsert_session(session_or_id)
        return self.store.get_session(session_or_id)

    def summarize(
        self,
        session_or_id: SessionData | str,
        llm_enhancer: LLMEnhancer | None = None,
    ) -> SessionSummary:
        """Generate a structured SessionSummary synchronously."""
        session = self._resolve_session(session_or_id)
        return self.summarizer.summarize(session, llm_enhancer=llm_enhancer)

    async def asummarize(
        self,
        session_or_id: SessionData | str,
        llm_enhancer: LLMEnhancer | None = None,
    ) -> SessionSummary:
        """Generate a structured SessionSummary asynchronously."""
        session = self._resolve_session(session_or_id)
        return await self.summarizer.asummarize(session, llm_enhancer=llm_enhancer)

    def _finalize_bundle(
        self,
        session: SessionData,
        summary: SessionSummary,
        mp4_result: tuple[Path, float] | None,
        pdf_path: Path | None,
    ) -> ExportBundle:
        json_path, md_path = self.store.save_summary_files(session.session_id, summary)
        mp4_path_str: str | None = None
        mp4_size: int | None = None
        audio_dur: float | None = None
        if mp4_result is not None:
            mp4_path, audio_dur = mp4_result
            mp4_path_str = str(mp4_path)
            mp4_size = mp4_path.stat().st_size if mp4_path.exists() else None

        pdf_path_str = str(pdf_path) if pdf_path is not None else None
        pdf_size = pdf_path.stat().st_size if pdf_path is not None and pdf_path.exists() else None

        bundle = ExportBundle(
            session_id=session.session_id,
            summary=summary,
            mp4_path=mp4_path_str,
            pdf_path=pdf_path_str,
            summary_json_path=str(json_path),
            summary_md_path=str(md_path),
            mp4_size_bytes=mp4_size,
            pdf_size_bytes=pdf_size,
            audio_duration_sec=audio_dur,
        )
        return self.store.save_bundle(bundle)

    def export(
        self,
        session_or_id: SessionData | str,
        *,
        include_mp4: bool = True,
        include_pdf: bool = True,
        llm_enhancer: LLMEnhancer | None = None,
    ) -> ExportBundle:
        """Synchronously summarize and concurrently export MP4 + PDF artifacts."""
        session = self._resolve_session(session_or_id)
        summary = self.summarizer.summarize(session, llm_enhancer=llm_enhancer)
        out_dir = self.store.get_export_dir(session.session_id)

        mp4_result: tuple[Path, float] | None = None
        pdf_path: Path | None = None

        with ThreadPoolExecutor(max_workers=2) as pool:
            mp4_fut = (
                pool.submit(
                    self.mp4_exporter.export, session, summary, out_dir / "session.mp4"
                )
                if include_mp4
                else None
            )
            pdf_fut = (
                pool.submit(
                    self.pdf_exporter.export, session, summary, out_dir / "notes.pdf"
                )
                if include_pdf
                else None
            )
            if mp4_fut is not None:
                mp4_result = mp4_fut.result()
            if pdf_fut is not None:
                pdf_path = pdf_fut.result()

        return self._finalize_bundle(session, summary, mp4_result, pdf_path)

    async def aexport(
        self,
        session_or_id: SessionData | str,
        *,
        include_mp4: bool = True,
        include_pdf: bool = True,
        llm_enhancer: LLMEnhancer | None = None,
    ) -> ExportBundle:
        """Asynchronously summarize and concurrently export MP4 + PDF artifacts."""
        session = self._resolve_session(session_or_id)
        summary = await self.summarizer.asummarize(session, llm_enhancer=llm_enhancer)
        out_dir = self.store.get_export_dir(session.session_id)

        async def _noop() -> None:
            return None

        mp4_coro = (
            asyncio.to_thread(
                self.mp4_exporter.export, session, summary, out_dir / "session.mp4"
            )
            if include_mp4
            else _noop()
        )
        pdf_coro = (
            asyncio.to_thread(
                self.pdf_exporter.export, session, summary, out_dir / "notes.pdf"
            )
            if include_pdf
            else _noop()
        )

        mp4_result, pdf_path = await asyncio.gather(mp4_coro, pdf_coro)
        return self._finalize_bundle(session, summary, mp4_result, pdf_path)

    def get_bundle(self, session_id: str) -> ExportBundle | None:
        """Return a previously exported ExportBundle if present."""
        return self.store.get_bundle(session_id)


# Friendly SDK alias requested by integration contract
SessionExporter = SessionExportService
