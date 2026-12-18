# FINAL PROMPT — Adaptive Test Mode + Weak-Topic Voice Remediation for STEMina (VaniSTEM)

> Paste everything below the line into a fresh coding session opened at the repo root
> (`yccehackkumbh2026_OptiML-main/`). The prompt reflects the current code as of 2026-12-19,
> including the partial integration that already exists.

---

You are working in my STEMina (also called VaniSTEM) repo: a React + Vite + TS + Tailwind + Framer Motion UI at the repo root (`src/`), and a Python Pipecat voice backend in `voice_full/` (`bot.py`, `stem_brain/`, `hooks/stem_sidecar.py`, `wake_word_gate.py`, `turn_controller.py`). Your task: **finish and harden** the integration of the Test Mode, weak-topic mastery tracking, SQLite database and self-learning feedback loop from `https://github.com/versatilevedant/AdaptEd-AI` into this project. Keep the current UI.

## 0. Ground rules (non-negotiable)

1. **A first pass already exists. Do not rebuild it from scratch.** Read these files first and extend them:
   - Backend: `voice_full/learning_db/{schema.sql, db.py, mastery_engine.py, seed_questions.py, learning_routes.py}`. `bot.py` already mounts them via `mount_learning_routes(app)` on Pipecat's FastAPI `app` (from `pipecat.runner.run`). There is no separate FastAPI server; keep it that way.
   - `voice_full/hooks/stem_sidecar.py`: `StemBrainBridge.apply_remediation_context()`, `clear_remediation_context()`, and `turn_hints()`, which already appends `remediation_rule`.
   - Frontend: `src/hooks/useLearningEngine.ts`, `src/types/learning.ts`, `src/data/learningSeed.ts`, `src/components/test/TestModeView.tsx`, `src/components/mastery/MasteryDashboard.tsx`, and `src/components/studio/StudioPage.tsx` (segmented `Live Studio | Test Mode | Mastery` switcher, remediation banner, `handleExplainWeakTopic`, `handleLaunchRetest`).
2. **Keep the UI design system.** Use the existing tokens, components (`CardShell`, `Badge`, `Katex`, `ThemeToggle`, `Reveal`), light/dark theme, Landing Page, Live Studio layout, whiteboard cards, voice orb, keyterm ribbon, Telemetry HUD and Simulator. Import no AdaptEd-AI HTML/CSS. When not in remediation, Live Studio must look exactly as it does today.
3. **Keep voice latency unchanged** (p50 TTFA < 900 ms, barge-in < 300 ms). No DB call on the per-turn audio/STT/LLM/TTS path. SQLite runs only in REST handlers via `run_db` (`asyncio.to_thread`) or detached tasks. Remediation context is applied once, as static text and state on `StemBrainBridge`.
4. **Keep the existing contracts.** RTVI events (`telemetry`, `flush_audio`, `keyterms_update`, `ui_morph`, `mode_update`, `lecture_notes`), the monotonic `turn_id` guard in `useStemBrainEvents.ts`, the `flush_audio` barge-in fence in `useVoiceSession.ts`, and the card schema in `src/types/rtvi.ts` (`formula_card | code_highlight | mini_plot | recovery_prompt`, with `follow_ups?` and `misconception_alert?: {claimed, correction}`). Valid personalities are only `intuition | analogy | beginner` (`stem_brain/prompts.py: PERSONALITY_PROMPTS`).
5. **Port only the learning logic from AdaptEd-AI.** Exclude: YOLO/OpenCV webcam proctoring (`proctor_engine.py`, `yolov8n.pt`, the `exam.html` OpenCV code), FAISS RAG (`rag_service.py`, `vector_store/`), PDF/OCR material upload, JWT/bcrypt/Google auth, admin dashboards, leaderboard/focus games, Gemini/Groq clients, mental-risk/sentiment detection (`risk_detection.py`, `sentiment.py`, `tutor_mood.py`), the `fix_*.cjs`/`patch_*.cjs` scripts, and all i18n tooling. Use one fixed `demo-student` (no auth).

## 1. Reference audit (do first, briefly, before editing)

Clone AdaptEd-AI into a temporary read-only folder outside this repo. Do not copy its files into the repo. Confirm this map, then write a 1-screen audit in your first reply:

| AdaptEd-AI source | What it does | Port? |
|---|---|---|
| `server/tutor/tutor-db.js` (better-sqlite3, WAL) | `student_profile`, `student_memory`, `weak_topics(weakness_score = 1 − correct/attempts)`, `strong_topics`. `updateMasteryFromQuiz`: score ≥ 0.7 → strong, < 0.6 → weak, ≥ 0.8 removes from weak | Concepts already mapped to `topic_mastery`. Keep our single-table design |
| `app.js` `QuizEngine` | Per-topic EMA (α = 0.35, first attempt = raw acc), keeps the last 20 `wrongIds`. Difficulty: < 5 attempts → medium, EMA ≥ 0.78 → hard, ≤ 0.42 → easy. **Selection: ~80% exploit (previously-wrong questions + unseen at the current difficulty) / ~20% explore** | **Port the selection** into `start_test_session` (re-serve previously missed questions, 80/20 split). Not done yet |
| `server/admin-quiz-engine.js` | `evaluateQuizSubmission` (per-topic accuracy, weakAreas < 0.6). Per-question meta `successRate`, `avgTime`, `usageCount`. `getQuestionsByPriority`: score = (1 − successRate)·0.6 + difficultyWeight·0.4, with weights easy 0.4 / medium 0.7 / hard 1.0 | **Port the question meta + priority** (new `question_stats` table or columns). Not done yet |
| `quiz.html` `startDiagnostics/processDFS/answerDiag` + `/api/quiz/init-dfs`, `/get-diagnostic`, `/teach` | **DFS root-cause diagnosis**: build a prerequisite graph from failed concepts, ask one diagnostic MCQ per concept, recurse into prerequisites on a miss, and teach the deepest failed prerequisite | **Port as a static prerequisite graph** (no LLM): the remediation topic becomes the deepest weak prerequisite. Not done yet |
| `backend/tutor_concepts.py` `CONCEPT_GRAPH` + `find_weak_concepts` | Lowest-score concept → walk the prerequisite chain | Same as above |
| `backend/feedback_loop.py` | Weak < 0.6, repeated-mistake detection, trend improving/declining/stable (±0.1 over the last 3), adaptive difficulty (< 0.4 or > 2 repeats → easy, < 0.7 → medium, else hard), strategy `simplified/step_by_step/review_basics/advanced` | Thresholds already ported. **Fix its bug:** it computes trend from `performance_data`, which keeps one row per topic, so the trend is always "stable". Compute the trend from `learning_feedback_events` / `test_sessions` history instead |
| `backend/bandit.py` | ε-greedy (ε = 0.2, α = 0.1) over teaching variations (`step_by_step`, `analogy_based`, `example_first`). Reward = perf delta / 20 − risk | **Port as the "self-learning" core:** a per-student, per-topic bandit over our personalities `beginner | analogy` (+ socratic on/off). Reward = retest mastery delta. Store the Q-values in SQLite (AdaptEd keeps them only in memory). Not done yet |
| `server/data/question-bank.json` (107 MCQs: kinematics, laws of motion, WEP, thermo, electrostatics, calculus, probability, organic, bonding) and `question-bank.js` (15/topic, `correctIndex` always 0) | Question content | Adapt the physics/calculus items into our seed. **Shuffle options at seed time** so the answer isn't always A |

## 2. Gaps to close in the existing implementation

Fix these in order. Each one must be checked before you move on.

### 2.1 Voice tutor never receives the remediation (critical)
Right now `StudioPage.handleExplainWeakTopic` only replays `mode_update` / `keyterms_update` / `ui_morph` into the **local UI reducer**. `apply_remediation_context` is never called, so the LLM does not simplify anything.
- Add a client message `t: 'apply_remediation', d: { payload }` in `useVoiceSession.ts` (same `rtviSend('client-message', …)` path as `follow_up`). Expose it on the `VoiceSession` interface and make it a no-op in `useMockVoiceSession.ts`.
- In `wake_word_gate.py` `parse_client_action` / the dispatch around lines 127–141: handle `apply_remediation` and `clear_remediation` through new optional callbacks `gate.on_apply_remediation` / `gate.on_clear_remediation`.
- In `bot.py` `run_bot`: wire them to `brain.apply_remediation_context(payload, update_keyterms_fn=update_keyterms, emit_event_fn=session.emit)` and `brain.clear_remediation_context()`. Check the `update_keyterms` signature: `stt.update_keyterms_live(terms)` takes one argument, while `apply_remediation_context` calls it with `(keyterms, topic)`. Use an adapter, not a signature change.
- If the session is in standby, `force_wake` first (same as `on_follow_up`). Then optionally inject one opening turn: `guard.inject_text_turn("Explain {topic} to me in very simple words, starting from the basics.")` so the tutor speaks first.
- Also send `apply_remediation` if the student enters Live Studio before the WebRTC connection is ready: queue it until `connected`.
- The remediation rule stays in `turn_hints()` until `clear_remediation` (sent when the 3-Q retest starts or the banner is dismissed).

### 2.2 Self-learning loop that actually learns
- New table `teaching_strategy_stats(student_id, topic, strategy, pulls, q_value, last_reward, updated_at)`. `strategy ∈ {beginner, analogy, beginner+socratic, analogy+socratic}`.
- `build_remediation_context` picks the strategy ε-greedy (ε = 0.2), seeded by AdaptEd's teaching-approach rule (mastery < 40 → `beginner`, repeated misconception → `+socratic`). Return `strategy` in the payload.
- `remediation/complete` stores the chosen strategy. When the following `weak_retest` is submitted, reward = clamp((mastery_after − mastery_before) / 40, −1, 1) and Q ← Q + 0.1·(r − Q). Log a `retest_improved` (or `retest_no_gain`) event with before/after and strategy.
- Fix the trend: compute improving/declining/stable from the last 3 `topic_mastery` snapshots recorded in `learning_feedback_events.mastery_after`.
- Prerequisite DFS: add a static `PREREQS` map in `mastery_engine.py`. Examples: `kvl → ohms_law`, `kcl → ohms_law`, `eigenvalues → determinants → matrix_multiplication`, `derivatives → limits`, `projectile_motion → kinematics_1d`, `binary_search → arrays_indexing`, `recursion → function_call_stack`. When a topic is WEAK and its prerequisite is also WEAK or untested, recommend remediation on the **deepest** weak prerequisite and say why in the diagnosis ("Your KVL mistakes trace back to Ohm's law sign convention").
- Question selection in `start_test_session`: AdaptEd 80/20 exploit/explore. Exploit = previously-wrong question IDs for weak topics plus unseen questions at `recommended_difficulty`. Explore = other topics/difficulties. `weak_retest` = 3 questions on that topic, at least 1 previously missed, none identical to the remediation card example.

### 2.3 Database and seed quality
- Grow the seed from 18 to **at least 48 questions**: about 12 each for DSA/Algorithms, Circuits (KVL/KCL/Ohm), Linear Algebra, and Physics/Calculus. Mix easy/medium/hard. Every question needs `explanation_simple`, `concept_tag`, `misconceptions_json` (one per wrong option), `keyterms_json`, and a valid `whiteboard_card_json`. Adapt physics/calculus items from AdaptEd's `question-bank.json`, rewritten (not copied verbatim). Shuffle options at seed time.
- Make seeding idempotent (`INSERT OR IGNORE` by stable id) and versioned (`PRAGMA user_version`) so new questions get added to an existing DB without wiping student progress.
- Add `question_stats` (or columns) for AdaptEd's per-question `success_rate`, `avg_time_sec`, `usage_count`. Update them on submit.
- Add indexes on `question_attempts(session_id)`, `topic_mastery(student_id, status)`, and `learning_feedback_events(student_id, created_at)`.
- Add `voice_full/learning_db/*.db*` to `voice_full/.gitignore` and delete the committed `vanistem_learning.db` from the working tree. It regenerates on start.
- Add `python -m learning_db.db --reset` / `--seed` CLI entry points.

### 2.4 Frontend wiring fixes
- `useLearningEngine.ts` hard-codes `API_BASE = 'http://localhost:7860'`. Follow the existing convention instead: same-origin `/api/...` through the Vite proxy (`vite.config.ts` already proxies `/api` → `BOT_PROXY_TARGET`). Use `VITE_BOT_URL` (already documented in README) as the optional override, and drop the separate `VITE_API_BASE_URL`, or alias it.
- `learning_routes.py` adds CORS `allow_origins=["*"]` with `allow_credentials=True`, which browsers reject. Use `allow_credentials=False`, or an explicit origin list from env.
- Probe `/api/learning/health` once at mount. Show `SQLite` / `Local demo` in a small badge in Test Mode and Mastery only, never in Live Studio. The localStorage fallback must run the **same** algorithm (EMA α, thresholds, 80/20 selection, bandit) so demo and live behave the same. Put it in `src/lib/masteryEngine.ts`, shared by the fallback and unit-testable.
- Diagnosis screen: show the prerequisite trace and the chosen teaching strategy. On the Mastery dashboard, show "what worked for you" (best strategy per topic from the bandit) next to the loop timeline.
- Landing page: one subtle secondary badge ("Adaptive test → weak-topic voice remediation"). Nothing more.

## 3. Verification (must pass, show output)

1. `npm run typecheck` and `npm run build`. No new warnings in the files you touched.
2. `cd voice_full; .venv\Scripts\python -m pytest -q`. The existing suite (180 passed / 2 skipped) still passes. Add `tests/test_learning_db.py` covering: schema init on a temp DB, idempotent re-seed, `classify_mastery` thresholds (WEAK < 55 or streak ≥ 2, DEVELOPING 55–79, MASTERED ≥ 80), EMA update, 80/20 selection re-serving a missed question, prerequisite trace, bandit reward update, and that `apply_remediation` via the gate sets `brain.remediation_rule` and emits `mode_update` + `ui_morph` with the current `turn_id`.
3. Latency guard: add a test asserting that `turn_hints()` and the TranscriptGuard path never import or call `learning_db` (e.g. monkeypatch `learning_db.db.connect` to raise during a simulated turn).
4. Live check in the browser with the backend running: Test Mode → diagnostic → answer badly on Circuits → diagnosis shows WEAK + misconception + prerequisite → "Explain in simple words" → Live Studio banner. The **backend log shows `apply_remediation`**, the tutor's first spoken answer is in beginner/analogy style, and the whiteboard shows the misconception card. → "Take 3-Q Mastery Check" → score up → Mastery shows the before→after delta and the strategy Q-value updated. Repeat in demo mode (backend off) and confirm the same flow from localStorage.
5. End with: the files changed, the exact commands to reset/seed the DB and run backend + frontend, and a 60-second demo script.
