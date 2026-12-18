import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Lightbulb,
  Mic,
  Play,
  RotateCcw,
  Sparkles,
  Target,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../lib/cn';
import { useNaturalVoice } from '../../hooks/useNaturalVoice';
import { LEARNING_UI, type LearningLanguage } from '../../lib/learningI18n';
import {
  translateDifficulty,
  translateGradedItem,
  translateMisconception,
  translateQuestion,
  translateStatus,
  translateSubject,
  translateTopic,
} from '../../data/learningTranslations';
import { LearningLanguagePicker, SpeakButton } from '../common/LearningLanguagePicker';
import { RichMathText } from './RichMathText';
import {
  DEFAULT_VOICE_SETTINGS,
  QuizStyleSwitch,
  VoiceTestView,
  type VoiceAnswer,
  type VoiceQuizSettings,
} from './VoiceTestView';
import { NARRATION_LABELS, type NarrationStyle } from '../../lib/speechNormalizer';
import {
  STRATEGY_LABELS,
  SUBJECT_LABELS,
  type ActiveTestSession,
  type AnswerCheckResult,
  type AnswerInputMode,
  type PrereqNode,
  type DifficultyLevel,
  type LearningSubject,
  type StudentProfileResponse,
  type TestAnswerInput,
  type TestModeKind,
  type TestSubmissionResult,
} from '../../types/learning';

interface Props {
  profile: StudentProfileResponse;
  backendMode: 'sqlite' | 'local';
  loading: boolean;
  /** Auto-start a test when arriving from the Live Studio banner or Mastery dashboard. */
  initialLaunch?: { mode: TestModeKind; topic: string | null; count?: number } | null;
  onConsumeLaunch?: () => void;
  onStartTest: (opts: {
    mode: TestModeKind;
    subject?: LearningSubject;
    targetTopic?: string | null;
    difficulty?: DifficultyLevel | null;
    count?: number;
  }) => Promise<ActiveTestSession>;
  onSubmitTest: (session: ActiveTestSession, answers: TestAnswerInput[]) => Promise<TestSubmissionResult>;
  /** Instant per-question feedback for the Voice Quiz (read-only). */
  onCheckAnswer: (session: ActiveTestSession, questionId: string, selected: number | null) => Promise<AnswerCheckResult>;
  onExplainWeakTopic: (topic: string) => void;
  onOpenMastery: () => void;
  /** True while a Voice Quiz is on screen (Studio pauses the live tutor's mic meanwhile). */
  onVoiceQuizActive?: (active: boolean) => void;
  language?: LearningLanguage;
  onLanguageChange?: (lang: LearningLanguage) => void;
}

type QuizStyle = 'voice' | 'classic';
const STYLE_KEY = 'vanistem.quizStyle';
const VOICE_SETTINGS_KEY = 'vanistem.voiceQuiz.settings';

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage disabled */
  }
}

const STATUS_STYLES = {
  WEAK: 'border-rose/35 bg-rose/10 text-rose',
  DEVELOPING: 'border-tomato/35 bg-tomato/10 text-tomato-600 dark:text-tomato-400',
  MASTERED: 'border-dusk/35 bg-dusk/10 text-dusk-600 dark:text-dusk-300',
} as const;

const BAR_STYLES = {
  WEAK: 'bg-rose',
  DEVELOPING: 'bg-tomato',
  MASTERED: 'bg-dusk',
} as const;

export function TestModeView({
  profile,
  backendMode,
  loading,
  initialLaunch,
  onConsumeLaunch,
  onStartTest,
  onSubmitTest,
  onCheckAnswer,
  onExplainWeakTopic,
  onOpenMastery,
  onVoiceQuizActive,
  language = 'en-IN',
  onLanguageChange,
}: Props) {
  const ui = LEARNING_UI[language];
  const voice = useNaturalVoice();
  const handleLangChange = (lang: LearningLanguage) => {
    onLanguageChange?.(lang);
    const styleMap: Record<LearningLanguage, NarrationStyle> = {
      'en-IN': 'english',
      'hi-IN': 'hinglish',
      'mr-IN': 'marathi',
      'ta-IN': 'tamil',
    };
    setVoiceSettings({ ...voiceSettings, style: styleMap[lang] });
  };
  const [quizStyle, setQuizStyleState] = useState<QuizStyle>(() => {
    try {
      return window.localStorage.getItem(STYLE_KEY) === 'voice' ? 'voice' : 'classic';
    } catch {
      return 'classic';
    }
  });
  const setQuizStyle = (v: QuizStyle) => {
    setQuizStyleState(v);
    try {
      window.localStorage.setItem(STYLE_KEY, v);
    } catch {
      /* storage disabled */
    }
  };
  const [voiceSettings, setVoiceSettingsState] = useState<VoiceQuizSettings>(() => loadJson(VOICE_SETTINGS_KEY, DEFAULT_VOICE_SETTINGS));
  const setVoiceSettings = (v: VoiceQuizSettings) => {
    setVoiceSettingsState(v);
    saveJson(VOICE_SETTINGS_KEY, v);
  };
  const [inputModes, setInputModes] = useState<Record<string, AnswerInputMode>>({});
  const [phase, setPhase] = useState<'launcher' | 'active' | 'result'>('launcher');
  const [subject, setSubject] = useState<LearningSubject>('all');
  const [difficulty, setDifficulty] = useState<DifficultyLevel | 'adaptive'>('adaptive');
  const [session, setSession] = useState<ActiveTestSession | null>(null);
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number | null>>({});
  const [times, setTimes] = useState<Record<string, number>>({});
  const [showHint, setShowHint] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [result, setResult] = useState<TestSubmissionResult | null>(null);
  const questionStartRef = useRef<number>(Date.now());

  const rawCurrentQ = session?.questions[idx] ?? null;
  const currentQ = useMemo(() => (rawCurrentQ ? translateQuestion(rawCurrentQ, language) : null), [rawCurrentQ, language]);

  // Per-question timer while active.
  useEffect(() => {
    if (phase !== 'active' || !currentQ) return;
    questionStartRef.current = Date.now();
    setElapsedSec(0);
    setShowHint(false);
    const id = window.setInterval(() => {
      setElapsedSec(Math.round((Date.now() - questionStartRef.current) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [phase, idx, currentQ]);

  const beginSession = async (mode: TestModeKind, targetTopic?: string | null, count?: number) => {
    const s = await onStartTest({
      mode,
      subject: targetTopic ? 'all' : subject,
      targetTopic: targetTopic || null,
      difficulty: difficulty === 'adaptive' ? null : difficulty,
      count: count ?? (mode === 'weak_retest' ? 3 : undefined),
    });
    setSession(s);
    setIdx(0);
    setAnswers({});
    setTimes({});
    setInputModes({});
    setResult(null);
    setPhase('active');
  };

  // Auto-launch the requested test (3-Q weak retest, or a 2-Q foundation check).
  useEffect(() => {
    if (!initialLaunch) return;
    onConsumeLaunch?.();
    void beginSession(initialLaunch.mode, initialLaunch.topic, initialLaunch.count);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialLaunch]);

  const recordCurrentTime = () => {
    if (!currentQ) return times;
    const spent = (Date.now() - questionStartRef.current) / 1000;
    const updated = { ...times, [currentQ.id]: (times[currentQ.id] || 0) + spent };
    setTimes(updated);
    questionStartRef.current = Date.now();
    return updated;
  };

  const handleSelectOption = (optIdx: number) => {
    if (!currentQ) return;
    setAnswers((prev) => ({ ...prev, [currentQ.id]: optIdx }));
    setInputModes((prev) => ({ ...prev, [currentQ.id]: 'tap' }));
  };

  // Studio pauses the live tutor's mic while the Voice Quiz talks and listens.
  const voiceActive = phase === 'active' && quizStyle === 'voice' && !!session;
  useEffect(() => {
    if (!voiceActive) return;
    onVoiceQuizActive?.(true);
    return () => onVoiceQuizActive?.(false);
  }, [voiceActive, onVoiceQuizActive]);

  /** Voice answers -> classic state (and back), so switching style mid-test keeps progress. */
  const voiceAnswersFromState = (): Record<string, VoiceAnswer> => {
    const out: Record<string, VoiceAnswer> = {};
    for (const [qid, sel] of Object.entries(answers)) {
      out[qid] = { selected: sel, input_mode: inputModes[qid] ?? 'tap', time_spent_sec: times[qid] ?? 0 };
    }
    return out;
  };

  const adoptVoiceAnswers = (va: Record<string, VoiceAnswer>) => {
    setAnswers(Object.fromEntries(Object.entries(va).map(([k, v]) => [k, v.selected])));
    setTimes(Object.fromEntries(Object.entries(va).map(([k, v]) => [k, v.time_spent_sec])));
    setInputModes(Object.fromEntries(Object.entries(va).map(([k, v]) => [k, v.input_mode])));
  };

  const submitVoice = async (payload: TestAnswerInput[]) => {
    if (!session) return null;
    const res = await onSubmitTest(session, payload);
    setResult(res);
    setPhase('result');
    return res;
  };

  const handleNextOrSubmit = async () => {
    if (!session || !currentQ) return;
    const updatedTimes = recordCurrentTime();
    if (idx < session.questions.length - 1) {
      setIdx((i) => i + 1);
      return;
    }
    const payload: TestAnswerInput[] = session.questions.map((q) => ({
      question_id: q.id,
      selected_option: answers[q.id] ?? null,
      time_spent_sec: Math.round((updatedTimes[q.id] || 1) * 10) / 10,
      input_mode: inputModes[q.id] ?? 'tap',
    }));
    const res = await onSubmitTest(session, payload);
    setResult(res);
    setPhase('result');
  };

  const weakTopics = profile.weak_topics;

  return (
    <div className="mx-auto flex h-full w-full max-w-5xl flex-col overflow-y-auto px-2 pb-10 pt-3 no-scrollbar">
      <AnimatePresence mode="wait">
        {/* ─────────────────────── LAUNCHER ─────────────────────── */}
        {phase === 'launcher' && (
          <motion.div
            key="launcher"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="space-y-6"
          >
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="indic font-mono text-[11px] uppercase tracking-[0.18em] text-tomato">{ui.testEyebrow}</p>
                <h1 className="indic mt-1 font-serif text-3xl tracking-tight md:text-4xl">
                  {ui.testTitle}
                </h1>
                <p className="indic mt-1.5 max-w-2xl text-[14px] text-muted">
                  {ui.testSub}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onLanguageChange && <LearningLanguagePicker language={language} onChange={handleLangChange} />}
                <span className="inline-flex items-center gap-2 rounded-full border bg-panel px-3 py-1.5 font-mono text-[11px] text-muted">
                  <span className={cn('h-2 w-2 rounded-full', backendMode === 'sqlite' ? 'bg-dusk' : 'bg-tomato')} />
                  {backendMode === 'sqlite' ? ui.sqliteLive : ui.offlineStore}
                </span>
              </div>
            </div>

            {/* Highlighted Weak-Topic Retest Banner */}
            {weakTopics.length > 0 && (
              <div className="rounded-2xl border border-rose/30 bg-rose/5 p-5 shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-rose/15 text-rose">
                      <AlertTriangle size={18} />
                    </span>
                    <div>
                      <p className="indic font-mono text-[11px] uppercase tracking-[0.14em] text-rose">{ui.weakFlagged}</p>
                      <p className="indic mt-0.5 text-[15px] font-medium">
                        {translateTopic(weakTopics[0].topic, language)} ({weakTopics[0].mastery_score.toFixed(0)}%)
                        {weakTopics.length > 1 && ` + ${weakTopics.length - 1}`}
                      </p>
                      {weakTopics[0].last_misconception && (
                        <p className="indic mt-1 text-[13px] text-muted">
                          {ui.lastConfusion} {translateMisconception(weakTopics[0].topic, weakTopics[0].last_misconception, language)}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onExplainWeakTopic(weakTopics[0].topic)}
                      className="indic inline-flex items-center gap-2 rounded-full bg-tomato px-4 py-2 text-[13px] font-medium text-white shadow-glow transition hover:bg-tomato-600"
                    >
                      <Mic size={14} /> {ui.explainVoiceBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => void beginSession('weak_retest', weakTopics[0].topic)}
                      className="indic inline-flex items-center gap-2 rounded-full border border-rose/35 bg-panel px-4 py-2 text-[13px] font-medium transition hover:border-rose"
                    >
                      <RotateCcw size={14} /> {ui.retest3Q}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Quiz style: Voice (Duolingo-style, spoken) or Classic (tap) */}
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-panel/80 px-4 py-3">
              <QuizStyleSwitch value={quizStyle} onChange={setQuizStyle} />
              {quizStyle === 'voice' ? (
                <div className="flex flex-wrap items-center gap-2 text-[12px]">
                  <SettingChip
                    on={voiceSettings.handsFree}
                    onClick={() => setVoiceSettings({ ...voiceSettings, handsFree: !voiceSettings.handsFree })}
                    label={`Hands-free auto-read: ${voiceSettings.handsFree ? 'on' : 'off'}`}
                  />
                  <SettingChip
                    on={voiceSettings.lock === 'instant'}
                    onClick={() => setVoiceSettings({ ...voiceSettings, lock: voiceSettings.lock === 'instant' ? 'confirm' : 'instant' })}
                    label={voiceSettings.lock === 'instant' ? 'Answer: instant submit' : 'Answer: confirm with Check'}
                  />
                  <select
                    aria-label="Narration language"
                    value={voiceSettings.style}
                    onChange={(e) => setVoiceSettings({ ...voiceSettings, style: e.target.value as NarrationStyle })}
                    className="rounded-full border bg-canvas/60 px-3 py-1 text-[12px]"
                  >
                    {(Object.keys(NARRATION_LABELS) as NarrationStyle[]).map((k) => (
                      <option key={k} value={k}>
                        {NARRATION_LABELS[k]} narration
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <p className="text-[12.5px] text-muted">Tap through questions. Switch to Voice Quiz to hear every question and answer by speaking.</p>
              )}
            </div>

            {/* Mode Cards */}
            <div className="grid gap-4 md:grid-cols-3">
              <button
                type="button"
                disabled={loading}
                onClick={() => void beginSession('diagnostic')}
                className="group flex flex-col rounded-2xl border bg-panel p-5 text-left shadow-card transition hover:-translate-y-0.5 hover:border-tomato/50"
              >
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-tomato/10 text-tomato">
                  <Sparkles size={18} />
                </span>
                <h2 className="indic mt-4 font-serif text-xl">{ui.quickDiag}</h2>
                <p className="indic mt-1 text-[13px] text-muted">{ui.quickDiagDesc}</p>
                <span className="indic mt-auto inline-flex items-center gap-1.5 pt-4 font-mono text-[11px] uppercase tracking-[0.14em] text-tomato">
                  {ui.start6Q} <ArrowRight size={13} className="transition group-hover:translate-x-0.5" />
                </span>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => void beginSession('topic_practice')}
                className="group flex flex-col rounded-2xl border bg-panel p-5 text-left shadow-card transition hover:-translate-y-0.5 hover:border-dusk/50"
              >
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-dusk/10 text-dusk">
                  <Target size={18} />
                </span>
                <h2 className="indic mt-4 font-serif text-xl">{ui.topicPractice}</h2>
                <p className="indic mt-1 text-[13px] text-muted">{ui.topicPracticeDesc}</p>
                <span className="indic mt-auto inline-flex items-center gap-1.5 pt-4 font-mono text-[11px] uppercase tracking-[0.14em] text-dusk">
                  {ui.practiceBtn} {translateSubject(subject, language)} <ArrowRight size={13} className="transition group-hover:translate-x-0.5" />
                </span>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => void beginSession('weak_retest', weakTopics[0]?.topic ?? null)}
                className="group flex flex-col rounded-2xl border bg-panel p-5 text-left shadow-card transition hover:-translate-y-0.5 hover:border-rose/50"
              >
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-rose/10 text-rose">
                  <RotateCcw size={18} />
                </span>
                <h2 className="indic mt-4 font-serif text-xl">{ui.weakRetest}</h2>
                <p className="indic mt-1 text-[13px] text-muted">{ui.weakRetestDesc}</p>
                <span className="indic mt-auto inline-flex items-center gap-1.5 pt-4 font-mono text-[11px] uppercase tracking-[0.14em] text-rose">
                  {weakTopics.length > 0 ? ui.verifyWeak : ui.run3Q} <ArrowRight size={13} className="transition group-hover:translate-x-0.5" />
                </span>
              </button>
            </div>

            {/* Subject & Difficulty Controls */}
            <div className="grid gap-4 rounded-2xl border bg-panel/80 p-5 md:grid-cols-2">
              <div>
                <p className="indic font-mono text-[11px] uppercase tracking-[0.14em] text-muted">{ui.subjectFilter}</p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {(Object.keys(SUBJECT_LABELS) as LearningSubject[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSubject(key)}
                      className={cn(
                        'indic rounded-full border px-3.5 py-1.5 text-[12.5px] font-medium transition',
                        subject === key ? 'border-ink bg-ink text-canvas' : 'bg-canvas/50 text-muted hover:text-ink',
                      )}
                    >
                      {translateSubject(key, language)}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="indic font-mono text-[11px] uppercase tracking-[0.14em] text-muted">{ui.difficultyLabel}</p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {(['adaptive', 'easy', 'medium', 'hard'] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDifficulty(d)}
                      className={cn(
                        'indic rounded-full border px-3.5 py-1.5 text-[12.5px] font-medium transition',
                        difficulty === d ? 'border-tomato bg-tomato/15 text-tomato' : 'bg-canvas/50 text-muted hover:text-ink',
                      )}
                    >
                      {translateDifficulty(d, language)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* ─────────────────────── VOICE QUIZ ─────────────────────── */}
        {phase === 'active' && session && currentQ && quizStyle === 'voice' && (
          <motion.div key={`voice-${session.session_id}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
            <VoiceTestView
              session={session}
              startIndex={idx}
              initialAnswers={voiceAnswersFromState()}
              settings={voiceSettings}
              onSettingsChange={setVoiceSettings}
              knownWeakTopics={weakTopics.map((w) => w.topic)}
              loading={loading}
              onCheck={onCheckAnswer}
              onFinish={async (payload) => {
                await submitVoice(payload);
              }}
              onExit={() => setPhase('launcher')}
              onSwitchToClassic={(va, at) => {
                adoptVoiceAnswers(va);
                setIdx(at);
                setQuizStyle('classic');
              }}
              onExplainNow={(topic, payload) => {
                void (async () => {
                  if (payload.length) await submitVoice(payload);
                  onExplainWeakTopic(topic);
                })();
              }}
            />
          </motion.div>
        )}

        {/* ─────────────────────── ACTIVE TEST ─────────────────────── */}
        {phase === 'active' && session && currentQ && quizStyle === 'classic' && (
          <motion.div
            key={`active-${session.session_id}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="mx-auto w-full max-w-3xl space-y-5"
          >
            {/* Top Progress Strip */}
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <span className="rounded-full border bg-panel px-3 py-1 font-mono text-[11px] uppercase tracking-[0.12em] text-tomato">
                  {session.mode.replace('_', ' ')}
                </span>
                <span className="indic font-mono text-[12px] text-muted">
                  {ui.questionCounter(idx + 1, session.questions.length)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <QuizStyleSwitch
                  value="classic"
                  onChange={(v) => {
                    if (v !== 'voice') return;
                    voice.stop();
                    recordCurrentTime();
                    setQuizStyle('voice');
                  }}
                />
                {onLanguageChange && <LearningLanguagePicker language={language} onChange={handleLangChange} />}
                <span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-muted">
                  <Clock size={13} /> {elapsedSec}s
                </span>
                <button
                  type="button"
                  onClick={() => {
                    voice.stop();
                    setPhase('launcher');
                  }}
                  className="indic text-[12px] text-muted underline underline-offset-2 hover:text-ink"
                >
                  {ui.exitBtn}
                </button>
              </div>
            </div>

            <div className="h-1.5 overflow-hidden rounded-full bg-sunken">
              <motion.div
                className="h-full rounded-full bg-tomato"
                animate={{ width: `${((idx + 1) / session.questions.length) * 100}%` }}
                transition={{ duration: 0.3 }}
              />
            </div>

            {/* Question Card */}
            <motion.div
              key={currentQ.id}
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              className="rounded-2xl border bg-panel p-6 shadow-card md:p-8"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-dusk/10 px-2.5 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-dusk">
                  {currentQ.topic}
                </span>
                <span className="rounded-full bg-sunken px-2.5 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-muted">
                  {currentQ.subtopic}
                </span>
                <span className="ml-auto rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] uppercase text-muted">
                  {translateDifficulty(currentQ.difficulty, language)}
                </span>
              </div>

              <div className="mt-5 flex items-start justify-between gap-3">
                <h2 className="indic text-lg font-medium leading-relaxed md:text-xl">
                  <RichMathText text={currentQ.prompt} />
                </h2>
                <SpeakButton
                  id={`q-${currentQ.id}-${language}`}
                  segments={[
                    { text: currentQ.prompt, pauseAfterMs: 550 },
                    ...currentQ.options.map((o, i) => ({
                      text: `${ui.optionWord(String.fromCharCode(65 + i))} ${o}`,
                      pauseAfterMs: i < currentQ.options.length - 1 ? 340 : 0,
                    })),
                  ]}
                  language={language}
                  speakingId={voice.speakingId}
                  loadingId={voice.loadingId}
                  onSpeak={(id, text, lang) => void voice.speak(id, text, lang)}
                  onSpeakSequence={(id, segs, lang) => void voice.speakSequence(id, segs, lang)}
                  className="shrink-0"
                />
              </div>

              <div className="mt-6 space-y-2.5">
                {currentQ.options.map((opt, oIdx) => {
                  const selected = answers[currentQ.id] === oIdx;
                  return (
                    <button
                      key={oIdx}
                      type="button"
                      onClick={() => handleSelectOption(oIdx)}
                      className={cn(
                        'flex w-full items-center gap-3.5 rounded-xl border px-4 py-3.5 text-left text-[14px] transition',
                        selected
                          ? 'border-tomato bg-tomato/10 shadow-sm'
                          : 'border-line bg-canvas/40 hover:border-dusk/45 hover:bg-canvas/70',
                      )}
                    >
                      <span
                        className={cn(
                          'grid h-7 w-7 shrink-0 place-items-center rounded-full font-mono text-[12px] font-medium',
                          selected ? 'bg-tomato text-white' : 'bg-sunken text-muted',
                        )}
                      >
                        {String.fromCharCode(65 + oIdx)}
                      </span>
                      <RichMathText text={opt} className="leading-snug" />
                    </button>
                  );
                })}
              </div>

              {/* Simple Hint Toggle */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <button
                  type="button"
                  onClick={() => setShowHint((h) => !h)}
                  className="indic inline-flex items-center gap-1.5 text-[13px] text-dusk transition hover:underline"
                >
                  <Lightbulb size={14} /> {showHint ? ui.hideHint : ui.hintBtn}
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    voice.stop();
                    void handleNextOrSubmit();
                  }}
                  className="indic inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-[13px] font-medium text-canvas transition hover:opacity-90 disabled:opacity-50"
                >
                  {idx < session.questions.length - 1 ? ui.nextQ : ui.submitDiag}
                  <ArrowRight size={14} />
                </button>
              </div>

              <AnimatePresence>
                {showHint && currentQ.simple_hint && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="indic mt-3 rounded-xl border border-dusk/25 bg-dusk/5 px-4 py-3 text-[13px] text-dusk-600 dark:text-dusk-300">
                      <span className="font-medium">{ui.hintPrefix}</span>
                      {currentQ.simple_hint}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          </motion.div>
        )}

        {/* ─────────────────────── DIAGNOSIS RESULT ─────────────────────── */}
        {phase === 'result' && result && (
          <motion.div
            key="result"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-6"
          >
            {/* Score Header */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-panel p-6 shadow-card">
              <div>
                <p className="indic font-mono text-[11px] uppercase tracking-[0.16em] text-tomato">
                  {result.mode === 'weak_retest'
                    ? ui.retestComplete
                    : result.mode === 'topic_practice'
                      ? ui.topicPractice
                      : ui.diagComplete}
                </p>
                <h2 className="indic mt-1 font-serif text-3xl">
                  {ui.scoreLabel} {result.correct_count}/{result.total_questions}{' '}
                  <span className={result.score_pct >= 80 ? 'text-dusk' : result.score_pct >= 55 ? 'text-tomato' : 'text-rose'}>
                    ({result.score_pct.toFixed(0)}%)
                  </span>
                </h2>
                <p className="indic mt-1 text-[13.5px] text-muted">
                  {result.weak_topics.length > 0
                    ? ui.retestSummaryWeak(translateTopic(result.weak_topics[0].topic, language))
                    : ui.retestSummaryStrong}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onLanguageChange && <LearningLanguagePicker language={language} onChange={handleLangChange} />}
                <button
                  type="button"
                  onClick={onOpenMastery}
                  className="indic inline-flex items-center gap-2 rounded-full border bg-canvas/60 px-4 py-2 text-[13px] font-medium transition hover:border-dusk/50"
                >
                  {ui.viewMasteryBtn}
                </button>
                <button
                  type="button"
                  onClick={() => setPhase('launcher')}
                  className="indic inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-canvas"
                >
                  <Play size={13} /> {ui.newTestBtn}
                </button>
              </div>
            </div>

            {/* Root-cause trace (AdaptEd-AI DFS diagnosis over the prerequisite graph) */}
            {(result.remediation_plan.prerequisite_trace?.length ?? 0) > 1 && (
              <div className="rounded-2xl border border-tomato/25 bg-panel p-5 shadow-card">
                <div className="flex items-center gap-2">
                  <Target size={16} className="text-tomato" />
                  <h3 className="font-serif text-lg">Where the gap starts</h3>
                </div>
                <p className="mt-1 text-[12.5px] text-muted">
                  We followed {result.remediation_plan.weak_topic} back through the topics it builds on.
                </p>
                <PrereqChain trace={result.remediation_plan.prerequisite_trace ?? []} />
                <div className="mt-4 flex flex-wrap gap-2">
                  {result.remediation_plan.recommended_topic && (
                    <button
                      type="button"
                      onClick={() => onExplainWeakTopic(result.remediation_plan.recommended_topic as string)}
                      className="inline-flex items-center gap-2 rounded-full bg-tomato px-4 py-2 text-[13px] font-medium text-white shadow-glow transition hover:bg-tomato-600"
                    >
                      <Mic size={14} /> Explain {result.remediation_plan.recommended_topic} simply
                    </button>
                  )}
                  {result.remediation_plan.prereq_check && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() =>
                        void beginSession('topic_practice', result.remediation_plan.prereq_check!.topic, result.remediation_plan.prereq_check!.count)
                      }
                      className="inline-flex items-center gap-2 rounded-full border bg-canvas/60 px-4 py-2 text-[13px] font-medium transition hover:border-dusk/50 disabled:opacity-50"
                    >
                      <Lightbulb size={14} /> Check foundation: {result.remediation_plan.prereq_check.topic} (2 Q)
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Self-learning update: which explanation style worked */}
            {(result.strategy_updates?.length ?? 0) > 0 && (
              <div className="rounded-2xl border border-dusk/30 bg-dusk/5 p-5 shadow-card">
                <div className="flex items-center gap-2">
                  <Sparkles size={16} className="text-dusk" />
                  <h3 className="font-serif text-lg">The tutor learned from this</h3>
                </div>
                {result.strategy_updates!.map((u) => (
                  <p key={u.topic} className="mt-2 text-[13px] text-muted">
                    <span className="font-medium text-ink">“{STRATEGY_LABELS[u.strategy]}”</span> on {u.topic} moved mastery{' '}
                    <span className="font-mono">
                      {u.mastery_before.toFixed(0)}% → {u.mastery_after.toFixed(0)}%
                    </span>{' '}
                    (reward {u.reward >= 0 ? '+' : ''}
                    {u.reward.toFixed(2)}).{' '}
                    {u.reward > 0 ? 'It will be preferred next time.' : 'Next time the tutor will try a different style.'}
                  </p>
                ))}
              </div>
            )}

            {/* Per-Topic Mastery Breakdown */}
            <div className="grid gap-4 md:grid-cols-2">
              {result.topic_results.map((t) => (
                <div key={`${t.subject}-${t.topic}`} className="flex flex-col rounded-2xl border bg-panel p-5 shadow-card">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="indic font-medium">{translateTopic(t.topic, language)}</p>
                      <p className="indic font-mono text-[11px] text-muted">
                        {t.correct}/{t.total} · {ui.nextDiffLabel} {translateDifficulty(t.next_difficulty, language)}
                      </p>
                    </div>
                    <span className={cn('indic rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] font-medium', STATUS_STYLES[t.status])}>
                      {translateStatus(t.status, language)}
                    </span>
                  </div>

                  <div className="mt-3">
                    <div className="flex justify-between font-mono text-[11px] text-muted">
                      <span className="indic">
                        {ui.masteryLabel} {t.mastery_before !== null ? `${t.mastery_before.toFixed(0)}% → ` : ''}
                        <strong className="text-ink">{t.mastery_after.toFixed(0)}%</strong>
                      </span>
                      {t.mastery_before !== null && (
                        <span className={t.delta >= 0 ? 'text-dusk' : 'text-rose'}>
                          {t.delta >= 0 ? '+' : ''}
                          {t.delta.toFixed(0)}%
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-sunken">
                      <motion.div
                        className={cn('h-full rounded-full', BAR_STYLES[t.status])}
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.min(100, Math.max(4, t.mastery_after))}%` }}
                        transition={{ duration: 0.45 }}
                      />
                    </div>
                  </div>

                  {t.root_topic && t.root_topic !== t.topic && (
                    <p className="mt-3 font-mono text-[11px] text-tomato">Root cause: {t.root_topic}</p>
                  )}

                  {t.misconceptions.length > 0 && (
                    <div className="indic mt-3 rounded-xl border border-rose/25 bg-rose/5 px-3 py-2.5 text-[12.5px]">
                      <span className="font-medium text-rose">{ui.detectedMiscLabel}</span>
                      <span className="text-muted">{translateMisconception(t.topic, t.misconceptions[0], language)}</span>
                    </div>
                  )}

                  {t.status !== 'MASTERED' && (
                    <button
                      type="button"
                      onClick={() => onExplainWeakTopic(t.topic)}
                      className="indic mt-4 inline-flex items-center justify-center gap-2 rounded-full bg-tomato px-4 py-2 text-[13px] font-medium text-white shadow-glow transition hover:bg-tomato-600"
                    >
                      <Mic size={14} /> {ui.explainVoiceBtn}
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Answer Review */}
            <div className="rounded-2xl border bg-panel p-5 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="indic font-serif text-lg">{ui.reviewTitle}</h3>
                {onLanguageChange && <LearningLanguagePicker language={language} onChange={handleLangChange} />}
              </div>
              <div className="mt-4 space-y-3">
                {result.graded_items.map((rawItem) => {
                  const item = translateGradedItem(rawItem, language);
                  return (
                    <div key={item.question_id || item.id} className="rounded-xl border bg-canvas/40 p-4">
                      <div className="flex items-start gap-2.5">
                        {item.is_correct ? (
                          <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-dusk" />
                        ) : (
                          <XCircle size={17} className="mt-0.5 shrink-0 text-rose" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="indic text-[13.5px] font-medium">
                              <RichMathText text={item.prompt} />
                            </p>
                            <SpeakButton
                              id={`rev-${item.question_id || item.id}-${language}`}
                              segments={[
                                { text: item.prompt, pauseAfterMs: 420 },
                                { text: item.explanation_simple },
                              ]}
                              language={language}
                              speakingId={voice.speakingId}
                              loadingId={voice.loadingId}
                              onSpeak={(id, text, lang) => void voice.speak(id, text, lang)}
                              onSpeakSequence={(id, segs, lang) => void voice.speakSequence(id, segs, lang)}
                              className="shrink-0"
                            />
                          </div>
                          <p className="indic mt-1.5 text-[13px] text-muted">{item.explanation_simple}</p>
                          {!item.is_correct && item.detected_misconception && (
                            <p className="indic mt-1.5 font-mono text-[11px] text-rose">
                              {ui.trippedUpLabel} {item.detected_misconception}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function SettingChip({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'rounded-full border px-3 py-1 font-medium transition',
        on ? 'border-dusk/40 bg-dusk/10 text-dusk-600 dark:text-dusk-300' : 'bg-canvas/50 text-muted hover:text-ink',
      )}
    >
      {label}
    </button>
  );
}

const CHAIN_STYLES: Record<PrereqNode['status'], string> = {
  ...STATUS_STYLES,
  UNTESTED: 'border-dashed text-muted',
};

/** topic → prerequisite → … chips, coloured by mastery status. */
function PrereqChain({ trace }: { trace: PrereqNode[] }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {trace.map((n, i) => (
        <span key={n.topic} className="inline-flex items-center gap-2">
          {i > 0 && <ArrowRight size={13} className="text-muted" aria-label="builds on" />}
          <span className={cn('rounded-full border px-3 py-1 text-[12px]', CHAIN_STYLES[n.status])}>
            {n.topic}
            <span className="ml-1.5 font-mono text-[10px] opacity-80">
              {n.status === 'UNTESTED' ? 'not tested' : `${n.status} ${Math.round(n.mastery ?? 0)}%`}
            </span>
          </span>
        </span>
      ))}
    </div>
  );
}
