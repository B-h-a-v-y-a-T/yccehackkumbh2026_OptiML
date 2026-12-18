"""Non-blocking SQLite connection, schema init and migrations for learning_db.

All database calls run inside ``asyncio.to_thread`` (``run_db``) when invoked from
FastAPI or Pipecat coroutines, so they never block audio/STT/TTS frames. Nothing on
the per-turn voice path imports this module.

CLI (from voice_full/):
    python -m learning_db.db            # create schema + seed (idempotent)
    python -m learning_db.db --reset    # delete the DB file, then create + seed
    python -m learning_db.db --check    # print table row counts
"""

from __future__ import annotations

import asyncio
import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Callable, Iterator, TypeVar

HERE = Path(__file__).resolve().parent
SCHEMA_PATH = HERE / "schema.sql"
DEFAULT_DB_PATH = HERE / "vanistem_learning.db"
SCHEMA_VERSION = 3
DEMO_STUDENT_ID = "demo-student"

T = TypeVar("T")


def get_db_path() -> Path:
    custom = os.getenv("LEARNING_DB_PATH", "").strip()
    return Path(custom) if custom else DEFAULT_DB_PATH


@contextmanager
def connect(db_path: Path | None = None) -> Iterator[sqlite3.Connection]:
    path = db_path or get_db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _migrate(conn: sqlite3.Connection) -> None:
    """Bring an older DB up to SCHEMA_VERSION without losing student progress."""
    version = conn.execute("PRAGMA user_version").fetchone()[0]
    if version < 2:
        # v1 had a narrower CHECK on learning_feedback_events.event_type; SQLite cannot
        # alter a CHECK, so rebuild the table (if it exists in the old form) and copy rows.
        row = conn.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'learning_feedback_events'"
        ).fetchone()
        if row and "retest_no_gain" not in (row[0] or ""):
            conn.execute("ALTER TABLE learning_feedback_events RENAME TO learning_feedback_events_v1")
            conn.execute("DROP INDEX IF EXISTS idx_feedback_student")
    conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
    if version < 2:
        has_old = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'learning_feedback_events_v1'"
        ).fetchone()
        if has_old:
            # Keep every event row even if its student row went missing (FK target).
            conn.execute(
                "INSERT OR IGNORE INTO students (id, name) "
                "SELECT DISTINCT student_id, student_id FROM learning_feedback_events_v1"
            )
            conn.execute(
                """
                INSERT INTO learning_feedback_events
                    (id, student_id, topic, event_type, mastery_before, mastery_after, payload_json, created_at)
                SELECT id, student_id, topic, event_type, mastery_before, mastery_after, payload_json, created_at
                FROM learning_feedback_events_v1
                """
            )
            conn.execute("DROP TABLE learning_feedback_events_v1")
    if version < 3:
        # v3 adds columns; CREATE TABLE IF NOT EXISTS above leaves existing tables as they were.
        _add_column(conn, "question_attempts", "input_mode",
                     "TEXT NOT NULL DEFAULT 'tap' CHECK (input_mode IN ('tap', 'voice'))")
        _add_column(conn, "test_sessions", "question_ids_json", "TEXT")
    conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")


def _add_column(conn: sqlite3.Connection, table: str, column: str, decl: str) -> None:
    cols = {r[1] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in cols:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {decl}")


def init_db(db_path: Path | None = None, seed: bool = True) -> Path:
    """Create/migrate schema tables and optionally seed the demo student + question bank."""
    path = db_path or get_db_path()
    with connect(path) as conn:
        _migrate(conn)
        conn.execute(
            """
            INSERT OR IGNORE INTO students (id, name, preferred_language, default_personality)
            VALUES (?, ?, ?, ?)
            """,
            (DEMO_STUDENT_ID, "Aarav (Demo)", "hi-IN", "intuition"),
        )
    if seed:
        from .seed_questions import seed_database

        seed_database(path)
    return path


def reset_db(db_path: Path | None = None) -> Path:
    """Delete the DB (and WAL side files), then recreate and seed it."""
    path = db_path or get_db_path()
    for suffix in ("", "-wal", "-shm"):
        Path(str(path) + suffix).unlink(missing_ok=True)
    return init_db(path, seed=True)


def table_counts(db_path: Path | None = None) -> dict[str, int]:
    with connect(db_path) as conn:
        names = [
            r[0]
            for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
            )
        ]
        return {n: conn.execute(f"SELECT COUNT(*) FROM {n}").fetchone()[0] for n in names}


async def run_db(fn: Callable[..., T], *args: Any, **kwargs: Any) -> T:
    """Execute a synchronous SQLite helper off the event loop."""
    return await asyncio.to_thread(fn, *args, **kwargs)


def main(argv: list[str] | None = None) -> None:
    import argparse

    parser = argparse.ArgumentParser(prog="python -m learning_db", description="Initialize / reset the learning_db SQLite database.")
    parser.add_argument("--reset", action="store_true", help="delete the DB and re-seed from scratch")
    parser.add_argument("--check", action="store_true", help="only print table row counts (no migration)")
    args = parser.parse_args(argv)
    if args.reset:
        print(f"reset + seeded: {reset_db()}")
    elif not args.check:
        print(f"initialized + seeded (student data kept): {init_db()}")
    with sqlite3.connect(get_db_path()) as conn:
        print(f"  schema version {conn.execute('PRAGMA user_version').fetchone()[0]} (current {SCHEMA_VERSION})")
    for name, n in table_counts().items():
        print(f"  {name:28s} {n}")


if __name__ == "__main__":
    main()
