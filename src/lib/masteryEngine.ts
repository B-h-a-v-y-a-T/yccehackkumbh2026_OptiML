/**
 * Demo-mode mirror of `voice_full/learning_db/mastery_engine.py`.
 *
 * Same constants, thresholds and policies as the SQLite backend (EMA mastery, WEAK/DEVELOPING/
 * MASTERED, AdaptEd-AI 80/20 exploit/explore selection, prerequisite root-cause trace,
 * epsilon-greedy teaching-strategy bandit rewarded by retest gain), operating on a plain
 * object persisted in localStorage. Keep the two files in step when changing either.
 */
import { LOCAL_SEED_QUESTIONS, PREREQUISITES } from '../data/learningSeed';
import type {
  ActiveTestSession,
  AnswerCheckResult,
  DifficultyLevel,
  FeedbackLoopEvent,
  GradedQuestionItem,
  LearningQuestion,
  LearningSubject,
  LocalSeedQuestion,
  MasteryStatus,
  PrereqNode,
  RemediationPayload,
  StrategyStat,
  StrategyUpdate,
  StudentProfileResponse,
  TeachingStrategy,
  TestAnswerInput,
  TestModeKind,
  TestSubmissionResult,
  TopicEvaluationSummary,
  TopicMasteryRecord,
  TopicTrend,
} from '../types/learning';
import type { StemBrainCard, TeachingPersonality } from '../types/rtvi';

export const EMA_ALPHA = 0.55;
export const SLOW_RESPONSE_SEC = 45;
export const EXPLOIT_SHARE = 0.8;
export const BANDIT_EPSILON = 0.2;
export const BANDIT_ALPHA = 0.3;
export const RULE_PRIOR_BONUS = 0.05;
export const REWARD_SCALE = 40;
export const STRATEGIES: TeachingStrategy[] = ['beginner+socratic', 'analogy+socratic', 'beginner', 'analogy'];
const DIFFICULTY_WEIGHT: Record<DifficultyLevel, number> = { easy: 0.4, medium: 0.7, hard: 1.0 };
const KEYTERM_DOMAIN: Record<string, string> = { calculus: 'physics' };

export type Rng = () => number;

interface LocalSession {
  id: string;
  mode: TestModeKind;
  subject: string;
  target_topic: string | null;
  total_questions: number;
  correct_count: number;
  score_pct: number;
  started_at: string;
  completed_at: string | null;
}

interface RemediationRun {
  id: number;
  topic: string;
  strategy: TeachingStrategy;
  card_question_id: string | null;
  mastery_before: number;
  started_at: string;
  completed_at: string | null;
  rewarded_at: string | null;
  mastery_after: number | null;
  reward: number | null;
}

export interface LocalStore {
  version: 2;
  student: StudentProfileResponse['student'];
  topic_mastery: TopicMasteryRecord[];
  sessions: LocalSession[];
  feedback_events: FeedbackLoopEvent[];
  /** question_id -> was the latest attempt correct */
  latest_attempt: Record<string, boolean>;
  /** topic -> most recently missed question and its misconception */
  last_missed_by_topic: Record<string, { question_id: string; claimed: string }>;
  question_stats: Record<string, { attempts: number; correct: number; total_time_sec: number }>;
  remediation_runs: RemediationRun[];
  /** `${scope}::${strategy}` -> stat (scope = topic or '*') */
  strategy_stats: Record<string, StrategyStat>;
  next_id: number;
}

const STUDENT_ID = 'demo-student';
const nowIso = () => new Date().toISOString();
const round1 = (x: number) => Math.round(x * 10) / 10;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export function defaultStore(): LocalStore {
  return {
    version: 2,
    student: { id: STUDENT_ID, name: 'Aarav (Demo)', preferred_language: 'hi-IN', default_personality: 'intuition', created_at: nowIso() },
    topic_mastery: [],
    sessions: [],
    feedback_events: [],
    latest_attempt: {},
    last_missed_by_topic: {},
    question_stats: {},
    remediation_runs: [],
    strategy_stats: {},
    next_id: 1,
  };
}

/** Load a stored object, upgrading a v1 store (no history/bandit fields) in place. */
export function normalizeStore(raw: Partial<LocalStore> | null | undefined): LocalStore {
  return { ...defaultStore(), ...(raw || {}), version: 2 };
}

const nextId = (store: LocalStore) => store.next_id++;

// ─── classification ──────────────────────────────────────────────────────────

export function classifyMastery(score: number, wrongStreak = 0): MasteryStatus {
  if (score < 55 || wrongStreak >= 2) return 'WEAK';
  if (score < 80) return 'DEVELOPING';
  return 'MASTERED';
}

export function recommendedDifficulty(score: number | null, wrongStreak = 0): DifficultyLevel {
  if (score === null) return 'medium';
  if (score < 40 || wrongStreak >= 2) return 'easy';
  if (score < 70) return 'medium';
  return 'hard';
}

export function nextReview(status: MasteryStatus, attempts: number): string {
  const hours =
    status === 'WEAK' ? 4 : status === 'DEVELOPING' ? 24 * Math.min(3, Math.max(1, Math.floor(attempts / 2))) : 24 * Math.min(14, Math.max(4, attempts * 2));
  return new Date(Date.now() + hours * 3600_000).toISOString();
}

export function parseStrategy(s: TeachingStrategy): { personality: TeachingPersonality; socratic: boolean } {
  const [p, flag] = s.split('+');
  return { personality: p as TeachingPersonality, socratic: flag === 'socratic' };
}

// ─── prerequisite trace ──────────────────────────────────────────────────────

const masteryMap = (store: LocalStore) => new Map(store.topic_mastery.map((m) => [m.topic, m]));

export function prerequisiteTrace(mastery: Map<string, TopicMasteryRecord>, topic: string): PrereqNode[] {
  const trace: PrereqNode[] = [];
  const seen = new Set<string>();
  let current: string | undefined = topic;
  while (current && !seen.has(current)) {
    seen.add(current);
    const m = mastery.get(current);
    trace.push({ topic: current, status: m ? m.status : 'UNTESTED', mastery: m ? m.mastery_score : null });
    current = (PREREQUISITES[current] || [])[0];
  }
  return trace;
}

export function rootCause(trace: PrereqNode[]): { root: string; untested: string | null } {
  let root = trace[0]?.topic ?? '';
  for (const node of trace.slice(1)) {
    if (node.status === 'WEAK') root = node.topic;
    else if (node.status === 'UNTESTED') return { root, untested: node.topic };
    else break;
  }
  return { root, untested: null };
}

// ─── selection (AdaptEd 80/20) ───────────────────────────────────────────────

function strip(q: LocalSeedQuestion): LearningQuestion {
  const { correct_option: _c, explanation_simple: _e, misconceptions: _m, ...rest } = q;
  return rest;
}

function shuffled<T>(arr: T[], rng: Rng): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function dedupe(rows: LocalSeedQuestion[], limit: number) {
  const out: LocalSeedQuestion[] = [];
  const ids = new Set<string>();
  for (const r of rows) {
    if (!ids.has(r.id)) {
      out.push(r);
      ids.add(r.id);
    }
    if (out.length >= limit) break;
  }
  return out;
}

export function selectQuestions(
  store: LocalStore,
  opts: { mode: TestModeKind; subject: LearningSubject; targetTopic: string | null; difficulty: DifficultyLevel | null; limit: number },
  rng: Rng = Math.random,
): LocalSeedQuestion[] {
  const { mode, subject, targetTopic, difficulty, limit } = opts;
  let candidates = LOCAL_SEED_QUESTIONS.filter((q) => subject === 'all' || q.subject === subject);
  if (targetTopic && mode === 'topic_practice') candidates = candidates.filter((q) => q.topic === targetTopic);
  if (difficulty && mode !== 'weak_retest') candidates = candidates.filter((q) => q.difficulty === difficulty);
  if (!candidates.length) candidates = LOCAL_SEED_QUESTIONS.filter((q) => subject === 'all' || q.subject === subject);
  if (!candidates.length) candidates = LOCAL_SEED_QUESTIONS;

  const mastery = masteryMap(store);
  const missed = new Set(Object.entries(store.latest_attempt).filter(([, ok]) => !ok).map(([id]) => id));
  const seen = new Set(Object.keys(store.latest_attempt));
  const wantDiff = (topic: string) => {
    const m = mastery.get(topic);
    return recommendedDifficulty(m ? m.mastery_score : null, m ? m.wrong_streak : 0);
  };
  const keyed = <T,>(rows: T[], key: (r: T) => (number | boolean)[]) => {
    const withKeys = rows.map((r) => ({ r, k: key(r).map(Number) }));
    withKeys.sort((a, b) => {
      for (let i = 0; i < a.k.length; i++) if (a.k[i] !== b.k[i]) return a.k[i] - b.k[i];
      return 0;
    });
    return withKeys.map((x) => x.r);
  };

  if (mode === 'weak_retest') {
    const lastRun = targetTopic ? [...store.remediation_runs].reverse().find((r) => r.topic === targetTopic) : undefined;
    let pool = candidates.filter((q) => q.id !== lastRun?.card_question_id);
    if (!pool.length) pool = candidates;
    if (targetTopic) {
      const onTopic = pool.filter((q) => q.topic === targetTopic);
      if (onTopic.length) pool = onTopic;
    } else {
      const order = [...store.topic_mastery].sort((a, b) => Number(a.status !== 'WEAK') - Number(b.status !== 'WEAK') || a.mastery_score - b.mastery_score);
      const rank = new Map(order.map((m, i) => [m.topic, i]));
      pool = [...pool].sort((a, b) => (rank.get(a.topic) ?? 999) - (rank.get(b.topic) ?? 999));
    }
    const missedQ = shuffled(pool.filter((q) => missed.has(q.id)), rng);
    const rest = keyed(pool.filter((q) => !missed.has(q.id)), (q) => [q.difficulty !== wantDiff(q.topic), seen.has(q.id), rng()]);
    return dedupe([...missedQ.slice(0, 1), ...rest, ...missedQ.slice(1)], limit);
  }

  const stat = (id: string) => store.question_stats[id];
  const priority = (q: LocalSeedQuestion) => {
    const s = stat(q.id);
    const success = s && s.attempts ? s.correct / s.attempts : 0.5;
    return (1 - success) * 0.6 + DIFFICULTY_WEIGHT[q.difficulty] * 0.4;
  };
  const exploit: LocalSeedQuestion[] = [];
  const explore: LocalSeedQuestion[] = [];
  for (const q of candidates) {
    const m = mastery.get(q.topic);
    const needsWork = !!m && (m.status === 'WEAK' || m.status === 'DEVELOPING');
    if (needsWork && (missed.has(q.id) || (!seen.has(q.id) && q.difficulty === wantDiff(q.topic)))) exploit.push(q);
    else explore.push(q);
  }
  const exploitSorted = keyed(exploit, (q) => [!missed.has(q.id), -priority(q), rng()]);
  const exploreSorted = keyed(explore, (q) => [seen.has(q.id), q.difficulty !== wantDiff(q.topic), rng()]);
  const nExploit = exploitSorted.length ? Math.min(exploitSorted.length, Math.floor(limit * EXPLOIT_SHARE)) : 0;
  const ordered = [...exploitSorted.slice(0, nExploit), ...exploreSorted, ...exploitSorted.slice(nExploit)];
  if (mode !== 'diagnostic') return ordered.slice(0, limit);
  const spread: LocalSeedQuestion[] = [];
  const topics = new Set<string>();
  for (const q of ordered) {
    if (!topics.has(q.topic)) {
      spread.push(q);
      topics.add(q.topic);
    }
  }
  return dedupe([...spread, ...ordered], limit);
}

export function startTest(
  store: LocalStore,
  opts: { mode: TestModeKind; subject?: LearningSubject; targetTopic?: string | null; difficulty?: DifficultyLevel | null; count?: number },
  rng: Rng = Math.random,
): ActiveTestSession {
  const subject = opts.subject || 'all';
  const limit = Math.max(1, Math.min(12, opts.count || (opts.mode === 'weak_retest' ? 3 : opts.mode === 'topic_practice' ? 5 : 6)));
  const selected = selectQuestions(store, { mode: opts.mode, subject, targetTopic: opts.targetTopic || null, difficulty: opts.difficulty || null, limit }, rng);
  const sessionId = `local-${Math.random().toString(36).slice(2, 10)}`;
  store.sessions.unshift({
    id: sessionId,
    mode: opts.mode,
    subject,
    target_topic: opts.targetTopic || null,
    total_questions: selected.length,
    correct_count: 0,
    score_pct: 0,
    started_at: nowIso(),
    completed_at: null,
  });
  return { session_id: sessionId, student_id: STUDENT_ID, mode: opts.mode, subject, target_topic: opts.targetTopic || null, questions: selected.map(strip) };
}

// ─── bandit ──────────────────────────────────────────────────────────────────

export function ruleStrategy(score: number, wrongStreak: number): TeachingStrategy {
  return score < 45 || wrongStreak >= 2 ? 'beginner+socratic' : 'analogy+socratic';
}

const statKey = (scope: string, s: TeachingStrategy) => `${scope}::${s}`;

export function chooseStrategy(
  store: LocalStore,
  topic: string,
  score: number,
  wrongStreak: number,
  rng: Rng = Math.random,
): { strategy: TeachingStrategy; reason: 'explore' | 'learned' | 'default' } {
  const rule = ruleStrategy(score, wrongStreak);
  const topicHasPulls = STRATEGIES.some((s) => (store.strategy_stats[statKey(topic, s)]?.pulls ?? 0) > 0);
  const scope = topicHasPulls ? topic : '*';
  if (rng() < BANDIT_EPSILON) return { strategy: STRATEGIES[Math.floor(rng() * STRATEGIES.length)], reason: 'explore' };
  const value = (s: TeachingStrategy) => {
    const r = store.strategy_stats[statKey(scope, s)];
    if (r && r.pulls) return r.q_value;
    return s === rule ? RULE_PRIOR_BONUS : 0;
  };
  const best = Math.max(...STRATEGIES.map(value));
  const winners = STRATEGIES.filter((s) => value(s) === best);
  const pick = winners.includes(rule) ? rule : winners[Math.floor(rng() * winners.length)];
  const learned = (store.strategy_stats[statKey(scope, pick)]?.pulls ?? 0) > 0;
  return { strategy: pick, reason: learned ? 'learned' : 'default' };
}

function updateQ(store: LocalStore, scope: string, strategy: TeachingStrategy, reward: number): number {
  const key = statKey(scope, strategy);
  const prev = store.strategy_stats[key];
  const qOld = prev?.q_value ?? 0;
  const qNew = Math.round((qOld + BANDIT_ALPHA * (reward - qOld)) * 10000) / 10000;
  store.strategy_stats[key] = {
    student_id: STUDENT_ID,
    scope,
    strategy,
    pulls: (prev?.pulls ?? 0) + 1,
    q_value: qNew,
    last_reward: reward,
    updated_at: nowIso(),
  };
  return qNew;
}

function rewardStrategy(store: LocalStore, topic: string, masteryAfter: number): StrategyUpdate | null {
  const run = [...store.remediation_runs].reverse().find((r) => r.topic === topic && !r.rewarded_at);
  if (!run) return null;
  const gain = masteryAfter - run.mastery_before;
  const reward = Math.round(clamp(gain / REWARD_SCALE, -1, 1) * 10000) / 10000;
  const qTopic = updateQ(store, topic, run.strategy, reward);
  const qAll = updateQ(store, '*', run.strategy, reward);
  Object.assign(run, { rewarded_at: nowIso(), mastery_after: masteryAfter, reward });
  return { strategy: run.strategy, mastery_before: run.mastery_before, mastery_after: masteryAfter, gain: round1(gain), reward, q_value_topic: qTopic, q_value_overall: qAll };
}

// ─── grading ─────────────────────────────────────────────────────────────────

function logEvent(store: LocalStore, ev: Omit<FeedbackLoopEvent, 'id' | 'student_id' | 'created_at'>) {
  store.feedback_events.unshift({ id: nextId(store), student_id: STUDENT_ID, created_at: nowIso(), ...ev });
  store.feedback_events = store.feedback_events.slice(0, 200);
}

const BANK_BY_ID = new Map(LOCAL_SEED_QUESTIONS.map((q) => [q.id, q]));

/** Same rule as mastery_engine._grade_answer. */
function gradeAnswer(q: LocalSeedQuestion, selected: number | null): { isCorrect: boolean; misc: string | null } {
  const isCorrect = selected !== null && selected === q.correct_option;
  if (isCorrect) return { isCorrect, misc: null };
  if (selected === null) return { isCorrect, misc: `Skipped or ran out of time on ${q.subtopic}.` };
  return {
    isCorrect,
    misc: q.misconceptions[String(selected)] || Object.values(q.misconceptions)[0] || `Missed core concept in ${q.subtopic}.`,
  };
}

/** Instant per-question feedback (mirrors mastery_engine.check_answer). Writes nothing. */
export function checkAnswer(session: ActiveTestSession, questionId: string, selected: number | null): AnswerCheckResult {
  const q = BANK_BY_ID.get(questionId);
  if (!q || !session.questions.some((x) => x.id === questionId)) throw new Error(`Question ${questionId} is not part of this test`);
  const { isCorrect, misc } = gradeAnswer(q, selected);
  return {
    question_id: q.id,
    topic: q.topic,
    selected_option: selected,
    correct_option: q.correct_option,
    is_correct: isCorrect,
    explanation_simple: q.explanation_simple,
    detected_misconception: misc,
  };
}

export function submitTest(store: LocalStore, session: ActiveTestSession, answers: TestAnswerInput[]): TestSubmissionResult {
  const byId = BANK_BY_ID;
  const graded: GradedQuestionItem[] = [];
  const buckets = new Map<string, GradedQuestionItem[]>();
  const inputModes = { voice: 0, tap: 0 };
  let correctTotal = 0;

  for (const ans of answers) {
    const q = byId.get(ans.question_id);
    if (!q) continue;
    const { isCorrect, misc } = gradeAnswer(q, ans.selected_option);
    if (isCorrect) correctTotal += 1;
    const inputMode = ans.input_mode === 'voice' ? 'voice' : 'tap';
    inputModes[inputMode] += 1;
    if (!isCorrect && misc) store.last_missed_by_topic[q.topic] = { question_id: q.id, claimed: misc };
    store.latest_attempt[q.id] = isCorrect;
    const st = store.question_stats[q.id] || { attempts: 0, correct: 0, total_time_sec: 0 };
    store.question_stats[q.id] = { attempts: st.attempts + 1, correct: st.correct + (isCorrect ? 1 : 0), total_time_sec: st.total_time_sec + ans.time_spent_sec };
    const item: GradedQuestionItem = {
      ...strip(q),
      question_id: q.id,
      selected_option: ans.selected_option,
      correct_option: q.correct_option,
      is_correct: isCorrect,
      time_spent_sec: round1(ans.time_spent_sec),
      explanation_simple: q.explanation_simple,
      detected_misconception: misc,
      input_mode: inputMode,
    };
    graded.push(item);
    const key = `${q.subject}::${q.topic}`;
    buckets.set(key, [...(buckets.get(key) || []), item]);
  }

  const scorePct = round1((correctTotal / Math.max(1, graded.length)) * 100);
  const sess = store.sessions.find((s) => s.id === session.session_id);
  if (sess) Object.assign(sess, { total_questions: graded.length, correct_count: correctTotal, score_pct: scorePct, completed_at: nowIso() });

  const topicResults: TopicEvaluationSummary[] = [];
  const weakTopics: TopicEvaluationSummary[] = [];
  const logged: TestSubmissionResult['feedback_events'] = [];
  const strategyUpdates: NonNullable<TestSubmissionResult['strategy_updates']> = [];

  for (const [key, items] of buckets.entries()) {
    const [subject, topic] = key.split('::');
    const existing = store.topic_mastery.find((m) => m.subject === subject && m.topic === topic);
    let streak = existing?.wrong_streak ?? 0;
    let lastMisc = existing?.last_misconception ?? null;
    const miscs: string[] = [];
    let weighted = 0;
    let batchCorrect = 0;
    for (const it of items) {
      if (it.is_correct) {
        batchCorrect += 1;
        streak = 0;
        weighted += it.time_spent_sec > SLOW_RESPONSE_SEC ? 90 : 100;
      } else {
        streak += 1;
        if (it.detected_misconception) {
          lastMisc = it.detected_misconception;
          miscs.push(it.detected_misconception);
        }
      }
    }
    const batchScore = weighted / items.length;
    const prior = existing ? existing.mastery_score : null;
    let score = prior === null ? round1(batchScore) : round1(EMA_ALPHA * batchScore + (1 - EMA_ALPHA) * prior);
    if (streak >= 2) score = Math.max(0, round1(score - 6));
    const status = classifyMastery(score, streak);
    const attempts = (existing?.attempts_count ?? 0) + items.length;
    const batchTime = items.reduce((s, it) => s + it.time_spent_sec, 0);
    const avgTime = round1(((existing?.avg_time_sec ?? 0) * (existing?.attempts_count ?? 0) + batchTime) / Math.max(1, attempts));
    const reviewAt = nextReview(status, attempts);
    const now = nowIso();
    const record = {
      mastery_score: score,
      status,
      attempts_count: attempts,
      correct_count: (existing?.correct_count ?? 0) + batchCorrect,
      wrong_streak: streak,
      avg_time_sec: avgTime,
      last_misconception: lastMisc,
      last_tested_at: now,
      next_review_at: reviewAt,
      updated_at: now,
    };
    if (existing) Object.assign(existing, record);
    else store.topic_mastery.push({ id: nextId(store), student_id: STUDENT_ID, subject, topic, ...record });

    const strategyUpdate = session.mode === 'weak_retest' ? rewardStrategy(store, topic, score) : null;
    if (strategyUpdate) strategyUpdates.push({ topic, ...strategyUpdate });

    const eventType: FeedbackLoopEvent['event_type'] =
      session.mode === 'weak_retest' && prior !== null
        ? score > prior
          ? 'retest_improved'
          : 'retest_no_gain'
        : status === 'WEAK'
          ? 'weak_topic_flagged'
          : 'test_evaluated';
    logEvent(store, {
      topic,
      event_type: eventType,
      mastery_before: prior,
      mastery_after: score,
      payload: {
        session_id: session.session_id,
        mode: session.mode,
        status,
        misconception: lastMisc,
        ...(strategyUpdate ? { strategy: strategyUpdate.strategy, reward: strategyUpdate.reward } : {}),
      },
    });
    logged.push({ topic, event_type: eventType, mastery_before: prior, mastery_after: score });

    const summary: TopicEvaluationSummary = {
      subject,
      topic,
      correct: batchCorrect,
      total: items.length,
      accuracy_pct: round1((batchCorrect / items.length) * 100),
      mastery_before: prior,
      mastery_after: score,
      delta: round1(score - (prior ?? batchScore)),
      status,
      wrong_streak: streak,
      next_difficulty: recommendedDifficulty(score, streak),
      next_review_at: reviewAt,
      misconceptions: miscs,
      last_misconception: lastMisc,
      strategy_update: strategyUpdate,
    };
    topicResults.push(summary);
    if (status === 'WEAK' || miscs.length) weakTopics.push(summary);
  }

  const mastery = masteryMap(store);
  const prereqChecks = new Set<string>();
  for (const t of weakTopics) {
    const trace = prerequisiteTrace(mastery, t.topic);
    const { root, untested } = rootCause(trace);
    Object.assign(t, { prerequisite_trace: trace, root_topic: root, prereq_check: untested });
    if (untested && !prereqChecks.has(untested)) {
      prereqChecks.add(untested);
      logEvent(store, { topic: untested, event_type: 'prereq_check_recommended', mastery_before: null, mastery_after: null, payload: { because_of: t.topic } });
    }
  }
  weakTopics.sort((a, b) => Number(a.status !== 'WEAK') - Number(b.status !== 'WEAK') || a.mastery_after - b.mastery_after);
  const top = weakTopics[0];
  const root = top?.root_topic ?? null;
  const summaryText = !top
    ? 'Strong mastery across all tested topics! Ready for harder practice.'
    : root && root !== top.topic
      ? `Your ${top.topic} mistakes trace back to ${root}. Fix ${root} first in simplified voice mode, then take a 3-question retest.`
      : top.prereq_check
        ? `Focus on ${top.topic} in simplified voice mode. We haven't tested its foundation (${top.prereq_check}) yet — a 2-question check will show if the gap starts there.`
        : `Focus on ${top.topic} in simplified voice mode first, then take a 3-question verification retest.`;

  return {
    session_id: session.session_id,
    student_id: STUDENT_ID,
    mode: session.mode,
    total_questions: graded.length,
    correct_count: correctTotal,
    score_pct: scorePct,
    topic_results: topicResults,
    weak_topics: weakTopics,
    graded_items: graded,
    input_modes: inputModes,
    feedback_events: logged,
    strategy_updates: strategyUpdates,
    remediation_plan: {
      recommended_topic: root,
      weak_topic: top?.topic ?? null,
      action: top ? 'voice_remediation' : 'advance_difficulty',
      prerequisite_trace: top?.prerequisite_trace ?? [],
      prereq_check: top?.prereq_check ? { topic: top.prereq_check, mode: 'topic_practice', count: 2 } : null,
      summary: summaryText,
    },
  };
}

// ─── remediation ─────────────────────────────────────────────────────────────

export function buildRemediation(store: LocalStore, topic: string, rng: Rng = Math.random): RemediationPayload {
  const mastery = masteryMap(store);
  const m = mastery.get(topic);
  const lastMiss = store.last_missed_by_topic[topic];
  const easiestFirst = (q: LocalSeedQuestion) => ({ easy: 0, medium: 1, hard: 2 })[q.difficulty];
  const q =
    (lastMiss && LOCAL_SEED_QUESTIONS.find((x) => x.id === lastMiss.question_id)) ||
    [...LOCAL_SEED_QUESTIONS].filter((x) => x.topic === topic).sort((a, b) => easiestFirst(a) - easiestFirst(b))[0];
  const claimed = lastMiss?.claimed || m?.last_misconception || `Needs simpler intuition for ${topic}.`;
  const correction = q?.explanation_simple || `Let's break ${topic} down step by step using an everyday analogy.`;
  const score = m?.mastery_score ?? 40;
  const { strategy, reason } = chooseStrategy(store, topic, score, m?.wrong_streak ?? 0, rng);
  const { personality, socratic } = parseStrategy(strategy);
  const trace = prerequisiteTrace(mastery, topic);
  const weakPrereq = trace.slice(1).find((n) => n.status === 'WEAK')?.topic;
  const foundation = weakPrereq ? ` Their gap also shows in the prerequisite ${weakPrereq}, so start from that foundation before ${topic}.` : '';
  const style = personality === 'analogy' ? 'everyday analogies' : 'the simplest possible words and one tiny example';
  const card = {
    ...((q?.whiteboard_card as StemBrainCard | undefined) || {
      card_type: 'formula_card' as const,
      title: topic,
      latex: '\\text{Core concept review}',
      highlight_term: null,
      note: correction,
      follow_ups: ['Give an everyday analogy', 'Quiz me with 1 question'],
    }),
    misconception_alert: { claimed, correction },
  } as StemBrainCard;

  const now = nowIso();
  for (const r of store.remediation_runs) if (r.topic === topic && !r.rewarded_at) r.rewarded_at = now;
  store.remediation_runs.push({
    id: nextId(store),
    topic,
    strategy,
    card_question_id: q?.id ?? null,
    mastery_before: score,
    started_at: now,
    completed_at: null,
    rewarded_at: null,
    mastery_after: null,
    reward: null,
  });
  store.remediation_runs = store.remediation_runs.slice(-50);
  logEvent(store, { topic, event_type: 'voice_remediation_started', mastery_before: score, mastery_after: score, payload: { claimed, personality, socratic, strategy, strategy_reason: reason } });

  const subject = q?.subject || m?.subject || 'general_stem';
  return {
    student_id: STUDENT_ID,
    preferred_language: store.student.preferred_language,
    subject,
    topic,
    mastery_score: score,
    claimed_misconception: claimed,
    simple_correction: correction,
    tutor_instructions:
      `[Weak-topic remediation] The student struggled with ${topic} in a test and had the misconception '${claimed}'.${foundation} ` +
      `Explain it from first principles in very simple Hinglish/regional-English using ${style}, short 2-sentence chunks${socratic ? ' and gentle Socratic check-ins' : ''}. Correct the misconception explicitly.`,
    strategy,
    strategy_reason: reason,
    prerequisite_trace: trace,
    mode_update: { personality, socratic },
    keyterms_update: { topic: KEYTERM_DOMAIN[subject] || subject, keyterms: q?.keyterms || [topic] },
    ui_morph: { card },
    starter_prompt: `Explain ${topic} to me in very simple words, starting from the basics. My confusion in the test was: ${claimed}`,
  };
}

export function completeRemediation(store: LocalStore, topic: string) {
  const m = store.topic_mastery.find((x) => x.topic === topic);
  const run = [...store.remediation_runs].reverse().find((r) => r.topic === topic && !r.rewarded_at);
  if (run) run.completed_at = nowIso();
  logEvent(store, {
    topic,
    event_type: 'voice_remediation_completed',
    mastery_before: m?.mastery_score ?? 40,
    mastery_after: m?.mastery_score ?? 40,
    payload: { notes: 'Completed in Live Studio', strategy: run?.strategy ?? null },
  });
}

// ─── profile ─────────────────────────────────────────────────────────────────

export function topicTrends(events: FeedbackLoopEvent[]): Record<string, TopicTrend> {
  const history: Record<string, number[]> = {};
  const scored = new Set(['test_evaluated', 'weak_topic_flagged', 'retest_improved', 'retest_no_gain']);
  for (const e of [...events].sort((a, b) => a.id - b.id)) {
    if (e.mastery_after !== null && scored.has(e.event_type)) (history[e.topic] ||= []).push(e.mastery_after);
  }
  const out: Record<string, TopicTrend> = {};
  for (const [topic, scores] of Object.entries(history)) {
    const recent = scores.slice(-3);
    out[topic] = recent.length < 2 ? 'stable' : recent[recent.length - 1] > recent[0] + 10 ? 'improving' : recent[recent.length - 1] < recent[0] - 10 ? 'declining' : 'stable';
  }
  return out;
}

export function buildProfile(store: LocalStore): StudentProfileResponse {
  const trends = topicTrends(store.feedback_events);
  const mastery = masteryMap(store);
  const rows = [...store.topic_mastery]
    .sort((a, b) => a.mastery_score - b.mastery_score)
    .map((m) => {
      const extra: Partial<TopicMasteryRecord> = { trend: trends[m.topic] || 'stable', prerequisites: PREREQUISITES[m.topic] || [] };
      if (m.status === 'WEAK') {
        const { root, untested } = rootCause(prerequisiteTrace(mastery, m.topic));
        extra.root_topic = root;
        extra.prereq_check = untested;
      }
      return { ...m, ...extra };
    });
  const weak = rows.filter((m) => m.status === 'WEAK');
  const totalAttempts = rows.reduce((s, m) => s + m.attempts_count, 0);
  const totalCorrect = rows.reduce((s, m) => s + m.correct_count, 0);
  const stats = Object.values(store.strategy_stats);
  const overall = stats.filter((s) => s.scope === '*').sort((a, b) => b.q_value - a.q_value);
  const bestByTopic: Record<string, StrategyStat> = {};
  for (const s of stats) if (s.scope !== '*' && (!bestByTopic[s.scope] || s.q_value > bestByTopic[s.scope].q_value)) bestByTopic[s.scope] = s;
  return {
    student: store.student,
    stats: {
      overall_mastery: rows.length ? round1(rows.reduce((s, m) => s + m.mastery_score, 0) / rows.length) : 0,
      tests_completed: store.sessions.filter((s) => s.completed_at).length,
      total_questions_answered: totalAttempts,
      overall_accuracy_pct: totalAttempts ? round1((totalCorrect / totalAttempts) * 100) : 0,
      weak_count: weak.length,
      developing_count: rows.filter((m) => m.status === 'DEVELOPING').length,
      mastered_count: rows.filter((m) => m.status === 'MASTERED').length,
    },
    topic_mastery: rows,
    weak_topics: weak,
    recent_sessions: store.sessions.filter((s) => s.completed_at).slice(0, 12),
    feedback_events: store.feedback_events.slice(0, 30),
    strategy_stats: { overall, best_overall: overall[0] ?? null, best_by_topic: bestByTopic },
    prerequisites: PREREQUISITES,
  };
}
