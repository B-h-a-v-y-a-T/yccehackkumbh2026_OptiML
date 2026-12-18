"""FastAPI REST endpoints for VaniSTEM Adaptive Test Mode & Mastery Engine.

Mounted cleanly on Pipecat's FastAPI `app` in voice_full/bot.py under `/api/learning`.
Every SQLite operation runs off the event loop via `run_db` (asyncio.to_thread).
"""

from __future__ import annotations

import os
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from .db import connect, get_db_path, init_db, run_db
from .tts_service import synthesize_natural_speech
from .mastery_engine import (
    build_remediation_context,
    check_answer,
    complete_remediation,
    evaluate_test_submission,
    get_student_profile,
    start_test_session,
)

router = APIRouter(prefix="/api/learning", tags=["learning"])


class StartTestRequest(BaseModel):
    student_id: str = "demo-student"
    mode: str = "diagnostic"  # diagnostic | topic_practice | weak_retest
    subject: str = "all"
    target_topic: str | None = None
    count: int | None = Field(default=None, ge=1, le=12)
    difficulty: str | None = None


class AnswerItem(BaseModel):
    question_id: str
    selected_option: int | None = None
    time_spent_sec: float = 0.0
    input_mode: Literal["voice", "tap"] = "tap"


class CheckAnswerRequest(BaseModel):
    question_id: str
    selected_option: int | None = None


class SubmitTestRequest(BaseModel):
    answers: list[AnswerItem]


class RemediationContextRequest(BaseModel):
    student_id: str = "demo-student"
    topic: str
    mark_started: bool = True


class RemediationCompleteRequest(BaseModel):
    student_id: str = "demo-student"
    topic: str
    notes: str = ""


class LanguageUpdateRequest(BaseModel):
    preferred_language: str = "hi-IN"


class LearningTtsRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1500)
    lang: str = "en-IN"
    pace: float = Field(default=1.0, ge=0.6, le=1.5)


@router.get("/health")
async def learning_health() -> dict[str, Any]:
    return {"ok": True, "db": get_db_path().name}


@router.get("/profile/{student_id}")
async def api_get_profile(student_id: str) -> dict[str, Any]:
    return await run_db(get_student_profile, student_id)


@router.post("/tests/start")
async def api_start_test(req: StartTestRequest) -> dict[str, Any]:
    return await run_db(
        start_test_session,
        student_id=req.student_id,
        mode=req.mode,
        subject=req.subject,
        target_topic=req.target_topic,
        count=req.count,
        difficulty=req.difficulty,
    )


@router.post("/tests/{session_id}/submit")
async def api_submit_test(session_id: str, req: SubmitTestRequest) -> dict[str, Any]:
    try:
        return await run_db(
            evaluate_test_submission,
            session_id=session_id,
            answers=[a.model_dump() for a in req.answers],
        )
    except ValueError as exc:
        code = 409 if "already submitted" in str(exc) else 404
        raise HTTPException(status_code=code, detail=str(exc)) from exc


@router.post("/tests/{session_id}/check")
async def api_check_answer(session_id: str, req: CheckAnswerRequest) -> dict[str, Any]:
    """Instant feedback for one answer (Voice Quiz). Read-only; submit still records everything."""
    try:
        return await run_db(
            check_answer,
            session_id=session_id,
            question_id=req.question_id,
            selected_option=req.selected_option,
        )
    except ValueError as exc:
        msg = str(exc)
        code = 409 if "already submitted" in msg else 400 if "not part of" in msg else 404
        raise HTTPException(status_code=code, detail=msg) from exc


@router.post("/remediation/context")
async def api_remediation_context(req: RemediationContextRequest) -> dict[str, Any]:
    return await run_db(
        build_remediation_context,
        student_id=req.student_id,
        topic=req.topic,
        mark_started=req.mark_started,
    )


@router.post("/remediation/complete")
async def api_remediation_complete(req: RemediationCompleteRequest) -> dict[str, Any]:
    return await run_db(
        complete_remediation,
        student_id=req.student_id,
        topic=req.topic,
        notes=req.notes,
    )


@router.post("/student/{student_id}/language")
async def api_update_language(student_id: str, req: LanguageUpdateRequest) -> dict[str, Any]:
    def _update() -> dict[str, Any]:
        with connect() as conn:
            conn.execute(
                """
                INSERT INTO students (id, name, preferred_language, default_personality)
                VALUES (?, ?, ?, 'intuition')
                ON CONFLICT(id) DO UPDATE SET preferred_language = excluded.preferred_language
                """,
                (student_id, student_id.replace("-", " ").title(), req.preferred_language),
            )
        return {"student_id": student_id, "preferred_language": req.preferred_language}

    return await run_db(_update)


@router.post("/tts")
async def api_learning_tts(req: LearningTtsRequest) -> Response:
    mp3 = await synthesize_natural_speech(req.text, lang=req.lang, pace=req.pace)
    if not mp3:
        raise HTTPException(status_code=400, detail="Empty text for TTS")
    return Response(mp3, media_type="audio/mpeg", headers={"Cache-Control": "public, max-age=3600"})


def mount_learning_routes(app: Any) -> None:
    """Initialize SQLite schema + seed questions, add CORS middleware if needed, and mount router."""
    init_db(seed=True)
    try:
        from fastapi.middleware.cors import CORSMiddleware

        existing_cors = any(getattr(m, "cls", None) is CORSMiddleware for m in getattr(app, "user_middleware", []))
        if not existing_cors:
            # The UI normally calls same-origin /api via the Vite proxy; CORS only matters when
            # VITE_BOT_URL points the UI at another origin. No cookies are used, so no credentials
            # (a wildcard origin together with credentials is rejected by browsers).
            origins = [o.strip() for o in os.getenv("LEARNING_CORS_ORIGINS", "*").split(",") if o.strip()]
            app.add_middleware(
                CORSMiddleware,
                allow_origins=origins,
                allow_credentials=False,
                allow_methods=["GET", "POST", "OPTIONS"],
                allow_headers=["*"],
            )
    except Exception:
        pass
    app.include_router(router)
    # Optional Sarvam TTS/STT for the Voice Quiz; answers 501 without SARVAM_API_KEY.
    from .voice_test_routes import router as voice_test_router

    app.include_router(voice_test_router)
