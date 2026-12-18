-- VaniSTEM Adaptive Learning & Mastery Database Schema (SQLite, WAL mode)
-- Ported & upgraded from AdaptEd-AI (edtech.db + tutor.db)

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS students (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    preferred_language TEXT NOT NULL DEFAULT 'hi-IN',
    default_personality TEXT NOT NULL DEFAULT 'intuition',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    subject TEXT NOT NULL,
    topic TEXT NOT NULL,
    subtopic TEXT NOT NULL,
    difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
    prompt TEXT NOT NULL,
    options_json TEXT NOT NULL,
    correct_option INTEGER NOT NULL,
    explanation_simple TEXT NOT NULL,
    simple_hint TEXT NOT NULL DEFAULT '',
    misconceptions_json TEXT NOT NULL DEFAULT '{}',
    concept_tag TEXT NOT NULL DEFAULT '',
    keyterms_json TEXT NOT NULL DEFAULT '[]',
    whiteboard_card_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_questions_subject_topic ON questions(subject, topic);
CREATE INDEX IF NOT EXISTS idx_questions_difficulty ON questions(difficulty);

CREATE TABLE IF NOT EXISTS test_sessions (
    id TEXT PRIMARY KEY,
    student_id TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('diagnostic', 'topic_practice', 'weak_retest')),
    subject TEXT NOT NULL DEFAULT 'all',
    target_topic TEXT,
    total_questions INTEGER NOT NULL DEFAULT 0,
    correct_count INTEGER NOT NULL DEFAULT 0,
    score_pct REAL NOT NULL DEFAULT 0.0,
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    completed_at TEXT,
    -- v3: ids served in this session (JSON list), so per-question checks stay inside the session.
    question_ids_json TEXT,
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_test_sessions_student ON test_sessions(student_id, started_at DESC);

CREATE TABLE IF NOT EXISTS question_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    question_id TEXT NOT NULL,
    selected_option INTEGER,
    is_correct INTEGER NOT NULL,
    time_spent_sec REAL NOT NULL DEFAULT 0.0,
    detected_misconception TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    -- v3: how the student answered (Voice Quiz vs tap/click); analytics only.
    input_mode TEXT NOT NULL DEFAULT 'tap' CHECK (input_mode IN ('tap', 'voice')),
    FOREIGN KEY (session_id) REFERENCES test_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_attempts_session ON question_attempts(session_id);
CREATE INDEX IF NOT EXISTS idx_attempts_question ON question_attempts(question_id);

CREATE TABLE IF NOT EXISTS topic_mastery (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    topic TEXT NOT NULL,
    mastery_score REAL NOT NULL DEFAULT 50.0,
    status TEXT NOT NULL CHECK (status IN ('WEAK', 'DEVELOPING', 'MASTERED')) DEFAULT 'DEVELOPING',
    attempts_count INTEGER NOT NULL DEFAULT 0,
    correct_count INTEGER NOT NULL DEFAULT 0,
    wrong_streak INTEGER NOT NULL DEFAULT 0,
    avg_time_sec REAL NOT NULL DEFAULT 0.0,
    last_misconception TEXT,
    last_tested_at TEXT,
    next_review_at TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(student_id, subject, topic),
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_mastery_student ON topic_mastery(student_id, status);

CREATE TABLE IF NOT EXISTS learning_feedback_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id TEXT NOT NULL,
    topic TEXT NOT NULL,
    event_type TEXT NOT NULL CHECK (
        event_type IN (
            'test_evaluated',
            'weak_topic_flagged',
            'voice_remediation_started',
            'voice_remediation_completed',
            'retest_improved',
            'retest_no_gain',
            'prereq_check_recommended'
        )
    ),
    mastery_before REAL,
    mastery_after REAL,
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_feedback_student ON learning_feedback_events(student_id, created_at DESC);

-- ── v2: self-learning loop (ported from AdaptEd-AI bandit.py + admin-quiz-engine.js) ──

-- Per-question aggregate stats (AdaptEd question meta: successRate / avgTime / usageCount).
CREATE TABLE IF NOT EXISTS question_stats (
    question_id TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL DEFAULT 0,
    correct INTEGER NOT NULL DEFAULT 0,
    total_time_sec REAL NOT NULL DEFAULT 0.0,
    last_used_at TEXT,
    FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
);

-- One row per simplified voice-remediation run; closed by the following weak_retest.
CREATE TABLE IF NOT EXISTS remediation_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id TEXT NOT NULL,
    topic TEXT NOT NULL,
    strategy TEXT NOT NULL,
    card_question_id TEXT,
    mastery_before REAL NOT NULL,
    started_at TEXT NOT NULL,
    completed_at TEXT,
    rewarded_at TEXT,
    mastery_after REAL,
    reward REAL,
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_remediation_open ON remediation_runs(student_id, topic, rewarded_at);

-- Epsilon-greedy bandit over teaching strategies. scope = topic name, or '*' for the student overall.
CREATE TABLE IF NOT EXISTS teaching_strategy_stats (
    student_id TEXT NOT NULL,
    scope TEXT NOT NULL,
    strategy TEXT NOT NULL,
    pulls INTEGER NOT NULL DEFAULT 0,
    q_value REAL NOT NULL DEFAULT 0.0,
    last_reward REAL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (student_id, scope, strategy),
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);
