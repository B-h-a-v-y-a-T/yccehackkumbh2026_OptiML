"""Seed the STEM question bank + prerequisite graph into SQLite.

The content lives in ``question_bank.json`` (single source of truth, also imported
by the UI's demo-mode fallback in ``src/data/learningSeed.ts``). Subjects match the
stem_brain domains: algorithms, circuits, linear_algebra, calculus (physics+calculus).

Question items are adapted from AdaptEd-AI's question bank (kinematics, Ohm's law,
calculus) and rewritten with per-distractor misconceptions, a simple hint, STEM
keyterms and a whiteboard card in Person 2's card schema. Options are pre-shuffled
deterministically so the correct answer is not always in the same position.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from .db import connect

BANK_PATH = Path(__file__).resolve().parent / "question_bank.json"


@lru_cache(maxsize=1)
def _bank() -> dict[str, Any]:
    return json.loads(BANK_PATH.read_text(encoding="utf-8"))


SEED_QUESTIONS: list[dict[str, Any]] = _bank()["questions"]
PREREQUISITES: dict[str, list[str]] = _bank()["prerequisites"]
BANK_VERSION: int = int(_bank().get("version", 1))


def seed_database(db_path: Path | None = None) -> int:
    """Upsert all seed questions idempotently (never touches student progress)."""
    with connect(db_path) as conn:
        for q in SEED_QUESTIONS:
            conn.execute(
                """
                INSERT INTO questions (
                    id, subject, topic, subtopic, difficulty, prompt,
                    options_json, correct_option, explanation_simple, simple_hint,
                    misconceptions_json, concept_tag, keyterms_json, whiteboard_card_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    subject = excluded.subject,
                    topic = excluded.topic,
                    subtopic = excluded.subtopic,
                    difficulty = excluded.difficulty,
                    prompt = excluded.prompt,
                    options_json = excluded.options_json,
                    correct_option = excluded.correct_option,
                    explanation_simple = excluded.explanation_simple,
                    simple_hint = excluded.simple_hint,
                    misconceptions_json = excluded.misconceptions_json,
                    concept_tag = excluded.concept_tag,
                    keyterms_json = excluded.keyterms_json,
                    whiteboard_card_json = excluded.whiteboard_card_json
                """,
                (
                    q["id"],
                    q["subject"],
                    q["topic"],
                    q["subtopic"],
                    q["difficulty"],
                    q["prompt"],
                    json.dumps(q["options"], ensure_ascii=False),
                    q["correct_option"],
                    q["explanation_simple"],
                    q["simple_hint"],
                    json.dumps(q["misconceptions"], ensure_ascii=False),
                    q["concept_tag"],
                    json.dumps(q["keyterms"], ensure_ascii=False),
                    json.dumps(q["whiteboard_card"], ensure_ascii=False),
                ),
            )
    return len(SEED_QUESTIONS)
