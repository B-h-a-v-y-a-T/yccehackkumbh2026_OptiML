"""Mastery, weak-topic detection and self-learning feedback loop (ported from AdaptEd-AI).

What comes from AdaptEd-AI, and where it lands here:
  * tutor-db.js updateMasteryFromQuiz + feedback_loop.py thresholds
        -> classify_mastery / recommended_difficulty (WEAK < 55 or 2+ misses in a row)
  * app.js QuizEngine (EMA accuracy, wrongIds re-selection, ~80% exploit / 20% explore)
        -> EMA update in evaluate_test_submission, _select_questions
  * admin-quiz-engine.js question meta (successRate / avgTime) + getQuestionsByPriority
        -> question_stats table, _priority()
  * quiz.html DFS root-cause diagnosis + tutor_concepts.py CONCEPT_GRAPH
        -> static PREREQUISITES graph, prerequisite_trace()
  * bandit.py epsilon-greedy over teaching variations (kept only in memory there)
        -> teaching_strategy_stats table, choose_strategy() / _reward_strategy(),
           reward = mastery gain on the 3-question retest after voice remediation
  * feedback_loop.py track_improvement (always returned "stable" because it read one
    overwritten row per topic) -> _topic_trends() over learning_feedback_events history

Everything here is synchronous SQLite; callers run it via ``run_db`` (a worker thread).
"""

from __future__ import annotations

import json
import os
import random
import uuid
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from .db import connect
from .seed_questions import PREREQUISITES

EMA_ALPHA = 0.55  # fresh evidence weight; AdaptEd used 0.35, higher so one retest visibly moves mastery
SLOW_RESPONSE_SEC = 45.0
EXPLOIT_SHARE = 0.8  # AdaptEd QuizEngine bandit split
DIFFICULTY_WEIGHT = {"easy": 0.4, "medium": 0.7, "hard": 1.0}  # AdaptEd admin-quiz-engine
STRATEGIES = ("beginner+socratic", "analogy+socratic", "beginner", "analogy")
BANDIT_EPSILON = float(os.getenv("LEARNING_BANDIT_EPSILON", "0.2"))  # AdaptEd bandit.py EPSILON
BANDIT_ALPHA = 0.3  # AdaptEd used 0.1; a student produces few retests, so learn faster
RULE_PRIOR_BONUS = 0.05  # untried arms tie at 0; the rule-based default wins those ties
REWARD_SCALE = 40.0  # +40 mastery points on the retest = reward 1.0

_rng = random.Random()


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.replace(microsecond=0).isoformat()


def classify_mastery(score: float, wrong_streak: int = 0) -> str:
    if score < 55.0 or wrong_streak >= 2:
        return "WEAK"
    if score < 80.0:
        return "DEVELOPING"
    return "MASTERED"


def next_review_timestamp(status: str, attempts_count: int) -> str:
    """Simple spaced-repetition schedule (hours until next review)."""
    if status == "WEAK":
        hours = 4
    elif status == "DEVELOPING":
        hours = 24 * min(3, max(1, attempts_count // 2))
    else:
        hours = 24 * min(14, max(4, attempts_count * 2))
    return _iso(_utcnow() + timedelta(hours=hours))


def recommended_difficulty(score: float | None, wrong_streak: int = 0) -> str:
    """AdaptEd calculate_adaptive_difficulty; untested topics warm up at medium."""
    if score is None:
        return "medium"
    if score < 40.0 or wrong_streak >= 2:
        return "easy"
    if score < 70.0:
        return "medium"
    return "hard"


def parse_strategy(strategy: str) -> tuple[str, bool]:
    personality, _, flag = strategy.partition("+")
    return personality, flag == "socratic"


def _clamp(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


def _row_to_question(row: Any, include_answer: bool = False) -> dict[str, Any]:
    data = {
        "id": row["id"],
        "subject": row["subject"],
        "topic": row["topic"],
        "subtopic": row["subtopic"],
        "difficulty": row["difficulty"],
        "prompt": row["prompt"],
        "options": json.loads(row["options_json"] or "[]"),
        "simple_hint": row["simple_hint"],
        "concept_tag": row["concept_tag"],
        "keyterms": json.loads(row["keyterms_json"] or "[]"),
        "whiteboard_card": json.loads(row["whiteboard_card_json"] or "{}"),
    }
    if include_answer:
        data["correct_option"] = row["correct_option"]
        data["explanation_simple"] = row["explanation_simple"]
        data["misconceptions"] = json.loads(row["misconceptions_json"] or "{}")
    return data


def _ensure_student(conn, student_id: str) -> dict[str, Any]:
    row = conn.execute("SELECT * FROM students WHERE id = ?", (student_id,)).fetchone()
    if row:
        return dict(row)
    conn.execute(
        "INSERT INTO students (id, name, preferred_language, default_personality) VALUES (?, ?, ?, ?)",
        (student_id, student_id.replace("-", " ").title(), "hi-IN", "intuition"),
    )
    return dict(conn.execute("SELECT * FROM students WHERE id = ?", (student_id,)).fetchone())


def _log_event(conn, student_id, topic, event_type, before, after, payload, now_iso=None) -> None:
    conn.execute(
        """
        INSERT INTO learning_feedback_events (
            student_id, topic, event_type, mastery_before, mastery_after, payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (student_id, topic, event_type, before, after, json.dumps(payload, ensure_ascii=False), now_iso or _iso(_utcnow())),
    )


def _mastery_map(conn, student_id: str) -> dict[str, dict[str, Any]]:
    rows = conn.execute("SELECT * FROM topic_mastery WHERE student_id = ?", (student_id,)).fetchall()
    return {r["topic"]: dict(r) for r in rows}


# ───────────────────────────── prerequisite root-cause trace ─────────────────────────────


def prerequisite_trace(mastery: dict[str, dict[str, Any]], topic: str) -> list[dict[str, Any]]:
    """Walk the prerequisite chain from ``topic`` down (AdaptEd DFS, static graph, no LLM)."""
    trace: list[dict[str, Any]] = []
    seen: set[str] = set()
    current: str | None = topic
    while current and current not in seen:
        seen.add(current)
        m = mastery.get(current)
        trace.append(
            {
                "topic": current,
                "status": m["status"] if m else "UNTESTED",
                "mastery": float(m["mastery_score"]) if m else None,
            }
        )
        prereqs = PREREQUISITES.get(current) or []
        current = prereqs[0] if prereqs else None
    return trace


def root_cause(trace: list[dict[str, Any]]) -> tuple[str, str | None]:
    """Return (deepest WEAK topic in the chain, first untested prerequisite or None)."""
    root = trace[0]["topic"] if trace else ""
    untested: str | None = None
    for node in trace[1:]:
        if node["status"] == "WEAK":
            root = node["topic"]
        elif node["status"] == "UNTESTED" and untested is None:
            untested = node["topic"]
            break  # can't see past a prerequisite we have no evidence on
        elif node["status"] in ("DEVELOPING", "MASTERED"):
            break  # this foundation holds; the gap is above it
    return root, untested


# ───────────────────────────── question selection (80/20) ─────────────────────────────


def _question_history(conn, student_id: str) -> tuple[set[str], set[str]]:
    """(currently-missed ids: latest attempt wrong, seen ids) for this student."""
    rows = conn.execute(
        """
        SELECT qa.question_id, qa.is_correct
        FROM question_attempts qa
        JOIN test_sessions ts ON ts.id = qa.session_id
        WHERE ts.student_id = ?
        ORDER BY qa.id ASC
        """,
        (student_id,),
    ).fetchall()
    latest: dict[str, int] = {}
    for r in rows:
        latest[r["question_id"]] = int(r["is_correct"])
    missed = {qid for qid, ok in latest.items() if not ok}
    return missed, set(latest)


def _priority(row: Any, stats: dict[str, Any]) -> float:
    """AdaptEd getQuestionsByPriority: (1 - successRate) * 0.6 + difficultyWeight * 0.4."""
    s = stats.get(row["id"])
    success = (s["correct"] / s["attempts"]) if s and s["attempts"] else 0.5
    return (1.0 - success) * 0.6 + DIFFICULTY_WEIGHT.get(row["difficulty"], 0.7) * 0.4


def _select_questions(
    conn,
    *,
    student_id: str,
    candidates: list[Any],
    mode: str,
    limit: int,
    target_topic: str | None,
    rng: random.Random,
) -> list[Any]:
    mastery = _mastery_map(conn, student_id)
    missed, seen = _question_history(conn, student_id)
    stats = {r["question_id"]: dict(r) for r in conn.execute("SELECT * FROM question_stats").fetchall()}

    def want_diff(topic: str) -> str:
        m = mastery.get(topic)
        return recommended_difficulty(float(m["mastery_score"]) if m else None, int(m["wrong_streak"]) if m else 0)

    if mode == "weak_retest":
        exclude = set()
        if target_topic:
            run = conn.execute(
                "SELECT card_question_id FROM remediation_runs WHERE student_id = ? AND topic = ? ORDER BY id DESC LIMIT 1",
                (student_id, target_topic),
            ).fetchone()
            if run and run["card_question_id"]:
                exclude.add(run["card_question_id"])  # don't re-ask the example the tutor just explained
        pool = [r for r in candidates if r["id"] not in exclude] or candidates
        if target_topic:
            on_topic = [r for r in pool if r["topic"] == target_topic]
            pool = on_topic or pool
        else:
            weak_order = sorted(mastery.values(), key=lambda m: (m["status"] != "WEAK", m["mastery_score"]))
            rank = {m["topic"]: i for i, m in enumerate(weak_order)}
            pool = sorted(pool, key=lambda r: rank.get(r["topic"], 999))
        missed_q = [r for r in pool if r["id"] in missed]
        rng.shuffle(missed_q)
        rest = [r for r in pool if r["id"] not in missed]
        rest.sort(key=lambda r: (r["difficulty"] != want_diff(r["topic"]), r["id"] in seen, rng.random()))
        chosen = missed_q[:1] + rest + missed_q[1:]  # at least one previously-missed question if any
        return _dedupe(chosen, limit)

    # diagnostic / topic_practice: exploit weak/developing topics, explore the rest.
    exploit, explore = [], []
    for r in candidates:
        m = mastery.get(r["topic"])
        needs_work = m is not None and m["status"] in ("WEAK", "DEVELOPING")
        if needs_work and (r["id"] in missed or (r["id"] not in seen and r["difficulty"] == want_diff(r["topic"]))):
            exploit.append(r)
        else:
            explore.append(r)
    exploit.sort(key=lambda r: (r["id"] not in missed, -_priority(r, stats), rng.random()))
    explore.sort(key=lambda r: (r["id"] in seen, r["difficulty"] != want_diff(r["topic"]), rng.random()))

    n_exploit = min(len(exploit), int(limit * EXPLOIT_SHARE)) if exploit else 0
    ordered = exploit[:n_exploit] + explore + exploit[n_exploit:]

    if mode != "diagnostic":
        return ordered[:limit]
    # Diagnostic: spread across distinct topics first, keeping the exploit/explore order.
    spread, topics = [], set()
    for r in ordered:
        if r["topic"] not in topics:
            spread.append(r)
            topics.add(r["topic"])
    return _dedupe(spread + ordered, limit)


def _dedupe(rows: list[Any], limit: int) -> list[Any]:
    out, ids = [], set()
    for r in rows:
        if r["id"] not in ids:
            out.append(r)
            ids.add(r["id"])
        if len(out) >= limit:
            break
    return out


def start_test_session(
    *,
    student_id: str,
    mode: str = "diagnostic",
    subject: str = "all",
    target_topic: str | None = None,
    count: int | None = None,
    difficulty: str | None = None,
    db_path: Path | None = None,
    rng: random.Random | None = None,
) -> dict[str, Any]:
    """Create a test session; questions picked with AdaptEd's 80/20 exploit/explore policy."""
    mode = mode if mode in ("diagnostic", "topic_practice", "weak_retest") else "diagnostic"
    default_count = 3 if mode == "weak_retest" else (5 if mode == "topic_practice" else 6)
    limit = max(1, min(12, count or default_count))
    rng = rng or _rng

    with connect(db_path) as conn:
        _ensure_student(conn, student_id)

        query = "SELECT * FROM questions WHERE 1=1"
        params: list[Any] = []
        if subject and subject != "all":
            query += " AND subject = ?"
            params.append(subject)
        if target_topic and mode == "topic_practice":
            query += " AND topic = ?"
            params.append(target_topic)
        if difficulty in ("easy", "medium", "hard") and mode != "weak_retest":
            query += " AND difficulty = ?"
            params.append(difficulty)

        candidates = list(conn.execute(query, params).fetchall())
        if not candidates:
            # Relax filters so the student always gets a playable test.
            fallback_q, fallback_p = "SELECT * FROM questions", []
            if subject and subject != "all":
                fallback_q += " WHERE subject = ?"
                fallback_p.append(subject)
            candidates = list(conn.execute(fallback_q, fallback_p).fetchall()) or list(
                conn.execute("SELECT * FROM questions").fetchall()
            )

        selected = _select_questions(
            conn,
            student_id=student_id,
            candidates=candidates,
            mode=mode,
            limit=limit,
            target_topic=target_topic,
            rng=rng,
        )

        session_id = f"tst-{uuid.uuid4().hex[:10]}"
        conn.execute(
            """
            INSERT INTO test_sessions (
                id, student_id, mode, subject, target_topic, total_questions, started_at, question_ids_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                session_id, student_id, mode, subject or "all", target_topic, len(selected), _iso(_utcnow()),
                json.dumps([r["id"] for r in selected]),
            ),
        )

        return {
            "session_id": session_id,
            "student_id": student_id,
            "mode": mode,
            "subject": subject or "all",
            "target_topic": target_topic,
            "questions": [_row_to_question(r, include_answer=False) for r in selected],
        }


# ───────────────────────────── self-learning teaching-strategy bandit ─────────────────────────────


def _strategy_rows(conn, student_id: str, scope: str) -> dict[str, dict[str, Any]]:
    rows = conn.execute(
        "SELECT * FROM teaching_strategy_stats WHERE student_id = ? AND scope = ?", (student_id, scope)
    ).fetchall()
    return {r["strategy"]: dict(r) for r in rows}


def rule_strategy(score: float, wrong_streak: int) -> str:
    """AdaptEd get_learning_strategy: score < 0.4 -> simplified; otherwise analogy-led."""
    base = "beginner" if score < 45.0 or wrong_streak >= 2 else "analogy"
    return f"{base}+socratic"


def choose_strategy(
    conn, student_id: str, topic: str, score: float, wrong_streak: int, rng: random.Random | None = None
) -> tuple[str, str]:
    """Epsilon-greedy pick. Returns (strategy, reason) with reason in explore|learned|default."""
    rng = rng or _rng
    rule = rule_strategy(score, wrong_streak)
    topic_rows = _strategy_rows(conn, student_id, topic)
    rows = topic_rows if any(r["pulls"] for r in topic_rows.values()) else _strategy_rows(conn, student_id, "*")
    if rng.random() < BANDIT_EPSILON:
        return rng.choice(STRATEGIES), "explore"

    def value(s: str) -> float:
        r = rows.get(s)
        if r and r["pulls"]:
            return float(r["q_value"])
        return RULE_PRIOR_BONUS if s == rule else 0.0

    best = max(value(s) for s in STRATEGIES)
    winners = [s for s in STRATEGIES if value(s) == best]
    pick = rule if rule in winners else rng.choice(winners)
    learned = any(r["pulls"] for r in rows.values()) and pick in rows and rows[pick]["pulls"] > 0
    return pick, ("learned" if learned else "default")


def _update_q(conn, student_id: str, scope: str, strategy: str, reward: float, now_iso: str) -> float:
    row = conn.execute(
        "SELECT pulls, q_value FROM teaching_strategy_stats WHERE student_id = ? AND scope = ? AND strategy = ?",
        (student_id, scope, strategy),
    ).fetchone()
    q_old = float(row["q_value"]) if row else 0.0
    pulls = (int(row["pulls"]) if row else 0) + 1
    q_new = round(q_old + BANDIT_ALPHA * (reward - q_old), 4)  # bandit.py update_q_value
    conn.execute(
        """
        INSERT INTO teaching_strategy_stats (student_id, scope, strategy, pulls, q_value, last_reward, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(student_id, scope, strategy) DO UPDATE SET
            pulls = excluded.pulls, q_value = excluded.q_value,
            last_reward = excluded.last_reward, updated_at = excluded.updated_at
        """,
        (student_id, scope, strategy, pulls, q_new, reward, now_iso),
    )
    return q_new


def _reward_strategy(conn, student_id: str, topic: str, mastery_after: float, now_iso: str) -> dict[str, Any] | None:
    """Close the open remediation run for ``topic`` and reward the strategy it used."""
    run = conn.execute(
        """
        SELECT * FROM remediation_runs
        WHERE student_id = ? AND topic = ? AND rewarded_at IS NULL
        ORDER BY id DESC LIMIT 1
        """,
        (student_id, topic),
    ).fetchone()
    if not run:
        return None
    gain = mastery_after - float(run["mastery_before"])
    reward = round(_clamp(gain / REWARD_SCALE, -1.0, 1.0), 4)
    q_topic = _update_q(conn, student_id, topic, run["strategy"], reward, now_iso)
    q_all = _update_q(conn, student_id, "*", run["strategy"], reward, now_iso)
    conn.execute(
        "UPDATE remediation_runs SET rewarded_at = ?, mastery_after = ?, reward = ? WHERE id = ?",
        (now_iso, mastery_after, reward, run["id"]),
    )
    return {
        "strategy": run["strategy"],
        "mastery_before": float(run["mastery_before"]),
        "mastery_after": mastery_after,
        "gain": round(gain, 1),
        "reward": reward,
        "q_value_topic": q_topic,
        "q_value_overall": q_all,
    }


# ───────────────────────────── grading + mastery update ─────────────────────────────


def _grade_answer(row: Any, selected_opt: int | None) -> tuple[int, str | None]:
    """(is_correct 0/1, detected misconception or None) for one answer to one question row."""
    is_correct = int(selected_opt is not None and int(selected_opt) == int(row["correct_option"]))
    if is_correct:
        return 1, None
    misconceptions = json.loads(row["misconceptions_json"] or "{}")
    if selected_opt is not None and str(selected_opt) in misconceptions:
        return 0, misconceptions[str(selected_opt)]
    if selected_opt is None:
        return 0, f"Skipped or ran out of time on {row['subtopic']}."
    if misconceptions:
        return 0, next(iter(misconceptions.values()))
    return 0, f"Missed core concept in {row['subtopic']}."


def check_answer(
    *,
    session_id: str,
    question_id: str,
    selected_option: int | None,
    db_path: Path | None = None,
) -> dict[str, Any]:
    """Instant per-question feedback for the Voice Quiz (Duolingo-style).

    Read-only: nothing is written here. Mastery, attempts and feedback events are still
    recorded once, by evaluate_test_submission, when the whole test is submitted.
    """
    with connect(db_path) as conn:
        session = conn.execute("SELECT * FROM test_sessions WHERE id = ?", (session_id,)).fetchone()
        if not session:
            raise ValueError(f"Unknown test session: {session_id}")
        if session["completed_at"]:
            raise ValueError(f"Test session already submitted: {session_id}")
        served = json.loads(session["question_ids_json"] or "null")
        if served is not None and question_id not in served:
            raise ValueError(f"Question {question_id} is not part of session {session_id}")
        row = conn.execute("SELECT * FROM questions WHERE id = ?", (question_id,)).fetchone()
        if not row:
            raise ValueError(f"Unknown question: {question_id}")
        is_correct, misconception = _grade_answer(row, selected_option)
        return {
            "question_id": question_id,
            "topic": row["topic"],
            "selected_option": selected_option,
            "correct_option": int(row["correct_option"]),
            "is_correct": bool(is_correct),
            "explanation_simple": row["explanation_simple"],
            "detected_misconception": misconception,
        }


def evaluate_test_submission(
    *,
    session_id: str,
    answers: list[dict[str, Any]],
    db_path: Path | None = None,
) -> dict[str, Any]:
    """Grade answers, update topic_mastery (EMA), trace root causes, reward strategies, log events."""
    with connect(db_path) as conn:
        session = conn.execute("SELECT * FROM test_sessions WHERE id = ?", (session_id,)).fetchone()
        if not session:
            raise ValueError(f"Unknown test session: {session_id}")
        if session["completed_at"]:
            raise ValueError(f"Test session already submitted: {session_id}")
        student_id = session["student_id"]
        mode = session["mode"]

        q_ids = [a["question_id"] for a in answers if a.get("question_id")]
        q_rows = {}
        if q_ids:
            placeholders = ",".join("?" for _ in q_ids)
            for row in conn.execute(f"SELECT * FROM questions WHERE id IN ({placeholders})", q_ids).fetchall():
                q_rows[row["id"]] = row

        graded_items: list[dict[str, Any]] = []
        topic_buckets: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
        correct_total = 0
        input_counts = {"voice": 0, "tap": 0}
        now_iso = _iso(_utcnow())

        for ans in answers:
            qid = ans.get("question_id")
            row = q_rows.get(qid)
            if not row:
                continue
            selected_opt = ans.get("selected_option")
            time_sec = max(0.0, float(ans.get("time_spent_sec") or 0.0))
            input_mode = "voice" if ans.get("input_mode") == "voice" else "tap"
            is_correct, detected_misc = _grade_answer(row, selected_opt)
            correct_total += is_correct
            input_counts[input_mode] += 1

            conn.execute(
                """
                INSERT INTO question_attempts (
                    session_id, question_id, selected_option, is_correct, time_spent_sec, detected_misconception,
                    created_at, input_mode
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (session_id, qid, selected_opt, is_correct, time_sec, detected_misc, now_iso, input_mode),
            )
            conn.execute(
                """
                INSERT INTO question_stats (question_id, attempts, correct, total_time_sec, last_used_at)
                VALUES (?, 1, ?, ?, ?)
                ON CONFLICT(question_id) DO UPDATE SET
                    attempts = attempts + 1,
                    correct = correct + excluded.correct,
                    total_time_sec = total_time_sec + excluded.total_time_sec,
                    last_used_at = excluded.last_used_at
                """,
                (qid, is_correct, time_sec, now_iso),
            )

            item = {
                "question_id": qid,
                "id": qid,
                "subject": row["subject"],
                "topic": row["topic"],
                "subtopic": row["subtopic"],
                "difficulty": row["difficulty"],
                "prompt": row["prompt"],
                "options": json.loads(row["options_json"] or "[]"),
                "simple_hint": row["simple_hint"],
                "concept_tag": row["concept_tag"],
                "selected_option": selected_opt,
                "correct_option": int(row["correct_option"]),
                "is_correct": bool(is_correct),
                "time_spent_sec": round(time_sec, 1),
                "explanation_simple": row["explanation_simple"],
                "detected_misconception": detected_misc,
                "input_mode": input_mode,
                "keyterms": json.loads(row["keyterms_json"] or "[]"),
                "whiteboard_card": json.loads(row["whiteboard_card_json"] or "{}"),
            }
            graded_items.append(item)
            topic_buckets[(row["subject"], row["topic"])].append(item)

        total_q = len(graded_items) or 1
        score_pct = round((correct_total / total_q) * 100.0, 1)

        conn.execute(
            """
            UPDATE test_sessions
            SET total_questions = ?, correct_count = ?, score_pct = ?, completed_at = ?
            WHERE id = ?
            """,
            (len(graded_items), correct_total, score_pct, now_iso, session_id),
        )

        topic_results: list[dict[str, Any]] = []
        weak_topics: list[dict[str, Any]] = []
        events_logged: list[dict[str, Any]] = []
        strategy_updates: list[dict[str, Any]] = []

        for (subject, topic), items in topic_buckets.items():
            existing = conn.execute(
                "SELECT * FROM topic_mastery WHERE student_id = ? AND subject = ? AND topic = ?",
                (student_id, subject, topic),
            ).fetchone()

            # Weighted batch score: slow correct answers get a slight penalty.
            weighted_sum = 0.0
            wrong_in_batch = 0
            streak = int(existing["wrong_streak"]) if existing else 0
            last_misc = existing["last_misconception"] if existing else None
            misconceptions_found: list[str] = []

            for it in items:
                if it["is_correct"]:
                    speed_factor = 0.90 if it["time_spent_sec"] > SLOW_RESPONSE_SEC else 1.0
                    weighted_sum += 100.0 * speed_factor
                    streak = 0
                else:
                    wrong_in_batch += 1
                    streak += 1
                    if it["detected_misconception"]:
                        last_misc = it["detected_misconception"]
                        misconceptions_found.append(it["detected_misconception"])

            batch_score = weighted_sum / len(items)
            batch_correct = len(items) - wrong_in_batch
            batch_time = sum(it["time_spent_sec"] for it in items)

            prior_score = float(existing["mastery_score"]) if existing else None
            if prior_score is None:
                new_score = round(batch_score, 1)
                new_attempts = len(items)
                new_correct = batch_correct
                new_avg_time = round(batch_time / len(items), 1)
            else:
                new_score = round(EMA_ALPHA * batch_score + (1.0 - EMA_ALPHA) * prior_score, 1)
                new_attempts = int(existing["attempts_count"]) + len(items)
                new_correct = int(existing["correct_count"]) + batch_correct
                new_avg_time = round(
                    (float(existing["avg_time_sec"]) * int(existing["attempts_count"]) + batch_time) / max(1, new_attempts), 1
                )

            # Repeated misses in a row cost extra (AdaptEd "repeated mistakes" signal).
            if streak >= 2:
                new_score = round(max(0.0, new_score - 6.0), 1)

            status = classify_mastery(new_score, streak)
            next_review = next_review_timestamp(status, new_attempts)

            conn.execute(
                """
                INSERT INTO topic_mastery (
                    student_id, subject, topic, mastery_score, status,
                    attempts_count, correct_count, wrong_streak, avg_time_sec,
                    last_misconception, last_tested_at, next_review_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(student_id, subject, topic) DO UPDATE SET
                    mastery_score = excluded.mastery_score,
                    status = excluded.status,
                    attempts_count = excluded.attempts_count,
                    correct_count = excluded.correct_count,
                    wrong_streak = excluded.wrong_streak,
                    avg_time_sec = excluded.avg_time_sec,
                    last_misconception = excluded.last_misconception,
                    last_tested_at = excluded.last_tested_at,
                    next_review_at = excluded.next_review_at,
                    updated_at = excluded.updated_at
                """,
                (student_id, subject, topic, new_score, status, new_attempts, new_correct, streak,
                 new_avg_time, last_misc, now_iso, next_review, now_iso),
            )

            strategy_update = None
            if mode == "weak_retest":
                strategy_update = _reward_strategy(conn, student_id, topic, new_score, now_iso)
                if strategy_update:
                    strategy_updates.append({"topic": topic, **strategy_update})

            if mode == "weak_retest" and prior_score is not None:
                event_type = "retest_improved" if new_score > prior_score else "retest_no_gain"
            elif status == "WEAK":
                event_type = "weak_topic_flagged"
            else:
                event_type = "test_evaluated"

            _log_event(
                conn, student_id, topic, event_type, prior_score, new_score,
                {
                    "session_id": session_id,
                    "mode": mode,
                    "input_modes": dict(input_counts),
                    "batch_accuracy": round((batch_correct / len(items)) * 100.0, 1),
                    "status": status,
                    "misconception": last_misc,
                    "next_difficulty": recommended_difficulty(new_score, streak),
                    **({"strategy": strategy_update["strategy"], "reward": strategy_update["reward"]} if strategy_update else {}),
                },
                now_iso,
            )
            events_logged.append({"topic": topic, "event_type": event_type, "mastery_before": prior_score, "mastery_after": new_score})

            summary = {
                "subject": subject,
                "topic": topic,
                "correct": batch_correct,
                "total": len(items),
                "accuracy_pct": round((batch_correct / len(items)) * 100.0, 1),
                "mastery_before": prior_score,
                "mastery_after": new_score,
                "delta": round(new_score - (prior_score if prior_score is not None else batch_score), 1),
                "status": status,
                "wrong_streak": streak,
                "next_difficulty": recommended_difficulty(new_score, streak),
                "next_review_at": next_review,
                "misconceptions": misconceptions_found,
                "last_misconception": last_misc,
                "strategy_update": strategy_update,
            }
            topic_results.append(summary)
            if status == "WEAK" or misconceptions_found:
                weak_topics.append(summary)

        # Root-cause tracing runs after every topic in this test is updated.
        mastery = _mastery_map(conn, student_id)
        prereq_checks: list[str] = []
        for t in weak_topics:
            trace = prerequisite_trace(mastery, t["topic"])
            root, untested = root_cause(trace)
            t["prerequisite_trace"] = trace
            t["root_topic"] = root
            t["prereq_check"] = untested
            if untested and untested not in prereq_checks:
                prereq_checks.append(untested)
                _log_event(
                    conn, student_id, untested, "prereq_check_recommended", None, None,
                    {"because_of": t["topic"], "session_id": session_id}, now_iso,
                )

        weak_topics.sort(key=lambda t: (0 if t["status"] == "WEAK" else 1, t["mastery_after"]))
        top = weak_topics[0] if weak_topics else None
        root_topic = top["root_topic"] if top else None
        if top and root_topic and root_topic != top["topic"]:
            summary_text = (
                f"Your {top['topic']} mistakes trace back to {root_topic}. "
                f"Fix {root_topic} first in simplified voice mode, then take a 3-question retest."
            )
        elif top and top.get("prereq_check"):
            summary_text = (
                f"Focus on {top['topic']} in simplified voice mode. We haven't tested its foundation "
                f"({top['prereq_check']}) yet — a 2-question check will show if the gap starts there."
            )
        elif top:
            summary_text = f"Focus on {top['topic']} in simplified voice mode first, then take a 3-question verification retest."
        else:
            summary_text = "Strong mastery across all tested topics! Ready for harder practice."

        return {
            "session_id": session_id,
            "student_id": student_id,
            "mode": mode,
            "total_questions": len(graded_items),
            "correct_count": correct_total,
            "score_pct": score_pct,
            "topic_results": topic_results,
            "weak_topics": weak_topics,
            "graded_items": graded_items,
            "input_modes": input_counts,
            "feedback_events": events_logged,
            "strategy_updates": strategy_updates,
            "remediation_plan": {
                "recommended_topic": root_topic,
                "weak_topic": top["topic"] if top else None,
                "action": "voice_remediation" if top else "advance_difficulty",
                "prerequisite_trace": top["prerequisite_trace"] if top else [],
                "prereq_check": {"topic": top["prereq_check"], "mode": "topic_practice", "count": 2}
                if top and top.get("prereq_check")
                else None,
                "summary": summary_text,
            },
        }


# ───────────────────────────── remediation payload ─────────────────────────────


_KEYTERM_DOMAIN = {"calculus": "physics"}  # stem_brain keyterm domains have no separate calculus set


def build_remediation_context(
    *,
    student_id: str,
    topic: str,
    mark_started: bool = True,
    db_path: Path | None = None,
    rng: random.Random | None = None,
) -> dict[str, Any]:
    """Build a ready-to-inject Remediation Payload for stem_brain & the Live Studio whiteboard."""
    with connect(db_path) as conn:
        student = _ensure_student(conn, student_id)
        mastery_all = _mastery_map(conn, student_id)
        mastery = mastery_all.get(topic)

        # Most recently missed question for this topic seeds the misconception card.
        missed = conn.execute(
            """
            SELECT q.*, qa.detected_misconception
            FROM question_attempts qa
            JOIN test_sessions ts ON ts.id = qa.session_id
            JOIN questions q ON q.id = qa.question_id
            WHERE ts.student_id = ? AND q.topic = ? AND qa.is_correct = 0
            ORDER BY qa.id DESC
            LIMIT 1
            """,
            (student_id, topic),
        ).fetchone()

        if missed:
            q_row = missed
            claimed = missed["detected_misconception"] or "Misunderstood the core rule in the test."
        else:
            q_row = conn.execute(
                "SELECT * FROM questions WHERE topic = ? ORDER BY CASE difficulty WHEN 'easy' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END LIMIT 1",
                (topic,),
            ).fetchone()
            claimed = (mastery["last_misconception"] if mastery else None) or f"Needs simpler intuition for {topic}."

        subject = q_row["subject"] if q_row else (mastery["subject"] if mastery else "general_stem")
        correction = q_row["explanation_simple"] if q_row else f"Let's break {topic} down step by step with an everyday analogy."
        keyterms = json.loads(q_row["keyterms_json"]) if q_row else [topic]
        card = json.loads(q_row["whiteboard_card_json"]) if q_row else {
            "card_type": "formula_card",
            "title": topic,
            "latex": "\\text{Core concept review}",
            "highlight_term": None,
            "note": correction,
            "follow_ups": ["Give an everyday analogy", "Quiz me with 1 question"],
        }
        card["misconception_alert"] = {"claimed": claimed, "correction": correction}

        score = float(mastery["mastery_score"]) if mastery else 40.0
        streak = int(mastery["wrong_streak"]) if mastery else 0
        strategy, reason = choose_strategy(conn, student_id, topic, score, streak, rng)
        personality, socratic = parse_strategy(strategy)

        trace = prerequisite_trace(mastery_all, topic)
        weak_prereqs = [n["topic"] for n in trace[1:] if n["status"] == "WEAK"]
        foundation = (
            f" Their gap also shows in the prerequisite {weak_prereqs[0]}, so start from that foundation before {topic}."
            if weak_prereqs
            else ""
        )
        style = "everyday analogies" if personality == "analogy" else "the simplest possible words and one tiny example"
        checkins = " and gentle Socratic check-ins" if socratic else ""
        lang = student["preferred_language"] or "hi-IN"
        lang_label = {
            "hi-IN": "Hinglish (simple Hindi + English STEM terms)",
            "mr-IN": "Marathi-English (simple Marathi + English STEM terms)",
            "ta-IN": "Tamil-English (simple Tamil + English STEM terms)",
            "en-IN": "simple Indian English",
        }.get(lang, "simple Hinglish/regional-English")
        instructions = (
            f"[Weak-topic remediation] The student struggled with {topic} in a test and had the misconception "
            f"'{claimed}'.{foundation} Explain it from first principles in {lang_label} using "
            f"{style}, short 2-sentence chunks{checkins}. Correct the misconception explicitly."
        )
        starter_by_lang = {
            "hi-IN": f"Mujhe {topic} bahut aasaan shabdon aur real-life example se samjhao. Test mein mera confusion tha: {claimed}",
            "mr-IN": f"Mala {topic} khup soppya bhashet ani real-life udaharan deun samjava. Test madhe maza confusion hota: {claimed}",
            "ta-IN": f"Enakku {topic} romba simple words-la real-life example-oda explain pannunga. Test-la en confusion: {claimed}",
            "en-IN": f"Explain {topic} to me in very simple words, starting from the basics. My confusion in the test was: {claimed}",
        }

        if mark_started:
            now_iso = _iso(_utcnow())
            # An earlier run on this topic that never reached a retest is abandoned (no reward).
            conn.execute(
                "UPDATE remediation_runs SET rewarded_at = ? WHERE student_id = ? AND topic = ? AND rewarded_at IS NULL",
                (now_iso, student_id, topic),
            )
            conn.execute(
                """
                INSERT INTO remediation_runs (student_id, topic, strategy, card_question_id, mastery_before, started_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (student_id, topic, strategy, q_row["id"] if q_row else None, score, now_iso),
            )
            _log_event(
                conn, student_id, topic, "voice_remediation_started", score, score,
                {"claimed": claimed, "personality": personality, "socratic": socratic, "strategy": strategy, "strategy_reason": reason},
                now_iso,
            )

        return {
            "student_id": student_id,
            "preferred_language": student["preferred_language"],
            "subject": subject,
            "topic": topic,
            "mastery_score": score,
            "claimed_misconception": claimed,
            "simple_correction": correction,
            "tutor_instructions": instructions,
            "strategy": strategy,
            "strategy_reason": reason,
            "prerequisite_trace": trace,
            "mode_update": {"personality": personality, "socratic": socratic},
            "keyterms_update": {"topic": _KEYTERM_DOMAIN.get(subject, subject), "keyterms": keyterms},
            "ui_morph": {"card": card},
            "starter_prompt": starter_by_lang.get(lang, starter_by_lang["en-IN"]),
        }


def complete_remediation(
    *,
    student_id: str,
    topic: str,
    notes: str = "",
    db_path: Path | None = None,
) -> dict[str, Any]:
    """Record voice remediation completion and queue a 3-question weak_retest."""
    with connect(db_path) as conn:
        mastery = conn.execute(
            "SELECT * FROM topic_mastery WHERE student_id = ? AND topic = ? ORDER BY updated_at DESC LIMIT 1",
            (student_id, topic),
        ).fetchone()
        score = float(mastery["mastery_score"]) if mastery else 40.0
        subject = mastery["subject"] if mastery else "all"
        now_iso = _iso(_utcnow())
        run = conn.execute(
            "SELECT id, strategy FROM remediation_runs WHERE student_id = ? AND topic = ? AND rewarded_at IS NULL ORDER BY id DESC LIMIT 1",
            (student_id, topic),
        ).fetchone()
        if run:
            conn.execute("UPDATE remediation_runs SET completed_at = ? WHERE id = ?", (now_iso, run["id"]))
        _log_event(
            conn, student_id, topic, "voice_remediation_completed", score, score,
            {"notes": notes, "strategy": run["strategy"] if run else None}, now_iso,
        )
    return {
        "status": "completed",
        "student_id": student_id,
        "topic": topic,
        "recommended_retest": {"mode": "weak_retest", "subject": subject, "target_topic": topic, "count": 3},
    }


# ───────────────────────────── profile ─────────────────────────────


def _topic_trends(event_rows: list[dict[str, Any]]) -> dict[str, str]:
    """improving / declining / stable from the last 3 mastery snapshots per topic (±10 pts)."""
    history: dict[str, list[float]] = defaultdict(list)
    for e in sorted(event_rows, key=lambda r: r["id"]):
        if e["mastery_after"] is not None and e["event_type"] in (
            "test_evaluated", "weak_topic_flagged", "retest_improved", "retest_no_gain"
        ):
            history[e["topic"]].append(float(e["mastery_after"]))
    trends = {}
    for topic, scores in history.items():
        recent = scores[-3:]
        if len(recent) < 2:
            trends[topic] = "stable"
        elif recent[-1] > recent[0] + 10:
            trends[topic] = "improving"
        elif recent[-1] < recent[0] - 10:
            trends[topic] = "declining"
        else:
            trends[topic] = "stable"
    return trends


def get_student_profile(student_id: str, db_path: Path | None = None) -> dict[str, Any]:
    """Full mastery profile, ranked weak topics, loop events and what teaching style works."""
    with connect(db_path) as conn:
        student = _ensure_student(conn, student_id)
        all_events = [
            {**dict(r), "payload": json.loads(r["payload_json"] or "{}")}
            for r in conn.execute(
                "SELECT * FROM learning_feedback_events WHERE student_id = ? ORDER BY id DESC LIMIT 200",
                (student_id,),
            ).fetchall()
        ]
        for e in all_events:
            e.pop("payload_json", None)
        trends = _topic_trends(all_events)

        mastery_all = _mastery_map(conn, student_id)
        mastery_rows = sorted(mastery_all.values(), key=lambda m: m["mastery_score"])
        for m in mastery_rows:
            m["trend"] = trends.get(m["topic"], "stable")
            m["prerequisites"] = PREREQUISITES.get(m["topic"], [])
            if m["status"] == "WEAK":
                root, untested = root_cause(prerequisite_trace(mastery_all, m["topic"]))
                m["root_topic"] = root
                m["prereq_check"] = untested

        session_rows = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM test_sessions WHERE student_id = ? AND completed_at IS NOT NULL ORDER BY completed_at DESC LIMIT 12",
                (student_id,),
            ).fetchall()
        ]
        strategy_rows = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM teaching_strategy_stats WHERE student_id = ? ORDER BY scope, q_value DESC",
                (student_id,),
            ).fetchall()
        ]
        overall = [r for r in strategy_rows if r["scope"] == "*"]
        best_overall = max(overall, key=lambda r: r["q_value"]) if overall else None
        best_by_topic: dict[str, dict[str, Any]] = {}
        for r in strategy_rows:
            if r["scope"] != "*" and (r["scope"] not in best_by_topic or r["q_value"] > best_by_topic[r["scope"]]["q_value"]):
                best_by_topic[r["scope"]] = r

        weak_topics = [m for m in mastery_rows if m["status"] == "WEAK"]
        developing = [m for m in mastery_rows if m["status"] == "DEVELOPING"]
        mastered = [m for m in mastery_rows if m["status"] == "MASTERED"]
        avg_mastery = round(sum(float(m["mastery_score"]) for m in mastery_rows) / len(mastery_rows), 1) if mastery_rows else 0.0
        total_attempts = sum(int(m["attempts_count"]) for m in mastery_rows)
        total_correct = sum(int(m["correct_count"]) for m in mastery_rows)

        return {
            "student": student,
            "stats": {
                "overall_mastery": avg_mastery,
                "tests_completed": len(session_rows),
                "total_questions_answered": total_attempts,
                "overall_accuracy_pct": round((total_correct / total_attempts) * 100.0, 1) if total_attempts else 0.0,
                "weak_count": len(weak_topics),
                "developing_count": len(developing),
                "mastered_count": len(mastered),
            },
            "topic_mastery": mastery_rows,
            "weak_topics": weak_topics,
            "recent_sessions": session_rows,
            "feedback_events": all_events[:30],
            "strategy_stats": {
                "overall": overall,
                "best_overall": best_overall,
                "best_by_topic": best_by_topic,
            },
            "prerequisites": PREREQUISITES,
        }
