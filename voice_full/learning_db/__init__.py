"""VaniSTEM Adaptive Learning Database & Mastery Engine (ported from AdaptEd-AI)."""

from .db import DEFAULT_DB_PATH, get_db_path, init_db, run_db
from .learning_routes import router as learning_router
from .mastery_engine import build_remediation_context, classify_mastery, evaluate_test_submission

__all__ = [
    "DEFAULT_DB_PATH",
    "get_db_path",
    "init_db",
    "run_db",
    "learning_router",
    "build_remediation_context",
    "classify_mastery",
    "evaluate_test_submission",
]
