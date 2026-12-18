"""Adaptive Test Mode / learning_db: schema, mastery engine, self-learning loop, voice wiring."""

import json
import random
import sqlite3
from pathlib import Path

import pytest

from learning_db import db as ldb
from learning_db import mastery_engine as me
from learning_db.seed_questions import PREREQUISITES, SEED_QUESTIONS

BANK = {q["id"]: q for q in SEED_QUESTIONS}
KVL = "Kirchhoff's Laws (KVL/KCL)"
OHM = "Ohm's Law & Sign Convention"
RC = "RC Circuits & Time Constant"


@pytest.fixture
def dbp(tmp_path) -> Path:
    path = tmp_path / "learning.db"
    ldb.init_db(path)
    return path


def answer_all(session, *, correct: bool, t: float = 10.0):
    out = []
    for q in session["questions"]:
        right = BANK[q["id"]]["correct_option"]
        out.append({"question_id": q["id"], "selected_option": right if correct else (right + 1) % 4, "time_spent_sec": t})
    return out


def run_test(dbp, *, correct: bool, rng=None, **kw):
    s = me.start_test_session(student_id="s1", db_path=dbp, rng=rng or random.Random(0), **kw)
    return s, me.evaluate_test_submission(session_id=s["session_id"], answers=answer_all(s, correct=correct), db_path=dbp)


# ─── schema / seed ───────────────────────────────────────────────────────────


def test_bank_is_well_formed():
    assert len(SEED_QUESTIONS) >= 48
    topics = {q["topic"] for q in SEED_QUESTIONS}
    for q in SEED_QUESTIONS:
        assert 0 <= q["correct_option"] < len(q["options"])
        assert str(q["correct_option"]) not in q["misconceptions"], q["id"]
        assert q["simple_hint"] and q["explanation_simple"] and q["keyterms"]
        assert q["whiteboard_card"]["card_type"] in ("formula_card", "code_highlight", "mini_plot")
    for topic, prereqs in PREREQUISITES.items():
        assert topic in topics and all(p in topics for p in prereqs)
    # options were shuffled: the answer is not always in the same slot
    assert len({q["correct_option"] for q in SEED_QUESTIONS}) == 4


def test_init_is_idempotent_and_keeps_progress(dbp):
    run_test(dbp, correct=False, mode="topic_practice", target_topic=KVL)
    before = ldb.table_counts(dbp)
    ldb.init_db(dbp)  # second start: re-seed must not wipe student data
    after = ldb.table_counts(dbp)
    assert after == before
    assert after["questions"] == len(SEED_QUESTIONS)
    with sqlite3.connect(dbp) as c:
        assert c.execute("PRAGMA user_version").fetchone()[0] == ldb.SCHEMA_VERSION


def test_v1_database_migrates_event_check(tmp_path):
    path = tmp_path / "v1.db"
    with sqlite3.connect(path) as c:
        c.execute(
            """CREATE TABLE learning_feedback_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT, student_id TEXT NOT NULL, topic TEXT NOT NULL,
                event_type TEXT NOT NULL CHECK (event_type IN ('test_evaluated')),
                mastery_before REAL, mastery_after REAL, payload_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL DEFAULT (datetime('now')))"""
        )
        c.execute("INSERT INTO learning_feedback_events (student_id, topic, event_type) VALUES ('demo-student', 'x', 'test_evaluated')")
    ldb.init_db(path)
    with sqlite3.connect(path) as c:
        assert c.execute("SELECT COUNT(*) FROM learning_feedback_events").fetchone()[0] == 1
        c.execute("INSERT INTO learning_feedback_events (student_id, topic, event_type) VALUES ('demo-student', 'x', 'retest_no_gain')")


# ─── mastery rules ───────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "score,streak,status",
    [(54.9, 0, "WEAK"), (55, 0, "DEVELOPING"), (79.9, 0, "DEVELOPING"), (80, 0, "MASTERED"), (95, 2, "WEAK")],
)
def test_classify_thresholds(score, streak, status):
    assert me.classify_mastery(score, streak) == status


def test_ema_update_and_status(dbp):
    _, r1 = run_test(dbp, correct=False, mode="topic_practice", target_topic=OHM, count=2)
    t1 = r1["topic_results"][0]
    assert t1["mastery_before"] is None and t1["mastery_after"] == 0.0 and t1["status"] == "WEAK"
    _, r2 = run_test(dbp, correct=True, mode="topic_practice", target_topic=OHM, count=2)
    t2 = r2["topic_results"][0]
    assert t2["mastery_before"] == 0.0
    assert t2["mastery_after"] == pytest.approx(me.EMA_ALPHA * 100, abs=0.1)  # 0.55*100 + 0.45*0
    assert t2["status"] == "DEVELOPING"


def test_skipped_answer_is_wrong_with_message(dbp):
    s = me.start_test_session(student_id="s1", mode="topic_practice", target_topic=OHM, count=1, db_path=dbp)
    r = me.evaluate_test_submission(
        session_id=s["session_id"], answers=[{"question_id": s["questions"][0]["id"], "selected_option": None}], db_path=dbp
    )
    assert r["graded_items"][0]["is_correct"] is False
    assert "Skipped" in r["graded_items"][0]["detected_misconception"]


def test_double_submit_rejected(dbp):
    s, _ = run_test(dbp, correct=True, mode="topic_practice", target_topic=OHM, count=1)
    with pytest.raises(ValueError, match="already submitted"):
        me.evaluate_test_submission(session_id=s["session_id"], answers=answer_all(s, correct=True), db_path=dbp)


# ─── selection ───────────────────────────────────────────────────────────────


def test_diagnostic_spreads_topics(dbp):
    s = me.start_test_session(student_id="s1", mode="diagnostic", db_path=dbp, rng=random.Random(3))
    topics = [q["topic"] for q in s["questions"]]
    assert len(topics) == 6 and len(set(topics)) == 6
    assert "correct_option" not in s["questions"][0]  # answers never leave the server before grading


def test_practice_reserves_missed_questions(dbp):
    s1, _ = run_test(dbp, correct=False, mode="topic_practice", target_topic=KVL, count=2)
    missed = {q["id"] for q in s1["questions"]}
    s2 = me.start_test_session(student_id="s1", mode="topic_practice", target_topic=KVL, count=3, db_path=dbp, rng=random.Random(9))
    assert missed & {q["id"] for q in s2["questions"]}, "80% exploit share should re-serve previously missed items"


def test_weak_retest_targets_topic_and_skips_card_question(dbp):
    run_test(dbp, correct=False, mode="topic_practice", target_topic=KVL, count=2)
    ctx = me.build_remediation_context(student_id="s1", topic=KVL, db_path=dbp, rng=random.Random(1))
    with sqlite3.connect(dbp) as c:
        card_q = c.execute("SELECT card_question_id FROM remediation_runs ORDER BY id DESC").fetchone()[0]
    s = me.start_test_session(student_id="s1", mode="weak_retest", target_topic=KVL, db_path=dbp, rng=random.Random(2))
    ids = [q["id"] for q in s["questions"]]
    assert len(ids) == 3 and all(BANK[i]["topic"] == KVL for i in ids)
    assert card_q not in ids
    assert ctx["ui_morph"]["card"]["misconception_alert"]["claimed"]


# ─── prerequisite root cause ─────────────────────────────────────────────────


def test_untested_prerequisite_suggests_foundation_check(dbp):
    _, r = run_test(dbp, correct=False, mode="topic_practice", target_topic=KVL, count=2)
    plan = r["remediation_plan"]
    assert plan["weak_topic"] == KVL
    assert [n["topic"] for n in plan["prerequisite_trace"]] == [KVL, OHM]
    assert plan["prereq_check"] == {"topic": OHM, "mode": "topic_practice", "count": 2}


def test_weak_prerequisite_becomes_root_cause(dbp):
    run_test(dbp, correct=False, mode="topic_practice", target_topic=OHM, count=2)
    _, r = run_test(dbp, correct=False, mode="topic_practice", target_topic=RC, count=2)
    # RC -> KVL (untested) stops the trace: we can't see past missing evidence.
    assert r["remediation_plan"]["recommended_topic"] == RC
    run_test(dbp, correct=False, mode="topic_practice", target_topic=KVL, count=2)
    _, r = run_test(dbp, correct=False, mode="topic_practice", target_topic=RC, count=2)
    assert r["remediation_plan"]["recommended_topic"] == OHM  # RC -> KVL (weak) -> Ohm (weak)
    ctx = me.build_remediation_context(student_id="s1", topic=KVL, db_path=dbp)
    assert OHM in ctx["tutor_instructions"]


# ─── self-learning bandit ────────────────────────────────────────────────────


class FixedRng(random.Random):
    """random() always returns ``value`` (>= epsilon means exploit)."""

    def __init__(self, value):
        super().__init__(0)
        self.value = value

    def random(self):
        return self.value


def test_strategy_rewarded_by_retest_gain(dbp):
    run_test(dbp, correct=False, mode="topic_practice", target_topic=KVL, count=2)
    ctx = me.build_remediation_context(student_id="s1", topic=KVL, db_path=dbp, rng=FixedRng(0.9))
    assert ctx["strategy"] == "beginner+socratic" and ctx["strategy_reason"] == "default"
    assert ctx["mode_update"] == {"personality": "beginner", "socratic": True}
    assert ctx["keyterms_update"]["topic"] == "circuits"
    me.complete_remediation(student_id="s1", topic=KVL, db_path=dbp)
    _, r = run_test(dbp, correct=True, mode="weak_retest", target_topic=KVL)
    up = r["strategy_updates"][0]
    assert up["strategy"] == "beginner+socratic" and up["reward"] == 1.0
    assert up["q_value_overall"] == pytest.approx(me.BANDIT_ALPHA)
    assert r["feedback_events"][0]["event_type"] == "retest_improved"
    prof = me.get_student_profile("s1", db_path=dbp)
    assert prof["strategy_stats"]["best_overall"]["strategy"] == "beginner+socratic"
    # Next remediation on another topic exploits what was learned for this student.
    run_test(dbp, correct=False, mode="topic_practice", target_topic=OHM, count=2)
    nxt = me.build_remediation_context(student_id="s1", topic=OHM, db_path=dbp, rng=FixedRng(0.9))
    assert nxt["strategy"] == "beginner+socratic" and nxt["strategy_reason"] == "learned"


def test_failed_style_is_penalised(dbp):
    run_test(dbp, correct=False, mode="topic_practice", target_topic=KVL, count=2)
    run_test(dbp, correct=True, mode="topic_practice", target_topic=KVL, count=1)  # mastery up a bit
    me.build_remediation_context(student_id="s1", topic=KVL, db_path=dbp, rng=FixedRng(0.9))
    _, r = run_test(dbp, correct=False, mode="weak_retest", target_topic=KVL)
    up = r["strategy_updates"][0]
    assert up["reward"] < 0 and r["feedback_events"][0]["event_type"] == "retest_no_gain"


def test_trend_from_history(dbp):
    run_test(dbp, correct=False, mode="topic_practice", target_topic=OHM, count=2)
    run_test(dbp, correct=True, mode="topic_practice", target_topic=OHM, count=2)
    prof = me.get_student_profile("s1", db_path=dbp)
    assert prof["topic_mastery"][0]["trend"] == "improving"


# ─── REST routes (FastAPI, run_db off the event loop) ────────────────────────


def test_rest_routes_roundtrip(tmp_path, monkeypatch):
    fastapi = pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    from learning_db.learning_routes import mount_learning_routes

    monkeypatch.setenv("LEARNING_DB_PATH", str(tmp_path / "api.db"))
    app = fastapi.FastAPI()
    mount_learning_routes(app)
    client = TestClient(app)
    assert client.get("/api/learning/health").json()["ok"] is True
    s = client.post("/api/learning/tests/start", json={"student_id": "s1", "mode": "topic_practice", "target_topic": KVL, "count": 2}).json()
    r = client.post(f"/api/learning/tests/{s['session_id']}/submit", json={"answers": answer_all(s, correct=False)})
    assert r.status_code == 200 and r.json()["weak_topics"]
    assert client.post(f"/api/learning/tests/{s['session_id']}/submit", json={"answers": []}).status_code == 409
    ctx = client.post("/api/learning/remediation/context", json={"student_id": "s1", "topic": KVL}).json()
    assert ctx["ui_morph"]["card"]["misconception_alert"]
    done = client.post("/api/learning/remediation/complete", json={"student_id": "s1", "topic": KVL}).json()
    assert done["recommended_retest"]["count"] == 3
    prof = client.get("/api/learning/profile/s1").json()
    assert prof["stats"]["weak_count"] >= 1


# ─── voice wiring (no DB on the turn path) ───────────────────────────────────


def _payload(dbp):
    run_test(dbp, correct=False, mode="topic_practice", target_topic=KVL, count=2)
    return me.build_remediation_context(student_id="s1", topic=KVL, db_path=dbp, rng=FixedRng(0.9))


async def test_gate_apply_remediation_reaches_brain(session, sink, dbp):
    pytest.importorskip("pipecat")
    from hooks.stem_sidecar import StemBrainBridge
    from wake_word_gate import PrivacyWakeWordGate

    payload = json.loads(json.dumps(_payload(dbp)))  # exactly what crosses the data channel
    brain = StemBrainBridge(session)
    gate = PrivacyWakeWordGate(session, None)
    applied_terms = []

    async def kt(terms, topic):
        applied_terms.append((terms, topic))
        return terms

    async def on_apply(p, speak_first):
        await brain.apply_remediation_context(p, update_keyterms_fn=kt, emit_event_fn=session.emit)

    async def on_clear():
        ev = brain.clear_remediation_context()
        if ev:
            await session.emit(ev)

    gate.on_apply_remediation = on_apply
    gate.on_clear_remediation = on_clear
    await gate.handle_client_action("apply_remediation", {"payload": payload, "speak_first": True})

    assert brain.remediation_active and KVL in brain.remediation_rule
    assert brain.controller.personality == "beginner" and brain.controller.socratic
    assert applied_terms and applied_terms[0][1] == "circuits"
    modes, cards = sink.of("mode_update"), sink.of("ui_morph")
    assert modes[-1]["personality"] == "beginner" and modes[-1]["turn_id"] == session.turn_id
    assert cards[-1]["card"]["misconception_alert"]["claimed"] == payload["claimed_misconception"]
    assert brain.remediation_rule in brain.turn_hints("why?")

    await gate.handle_client_action("clear_remediation", {})
    assert not brain.remediation_active and brain.remediation_rule == ""
    assert brain.controller.personality == "intuition"  # mode restored
    assert sink.of("mode_update")[-1]["personality"] == "intuition"


async def test_remediation_payload_is_capped(session):
    from hooks.stem_sidecar import StemBrainBridge

    brain = StemBrainBridge(session)
    await brain.apply_remediation_context(
        {"topic": "x" * 500, "tutor_instructions": "y" * 5000, "mode_update": {"personality": "evil"}, "keyterms_update": {"keyterms": ["k"] * 99}},
    )
    assert len(brain.remediation_topic) == 80 and len(brain.remediation_rule) == 900
    assert brain.controller.personality == "beginner"


async def test_turn_path_never_touches_learning_db(session, sink, monkeypatch, dbp):
    pytest.importorskip("pipecat")
    from hooks.stem_sidecar import StemBrainBridge
    from tests.test_stem_brain_integration import make_guard

    for mod in ("turn_controller.py", "wake_word_gate.py", "hooks/stem_sidecar.py"):
        src = (Path(__file__).resolve().parent.parent / mod).read_text(encoding="utf-8")
        imports = [ln for ln in src.splitlines() if ln.lstrip().startswith(("import ", "from "))]
        assert not any("learning_db" in ln for ln in imports), f"{mod} must not import the DB layer"

    def boom(*a, **k):
        raise AssertionError("SQLite touched on the voice turn path")

    payload = _payload(dbp)
    monkeypatch.setattr(ldb, "connect", boom)
    monkeypatch.setattr(me, "connect", boom)

    guard = make_guard(session, [])
    brain = StemBrainBridge(session)
    guard.brain = brain
    await brain.apply_remediation_context(payload, emit_event_fn=session.emit)

    async def capture(frame, direction=None):
        pass

    guard.push_frame = capture  # type: ignore[method-assign]
    await guard.inject_text_turn("KVL simple words mein samjhao")
    assert brain.turn_hints("KVL").count("Weak-topic remediation") == 1


# ─── Voice Quiz: per-question check, input_mode, optional Sarvam audio ───────


def test_check_answer_is_read_only_and_scoped(dbp):
    s = me.start_test_session(student_id="s1", mode="topic_practice", target_topic=KVL, count=2, db_path=dbp)
    q = s["questions"][0]
    right = BANK[q["id"]]["correct_option"]
    before = ldb.table_counts(dbp)
    ok = me.check_answer(session_id=s["session_id"], question_id=q["id"], selected_option=right, db_path=dbp)
    bad = me.check_answer(session_id=s["session_id"], question_id=q["id"], selected_option=(right + 1) % 4, db_path=dbp)
    assert ok["is_correct"] and ok["detected_misconception"] is None and ok["correct_option"] == right
    assert not bad["is_correct"] and bad["detected_misconception"] and bad["explanation_simple"]
    assert ldb.table_counts(dbp) == before  # nothing written until submit
    other = next(i for i in BANK if i not in {x["id"] for x in s["questions"]})
    with pytest.raises(ValueError, match="not part of"):
        me.check_answer(session_id=s["session_id"], question_id=other, selected_option=0, db_path=dbp)


def test_voice_answers_feed_the_same_mastery_pipeline(dbp):
    s = me.start_test_session(student_id="s1", mode="topic_practice", target_topic=KVL, count=2, db_path=dbp)
    answers = [{**a, "input_mode": "voice"} for a in answer_all(s, correct=False)]
    answers[1]["input_mode"] = "tap"
    r = me.evaluate_test_submission(session_id=s["session_id"], answers=answers, db_path=dbp)
    assert r["input_modes"] == {"voice": 1, "tap": 1}
    assert r["weak_topics"][0]["topic"] == KVL
    with sqlite3.connect(dbp) as c:
        modes = sorted(m for (m,) in c.execute("SELECT input_mode FROM question_attempts"))
        assert modes == ["tap", "voice"]
        payload = c.execute("SELECT payload_json FROM learning_feedback_events").fetchone()[0]
    assert json.loads(payload)["input_modes"] == {"voice": 1, "tap": 1}
    # old clients send no input_mode -> 'tap'
    s2, _ = run_test(dbp, correct=True, mode="topic_practice", target_topic=OHM, count=1)
    with sqlite3.connect(dbp) as c:
        assert c.execute(
            "SELECT input_mode FROM question_attempts WHERE session_id = ?", (s2["session_id"],)
        ).fetchone()[0] == "tap"


def test_v2_database_gains_v3_columns(tmp_path):
    path = tmp_path / "v2.db"
    with sqlite3.connect(path) as c:
        c.execute(
            """CREATE TABLE question_attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL,
               question_id TEXT NOT NULL, selected_option INTEGER, is_correct INTEGER NOT NULL,
               time_spent_sec REAL NOT NULL DEFAULT 0.0, detected_misconception TEXT,
               created_at TEXT NOT NULL DEFAULT (datetime('now')))"""
        )
        c.execute("INSERT INTO question_attempts (session_id, question_id, is_correct) VALUES ('x', 'y', 1)")
        c.execute("PRAGMA user_version = 2")
    ldb.init_db(path)
    with sqlite3.connect(path) as c:
        assert c.execute("SELECT input_mode FROM question_attempts").fetchone()[0] == "tap"
        cols = {r[1] for r in c.execute("PRAGMA table_info(test_sessions)")}
        assert "question_ids_json" in cols
        assert c.execute("PRAGMA user_version").fetchone()[0] == ldb.SCHEMA_VERSION


def test_voice_test_routes_without_key(tmp_path, monkeypatch):
    fastapi = pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    from learning_db import voice_test_routes as vt
    from learning_db.learning_routes import mount_learning_routes

    monkeypatch.setenv("LEARNING_DB_PATH", str(tmp_path / "api.db"))
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    monkeypatch.setattr(vt, "_cfg", None)
    from learning_db import tts_service

    async def fake_tts(text, lang="en-IN", pace=1.0):
        return b"ID3-fake-mp3" if text.strip() else b""

    monkeypatch.setattr(tts_service, "synthesize_natural_speech", fake_tts)
    app = fastapi.FastAPI()
    mount_learning_routes(app)
    client = TestClient(app)
    assert client.get("/api/voice-test/status").json() == {"tts": True, "stt": False, "tts_model": "edge-neural", "stt_model": None}
    tts_resp = client.post("/api/voice-test/tts", json={"text": "Option A", "lang": "hi-IN"})
    assert tts_resp.status_code == 200 and tts_resp.headers.get("content-type", "").startswith("audio/mpeg")
    assert client.post("/api/voice-test/stt", content=b"abc", headers={"content-type": "audio/webm"}).status_code == 501
    s = client.post("/api/learning/tests/start", json={"mode": "topic_practice", "target_topic": OHM, "count": 1}).json()
    q = s["questions"][0]
    chk = client.post(f"/api/learning/tests/{s['session_id']}/check", json={"question_id": q["id"], "selected_option": 0})
    assert chk.status_code == 200 and "is_correct" in chk.json()
    bad = client.post(f"/api/learning/tests/{s['session_id']}/submit", json={"answers": [{"question_id": q["id"], "selected_option": 0, "input_mode": "telepathy"}]})
    assert bad.status_code == 422
