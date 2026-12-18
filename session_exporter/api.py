"""Standalone FastAPI REST microservice with CORS and streaming MP4/PDF downloads."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse
from pydantic import BaseModel, Field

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
from .service import SessionExportService
from .storage import SessionNotFoundError


class CreateSessionRequest(BaseModel):
    """Payload to create or initialize a tutoring session."""

    session_id: str | None = None
    title: str = "STEM Voice Tutoring Session"
    student_name: str | None = None
    tutor_name: str = "Vernacular STEM AI Tutor"
    subject: str = "STEM"
    languages: list[str] = Field(default_factory=lambda: ["English"])
    topics: list[str] = Field(default_factory=list)
    stem_terms: list[str] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)


class ExportRequest(BaseModel):
    """Options for triggering session summary & media export."""

    include_mp4: bool = True
    include_pdf: bool = True


class ExportResponse(BaseModel):
    """Response returned after exporting a session, including download URLs."""

    session_id: str
    summary: SessionSummary
    mp4_download_url: str | None = None
    pdf_download_url: str | None = None
    mp4_size_bytes: int | None = None
    pdf_size_bytes: int | None = None
    audio_duration_sec: float | None = None
    bundle: ExportBundle


def create_app(
    service: SessionExportService | None = None,
    *,
    export_dir: str | Path = "exports",
) -> FastAPI:
    """Create a configured FastAPI application for the Session Exporter service."""
    svc = service or SessionExportService(export_dir=export_dir)

    app = FastAPI(
        title="Voice Session Summarizer & Dual-Format Exporter API",
        version="1.0.0",
        description=(
            "Standalone microservice for capturing voice STEM tutoring sessions "
            "and exporting universal H.264/AAC .mp4 recordings and LaTeX-rendered .pdf notes."
        ),
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.state.service = svc

    @app.get("/health")
    async def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "service": "session_exporter",
            "sessions_active": len(svc.store.list_sessions()),
        }

    @app.get("/sessions")
    async def list_sessions() -> dict[str, list[str]]:
        return {"session_ids": svc.store.list_sessions()}

    @app.post("/sessions", status_code=201)
    async def create_session(payload: CreateSessionRequest) -> dict[str, Any]:
        kwargs = payload.model_dump(exclude_none=True)
        session = svc.create_session(**kwargs)
        return {
            "session_id": session.session_id,
            "title": session.title,
            "created": True,
        }

    @app.post("/sessions/ingest", status_code=201)
    async def ingest_full_session(session: SessionData) -> dict[str, Any]:
        stored = svc.ingest_session(session)
        return {
            "session_id": stored.session_id,
            "turns": len(stored.turns),
            "visual_cards": len(stored.visual_cards),
            "audio_chunks": len(stored.audio_chunks),
        }

    @app.get("/sessions/{session_id}")
    async def get_session_status(session_id: str) -> dict[str, Any]:
        try:
            session = svc.get_session(session_id)
        except SessionNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        bundle = svc.get_bundle(session_id)
        return {
            "session_id": session.session_id,
            "title": session.title,
            "subject": session.subject,
            "languages": session.languages,
            "topics": session.topics,
            "turn_count": len(session.turns),
            "visual_card_count": len(session.visual_cards),
            "misconception_count": len(session.misconceptions),
            "audio_chunk_count": len(session.audio_chunks),
            "exported": bundle is not None,
        }

    @app.post("/sessions/{session_id}/turns", status_code=201)
    async def add_turn(session_id: str, turn: TranscriptTurn) -> TranscriptTurn:
        return svc.record_turn(session_id, turn)

    @app.post("/sessions/{session_id}/cards", status_code=201)
    async def add_visual_card(session_id: str, card: VisualCard) -> VisualCard:
        return svc.record_visual_card(session_id, card)

    @app.post("/sessions/{session_id}/misconceptions", status_code=201)
    async def add_misconception(
        session_id: str, misconception: MisconceptionRecord
    ) -> MisconceptionRecord:
        return svc.record_misconception(session_id, misconception)

    @app.post("/sessions/{session_id}/mastery", status_code=201)
    async def add_mastery(
        session_id: str, scores: list[MasteryScore]
    ) -> dict[str, int]:
        svc.record_mastery(session_id, scores)
        return {"updated": len(scores)}

    @app.post("/sessions/{session_id}/audio", status_code=201)
    async def add_audio_chunk(session_id: str, chunk: AudioChunk) -> dict[str, Any]:
        svc.record_audio(session_id, chunk)
        return {"accepted": True, "bytes": len(chunk.data), "speaker": chunk.speaker}

    @app.post("/sessions/{session_id}/export", response_model=ExportResponse)
    async def export_session(
        session_id: str, options: ExportRequest | None = None
    ) -> ExportResponse:
        opts = options or ExportRequest()
        try:
            bundle = await svc.aexport(
                session_id,
                include_mp4=opts.include_mp4,
                include_pdf=opts.include_pdf,
            )
        except SessionNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

        return ExportResponse(
            session_id=session_id,
            summary=bundle.summary,
            mp4_download_url=(
                f"/sessions/{session_id}/download/mp4" if bundle.mp4_path else None
            ),
            pdf_download_url=(
                f"/sessions/{session_id}/download/pdf" if bundle.pdf_path else None
            ),
            mp4_size_bytes=bundle.mp4_size_bytes,
            pdf_size_bytes=bundle.pdf_size_bytes,
            audio_duration_sec=bundle.audio_duration_sec,
            bundle=bundle,
        )

    @app.get("/sessions/{session_id}/summary", response_model=None)
    async def get_summary(
        session_id: str,
        fmt: str = Query(default="json", alias="format"),
    ) -> Response | SessionSummary:
        bundle = svc.get_bundle(session_id)
        if bundle is not None:
            summary = bundle.summary
        else:
            try:
                summary = await svc.asummarize(session_id)
            except SessionNotFoundError as exc:
                raise HTTPException(status_code=404, detail=str(exc)) from exc

        if fmt.lower() in ("md", "markdown"):
            return PlainTextResponse(content=summary.markdown, media_type="text/markdown")
        return summary

    @app.get("/sessions/{session_id}/download/mp4")
    async def download_mp4(session_id: str) -> FileResponse:
        bundle = svc.get_bundle(session_id)
        if bundle is None or not bundle.mp4_path:
            raise HTTPException(status_code=404, detail="MP4 export not found for session")
        path = Path(bundle.mp4_path)
        if not path.exists():
            raise HTTPException(status_code=404, detail="MP4 file missing on disk")
        return FileResponse(
            path=str(path),
            media_type="video/mp4",
            filename=f"{session_id}.mp4",
        )

    @app.get("/sessions/{session_id}/download/pdf")
    async def download_pdf(session_id: str) -> FileResponse:
        bundle = svc.get_bundle(session_id)
        if bundle is None or not bundle.pdf_path:
            raise HTTPException(status_code=404, detail="PDF export not found for session")
        path = Path(bundle.pdf_path)
        if not path.exists():
            raise HTTPException(status_code=404, detail="PDF file missing on disk")
        return FileResponse(
            path=str(path),
            media_type="application/pdf",
            filename=f"{session_id}_notes.pdf",
        )

    @app.delete("/sessions/{session_id}")
    async def delete_session(
        session_id: str, remove_files: bool = Query(default=False)
    ) -> dict[str, bool]:
        deleted = svc.store.delete_session(session_id, remove_files=remove_files)
        if not deleted:
            raise HTTPException(status_code=404, detail=f"Session '{session_id}' not found")
        return {"deleted": True}

    return app


app = create_app()
