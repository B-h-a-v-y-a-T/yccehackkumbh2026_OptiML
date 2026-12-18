import type { StemBrainCard, TeachingPersonality } from './rtvi';

export type MasteryStatus = 'WEAK' | 'DEVELOPING' | 'MASTERED';
export type TestModeKind = 'diagnostic' | 'topic_practice' | 'weak_retest';
export type DifficultyLevel = 'easy' | 'medium' | 'hard';
export type LearningSubject = 'all' | 'algorithms' | 'circuits' | 'linear_algebra' | 'calculus';
/** Teaching-style arms of the self-learning bandit (personality, optionally with Socratic check-ins). */
export type TeachingStrategy = 'beginner+socratic' | 'analogy+socratic' | 'beginner' | 'analogy';
export type TopicTrend = 'improving' | 'declining' | 'stable';

/** One step of the prerequisite root-cause trace (AdaptEd-AI DFS diagnosis). */
export interface PrereqNode {
  topic: string;
  status: MasteryStatus | 'UNTESTED';
  mastery: number | null;
}

/** Reward applied to the teaching strategy after the 3-question retest. */
export interface StrategyUpdate {
  strategy: TeachingStrategy;
  mastery_before: number;
  mastery_after: number;
  gain: number;
  reward: number;
  q_value_topic: number;
  q_value_overall: number;
}

export interface StrategyStat {
  student_id: string;
  scope: string;
  strategy: TeachingStrategy;
  pulls: number;
  q_value: number;
  last_reward: number | null;
  updated_at: string;
}

export interface LearningQuestion {
  id: string;
  subject: Exclude<LearningSubject, 'all'>;
  topic: string;
  subtopic: string;
  difficulty: DifficultyLevel;
  prompt: string;
  options: string[];
  simple_hint: string;
  concept_tag: string;
  keyterms: string[];
  whiteboard_card: StemBrainCard;
}

export interface LocalSeedQuestion extends LearningQuestion {
  correct_option: number;
  explanation_simple: string;
  misconceptions: Record<string, string>;
}

export interface ActiveTestSession {
  session_id: string;
  student_id: string;
  mode: TestModeKind;
  subject: string;
  target_topic: string | null;
  questions: LearningQuestion[];
}

/** How a question was answered: Voice Quiz (spoken) or tap/click/keyboard. */
export type AnswerInputMode = 'voice' | 'tap';

export interface TestAnswerInput {
  question_id: string;
  selected_option: number | null;
  time_spent_sec: number;
  /** Defaults to 'tap' on the server (older clients send nothing). */
  input_mode?: AnswerInputMode;
}

/** Instant per-question feedback (Voice Quiz). Read-only: submit still records the attempt. */
export interface AnswerCheckResult {
  question_id: string;
  topic: string;
  selected_option: number | null;
  correct_option: number;
  is_correct: boolean;
  explanation_simple: string;
  detected_misconception: string | null;
}

export interface GradedQuestionItem extends LearningQuestion {
  question_id?: string;
  selected_option: number | null;
  correct_option: number;
  is_correct: boolean;
  time_spent_sec: number;
  explanation_simple: string;
  detected_misconception: string | null;
  input_mode?: AnswerInputMode;
}

export interface TopicEvaluationSummary {
  subject: string;
  topic: string;
  correct: number;
  total: number;
  accuracy_pct: number;
  mastery_before: number | null;
  mastery_after: number;
  delta: number;
  status: MasteryStatus;
  wrong_streak: number;
  next_difficulty: DifficultyLevel;
  next_review_at: string;
  misconceptions: string[];
  last_misconception: string | null;
  strategy_update?: StrategyUpdate | null;
  /** Only on weak topics. */
  prerequisite_trace?: PrereqNode[];
  root_topic?: string;
  prereq_check?: string | null;
}

export interface TestSubmissionResult {
  session_id: string;
  student_id: string;
  mode: TestModeKind;
  total_questions: number;
  correct_count: number;
  score_pct: number;
  topic_results: TopicEvaluationSummary[];
  weak_topics: TopicEvaluationSummary[];
  graded_items: GradedQuestionItem[];
  /** How many answers came by voice vs tap. */
  input_modes?: Record<AnswerInputMode, number>;
  feedback_events: Array<{
    topic: string;
    event_type: string;
    mastery_before: number | null;
    mastery_after: number;
  }>;
  strategy_updates?: Array<StrategyUpdate & { topic: string }>;
  remediation_plan: {
    /** Root-cause topic to remediate (may be a prerequisite of weak_topic). */
    recommended_topic: string | null;
    weak_topic?: string | null;
    action: 'voice_remediation' | 'advance_difficulty';
    prerequisite_trace?: PrereqNode[];
    prereq_check?: { topic: string; mode: 'topic_practice'; count: number } | null;
    summary: string;
  };
}

export interface TopicMasteryRecord {
  id: number;
  student_id: string;
  subject: string;
  topic: string;
  mastery_score: number;
  status: MasteryStatus;
  attempts_count: number;
  correct_count: number;
  wrong_streak: number;
  avg_time_sec: number;
  last_misconception: string | null;
  last_tested_at: string | null;
  next_review_at: string | null;
  updated_at: string;
  trend?: TopicTrend;
  prerequisites?: string[];
  root_topic?: string;
  prereq_check?: string | null;
}

export interface FeedbackLoopEvent {
  id: number;
  student_id: string;
  topic: string;
  event_type:
    | 'test_evaluated'
    | 'weak_topic_flagged'
    | 'voice_remediation_started'
    | 'voice_remediation_completed'
    | 'retest_improved'
    | 'retest_no_gain'
    | 'prereq_check_recommended';
  mastery_before: number | null;
  mastery_after: number | null;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface StudentProfileResponse {
  student: {
    id: string;
    name: string;
    preferred_language: string;
    default_personality: string;
    created_at: string;
  };
  stats: {
    overall_mastery: number;
    tests_completed: number;
    total_questions_answered: number;
    overall_accuracy_pct: number;
    weak_count: number;
    developing_count: number;
    mastered_count: number;
  };
  topic_mastery: TopicMasteryRecord[];
  weak_topics: TopicMasteryRecord[];
  recent_sessions: Array<{
    id: string;
    mode: TestModeKind;
    subject: string;
    target_topic: string | null;
    total_questions: number;
    correct_count: number;
    score_pct: number;
    started_at: string;
    completed_at: string | null;
  }>;
  feedback_events: FeedbackLoopEvent[];
  strategy_stats?: {
    overall: StrategyStat[];
    best_overall: StrategyStat | null;
    best_by_topic: Record<string, StrategyStat>;
  };
  prerequisites?: Record<string, string[]>;
}

export interface RemediationPayload {
  student_id: string;
  preferred_language: string;
  subject: string;
  topic: string;
  mastery_score: number;
  claimed_misconception: string;
  simple_correction: string;
  tutor_instructions: string;
  strategy?: TeachingStrategy;
  strategy_reason?: 'explore' | 'learned' | 'default';
  prerequisite_trace?: PrereqNode[];
  mode_update: {
    personality: TeachingPersonality;
    socratic: boolean;
  };
  keyterms_update: {
    topic: string;
    keyterms: string[];
  };
  ui_morph: {
    card: StemBrainCard;
  };
  starter_prompt: string;
}

export const SUBJECT_LABELS: Record<LearningSubject, string> = {
  all: 'All STEM',
  algorithms: 'DSA & Algorithms',
  circuits: 'Circuits (KVL/KCL)',
  linear_algebra: 'Linear Algebra',
  calculus: 'Physics & Calculus',
};

export const STRATEGY_LABELS: Record<TeachingStrategy, string> = {
  'beginner+socratic': 'Basics + check-ins',
  'analogy+socratic': 'Analogies + check-ins',
  beginner: 'Basics, step by step',
  analogy: 'Everyday analogies',
};
