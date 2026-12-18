import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  AudioLines,
  Check,
  Clock,
  Flame,
  Hand,
  Headphones,
  Languages,
  Mic,
  MicOff,
  SkipForward,
  Snail,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVoiceTestEngine, type SpeechPart, type TranscriptEvent } from '../../hooks/useVoiceTestEngine';
import { cn } from '../../lib/cn';
import { disposeQuizSounds, isQuizSoundMuted, playCorrect, playLock, playMicOpen, playWrong, setQuizSoundMuted } from '../../lib/quizSounds';
import { NARRATION, NARRATION_LABELS, toSpeech, type NarrationStyle } from '../../lib/speechNormalizer';
import { matchVoiceAnswer, optionLetter } from '../../lib/voiceAnswerMatcher';
import { translateQuestion } from '../../data/learningTranslations';
import type { LearningLanguage } from '../../lib/learningI18n';
import type { ActiveTestSession, AnswerCheckResult, AnswerInputMode, TestAnswerInput } from '../../types/learning';
import { RichMathText } from './RichMathText';

/** One recorded answer in the Voice Quiz (fed to the same submit as Classic). */
export interface VoiceAnswer {
  selected: number | null;
  input_mode: AnswerInputMode;
  time_spent_sec: number;
}

export interface VoiceQuizSettings {
  /** Auto-read question + options and keep the mic open. */
  handsFree: boolean;
  style: NarrationStyle;
  /** 'instant': a matched answer locks after 450 ms; 'confirm': wait for Check / "check". */
  lock: 'instant' | 'confirm';
}

export const DEFAULT_VOICE_SETTINGS: VoiceQuizSettings = { handsFree: true, style: 'hinglish', lock: 'instant' };

/** Window event the Demo Simulator uses to "speak" into the quiz without a microphone. */
export const VOICE_QUIZ_SIMULATE_EVENT = 'vanistem:voice-quiz-simulate';
export type VoiceQuizSimulateDetail = { text: string } | { kind: 'wrong' };

/**
 * IDLE -> READING_QUESTION -> READING_OPTIONS -> LISTENING -> MATCHED -> FEEDBACK -> NEXT
 * (replays and per-option reads go back to LISTENING when they finish).
 */
export type VoiceQuizPhase = 'IDLE' | 'READING_QUESTION' | 'READING_OPTIONS' | 'LISTENING' | 'MATCHED' | 'FEEDBACK' | 'NEXT';

interface Props {
  session: ActiveTestSession;
  startIndex: number;
  initialAnswers: Record<string, VoiceAnswer>;
  settings: VoiceQuizSettings;
  onSettingsChange: (s: VoiceQuizSettings) => void;
  /** Topics already WEAK in the profile: one more miss there is enough to flag them. */
  knownWeakTopics: string[];
  loading: boolean;
  onCheck: (session: ActiveTestSession, questionId: string, selected: number | null) => Promise<AnswerCheckResult>;
  onFinish: (answers: TestAnswerInput[]) => void | Promise<void>;
  onExit: () => void;
  onSwitchToClassic: (answers: Record<string, VoiceAnswer>, idx: number) => void;
  /** End the test now with the answers so far and open Live Studio remediation for `topic`. */
  onExplainNow: (topic: string, answers: TestAnswerInput[]) => void;
}

const LOCK_MS = 450;
const QUESTION_PAUSE_MS = 550;
const OPTION_GAP_MS = 340;

const HINTS = ['“Option B”', '“Repeat”', '“Slow”', '“Read option C”', '“Skip”'];

export function VoiceTestView({
  session,
  startIndex,
  initialAnswers,
  settings,
  onSettingsChange,
  knownWeakTopics,
  loading,
  onCheck,
  onFinish,
  onExit,
  onSwitchToClassic,
  onExplainNow,
}: Props) {
  const [idx, setIdx] = useState(startIndex);
  const [answers, setAnswers] = useState<Record<string, VoiceAnswer>>(initialAnswers);
  const [results, setResults] = useState<Record<string, boolean>>({});
  const [phase, setPhase] = useState<VoiceQuizPhase>('IDLE');
  const [selected, setSelected] = useState<number | null>(null);
  const [inputMode, setInputMode] = useState<AnswerInputMode>('tap');
  const [heard, setHeard] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<AnswerCheckResult | null>(null);
  const [streak, setStreak] = useState(0);
  const [, setMisses] = useState<Record<string, number>>({});
  const [weakSpotted, setWeakSpotted] = useState<string | null>(null);
  const [notHeard, setNotHeard] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [sfxMuted, setSfxMuted] = useState(isQuizSoundMuted());
  const [checking, setChecking] = useState(false);

  const rawQ = session.questions[idx];
  const langMap: Record<NarrationStyle, LearningLanguage> = {
    english: 'en-IN',
    hinglish: 'hi-IN',
    marathi: 'mr-IN',
    tamil: 'ta-IN',
  };
  const activeLang = langMap[settings.style] || 'en-IN';
  const q = useMemo(() => translateQuestion(rawQ, activeLang), [rawQ, activeLang]);
  const total = session.questions.length;
  const N = NARRATION[settings.style];

  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const startRef = useRef(Date.now());
  const lockTimer = useRef<number | null>(null);
  const checkingRef = useRef(false);
  const handleTranscriptRef = useRef<(ev: TranscriptEvent) => void>(() => {});

  const engine = useVoiceTestEngine({
    style: settings.style,
    onTranscript: (ev) => handleTranscriptRef.current(ev),
  });
  const { speak, stopSpeaking, startListening, stopListening, prefetch } = engine;

  // ── speech parts for the current question ──
  const parts = useMemo(() => {
    const question: SpeechPart = {
      key: 'question',
      text: `${N.question(idx + 1)} ${toSpeech(q.prompt)}`,
      cacheId: `${q.id}_question`,
    };
    const options: SpeechPart[] = q.options.map((opt, i) => ({
      key: `option-${i}`,
      text: `${N.option(optionLetter(i))} ${toSpeech(opt)}`,
      cacheId: `${q.id}_option-${i}`,
      pauseAfterMs: i < q.options.length - 1 ? OPTION_GAP_MS : 0,
    }));
    return { question, options };
  }, [N, idx, q]);

  const toListening = useCallback(() => {
    if (phaseRef.current === 'FEEDBACK' || phaseRef.current === 'NEXT') return;
    setPhase(selectedRef.current !== null && settingsRef.current.lock === 'confirm' ? 'MATCHED' : 'LISTENING');
  }, []);

  const readQuestionAndOptions = useCallback(
    async (rate = 1) => {
      setPhase('READING_QUESTION');
      const done = await speak([{ ...parts.question, pauseAfterMs: QUESTION_PAUSE_MS }, ...parts.options], {
        rate,
        onPart: (key) => setPhase(key === 'question' ? 'READING_QUESTION' : 'READING_OPTIONS'),
      });
      if (done) toListening();
    },
    [parts, speak, toListening],
  );

  const readQuestion = useCallback(
    async (rate = 1) => {
      setPhase('READING_QUESTION');
      if (await speak([parts.question], { rate })) toListening();
    },
    [parts, speak, toListening],
  );

  const readOptions = useCallback(async () => {
    setPhase('READING_OPTIONS');
    if (await speak(parts.options)) toListening();
  }, [parts, speak, toListening]);

  /** Speaker button on a card: read only that option, never select it. */
  const readOption = useCallback(
    async (i: number) => {
      const before = phaseRef.current;
      if (before !== 'FEEDBACK') setPhase('READING_OPTIONS');
      const done = await speak([{ ...parts.options[i], pauseAfterMs: 0 }]);
      if (done && before !== 'FEEDBACK') toListening();
    },
    [parts, speak, toListening],
  );

  // ── per-question reset + hands-free auto-read ──
  useEffect(() => {
    setSelected(null);
    setHeard(null);
    setFeedback(null);
    setNotHeard(null);
    setInputMode('tap');
    setPhase('IDLE');
    startRef.current = Date.now();
    setElapsed(0);
    const timer = window.setInterval(() => setElapsed(Math.round((Date.now() - startRef.current) / 1000)), 500);
    // warm Sarvam audio for this question and the next one
    prefetch([parts.question, ...parts.options]);
    if (settingsRef.current.handsFree) {
      // browser recognition can listen while we read (speaking over us = barge-in)
      if (engine.sttTier === 'browser') startListening();
      void readQuestionAndOptions();
    } else {
      setPhase('LISTENING');
    }
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx]);

  useEffect(() => {
    const next = session.questions[idx + 1];
    if (!next) return;
    prefetch([
      { key: 'question', text: `${N.question(idx + 2)} ${toSpeech(next.prompt)}`, cacheId: `${next.id}_question` },
      ...next.options.map((opt, i) => ({ key: `option-${i}`, text: `${N.option(optionLetter(i))} ${toSpeech(opt)}`, cacheId: `${next.id}_option-${i}` })),
    ]);
  }, [N, idx, prefetch, session.questions]);

  // ── grading ──
  const recordAndBuild = useCallback(
    (extra?: Record<string, VoiceAnswer>): TestAnswerInput[] => {
      const all = { ...answers, ...(extra || {}) };
      return session.questions
        .filter((x) => all[x.id])
        .map((x) => ({
          question_id: x.id,
          selected_option: all[x.id].selected,
          time_spent_sec: Math.max(1, Math.round(all[x.id].time_spent_sec * 10) / 10),
          input_mode: all[x.id].input_mode,
        }));
    },
    [answers, session.questions],
  );

  const evaluate = useCallback(
    async (option: number | null, mode: AnswerInputMode) => {
      if (lockTimer.current) window.clearTimeout(lockTimer.current);
      lockTimer.current = null;
      if (checkingRef.current || phaseRef.current === 'FEEDBACK') return;
      checkingRef.current = true;
      setChecking(true);
      stopSpeaking();
      const spent = (Date.now() - startRef.current) / 1000;
      try {
        const res = await onCheck(session, q.id, option);
        setAnswers((a) => ({ ...a, [q.id]: { selected: option, input_mode: mode, time_spent_sec: spent } }));
        setResults((r) => ({ ...r, [q.id]: res.is_correct }));
        setFeedback(res);
        setPhase('FEEDBACK');
        if (res.is_correct) {
          playCorrect();
          setStreak((s) => s + 1);
        } else {
          playWrong();
          setStreak(0);
          setMisses((m) => {
            const count = (m[res.topic] || 0) + 1;
            if (count >= 2 || knownWeakTopics.includes(res.topic)) setWeakSpotted(res.topic);
            return { ...m, [res.topic]: count };
          });
        }
        if (settingsRef.current.handsFree) {
          const letter = optionLetter(res.correct_option);
          const text = res.is_correct
            ? N.correct
            : `${option === null ? N.skipped + ' ' : ''}${N.wrong(letter)} ${toSpeech(res.explanation_simple)}`;
          void speak([{ key: 'feedback', text, cacheId: `${q.id}_feedback_${res.is_correct ? 'ok' : option ?? 'skip'}` }]);
        }
      } finally {
        checkingRef.current = false;
        setChecking(false);
      }
    },
    [N, knownWeakTopics, onCheck, q.id, session, speak, stopSpeaking],
  );

  const choose = useCallback(
    (option: number, mode: AnswerInputMode, heardText?: string) => {
      if (phaseRef.current === 'FEEDBACK' || phaseRef.current === 'NEXT' || checkingRef.current) return;
      if (option < 0 || option >= q.options.length) return;
      stopSpeaking();
      if (lockTimer.current) window.clearTimeout(lockTimer.current);
      setSelected(option);
      setInputMode(mode);
      setHeard(heardText ?? null);
      setNotHeard(null);
      setPhase('MATCHED');
      if (mode === 'voice') playLock();
      if (settingsRef.current.lock === 'instant') {
        lockTimer.current = window.setTimeout(() => void evaluate(option, mode), LOCK_MS);
      }
    },
    [evaluate, q.options.length, stopSpeaking],
  );

  const continueNext = useCallback(async () => {
    if (phaseRef.current !== 'FEEDBACK') return;
    setPhase('NEXT');
    stopSpeaking();
    if (idx < total - 1) {
      setIdx((i) => i + 1);
      return;
    }
    stopListening();
    await onFinish(recordAndBuild());
  }, [idx, onFinish, recordAndBuild, stopListening, stopSpeaking, total]);

  // ── voice input ──
  handleTranscriptRef.current = ({ text, isFinal }: TranscriptEvent) => {
    let current = phaseRef.current;
    // the engine already stopped speaking (barge-in): we are listening now, not reading
    if (current === 'READING_QUESTION' || current === 'READING_OPTIONS' || current === 'IDLE') {
      current = 'LISTENING';
      phaseRef.current = current;
      setPhase(current);
    }
    const match = matchVoiceAnswer(text, q.options, isFinal);
    if (current === 'FEEDBACK' || current === 'NEXT') {
      if (match.kind === 'command' && (match.command === 'next' || match.command === 'check')) void continueNext();
      else if (match.kind === 'command' && match.command === 'readOption' && match.option !== undefined) void readOption(match.option);
      return;
    }
    if (match.kind === 'select') {
      choose(match.option, 'voice', text);
      if (!settingsRef.current.handsFree) stopListening();
      return;
    }
    if (match.kind === 'command') {
      setNotHeard(null);
      switch (match.command) {
        case 'repeat':
          void readQuestion(1);
          break;
        case 'slow':
          void readQuestion(engine.SLOW_RATE);
          break;
        case 'readOption':
          if (match.option !== undefined) void readOption(match.option);
          break;
        case 'readOptions':
          void readOptions();
          break;
        case 'skip':
          void evaluate(null, 'voice');
          break;
        case 'check':
          if (selectedRef.current !== null) void evaluate(selectedRef.current, inputMode);
          break;
        case 'next':
          break;
      }
      return;
    }
    if (isFinal) setNotHeard(text);
  };

  const toggleMic = useCallback(() => {
    if (engine.listening) {
      stopListening();
      return;
    }
    stopSpeaking(); // tapping the mic is a barge-in
    playMicOpen();
    if (startListening() && phaseRef.current !== 'FEEDBACK' && phaseRef.current !== 'MATCHED') setPhase('LISTENING');
  }, [engine.listening, startListening, stopListening, stopSpeaking]);

  // ── keyboard: 1-4 / A-D select, Space mic, R replay, Enter continue/check ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      const pick = '1234'.indexOf(k) >= 0 ? '1234'.indexOf(k) : 'abcd'.indexOf(k);
      if (pick >= 0 && k.length === 1) {
        e.preventDefault();
        choose(pick, 'tap');
      } else if (k === ' ') {
        e.preventDefault();
        toggleMic();
      } else if (k === 'r') {
        e.preventDefault();
        void readQuestion(e.shiftKey ? engine.SLOW_RATE : 1);
      } else if (k === 'enter') {
        e.preventDefault();
        if (phaseRef.current === 'FEEDBACK') void continueNext();
        else if (phaseRef.current === 'MATCHED' && selectedRef.current !== null) void evaluate(selectedRef.current, inputMode);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [choose, continueNext, engine.SLOW_RATE, evaluate, inputMode, readQuestion, toggleMic]);

  // ── Demo Simulator: "speak" into the quiz without a microphone ──
  const simulate = useCallback(
    async (detail: VoiceQuizSimulateDetail) => {
      if ('text' in detail) {
        handleTranscriptRef.current({ text: detail.text, isFinal: true });
        return;
      }
      // wrong answer: find an incorrect option with the read-only check, then "say" it
      if (phaseRef.current === 'FEEDBACK') return;
      for (let i = 0; i < q.options.length; i++) {
        const r = await onCheck(session, q.id, i);
        if (!r.is_correct) {
          handleTranscriptRef.current({ text: `option ${optionLetter(i)}`, isFinal: true });
          return;
        }
      }
    },
    [onCheck, q, session],
  );
  useEffect(() => {
    const onSim = (e: Event) => void simulate((e as CustomEvent<VoiceQuizSimulateDetail>).detail);
    window.addEventListener(VOICE_QUIZ_SIMULATE_EVENT, onSim);
    return () => window.removeEventListener(VOICE_QUIZ_SIMULATE_EVENT, onSim);
  }, [simulate]);

  // ── teardown ──
  useEffect(
    () => () => {
      if (lockTimer.current) window.clearTimeout(lockTimer.current);
      disposeQuizSounds();
    },
    [],
  );

  const exitTo = (fn: () => void) => {
    stopSpeaking();
    stopListening();
    fn();
  };

  const toggleHandsFree = () => {
    const next = !settings.handsFree;
    onSettingsChange({ ...settings, handsFree: next });
    if (next) {
      if (engine.sttTier === 'browser') startListening();
      if (phaseRef.current === 'LISTENING' || phaseRef.current === 'IDLE') void readQuestionAndOptions();
    } else {
      stopSpeaking();
      stopListening();
      if (phaseRef.current !== 'FEEDBACK' && phaseRef.current !== 'MATCHED') setPhase('LISTENING');
    }
  };

  const speakingQuestion = engine.activePart === 'question';
  const reading = phase === 'READING_QUESTION' || phase === 'READING_OPTIONS';
  const showSimRow = engine.sttTier === 'none' || !!engine.micError;

  return (
    <div className="relative mx-auto flex w-full max-w-3xl flex-col gap-4 pb-4">
      {/* ── top bar ── */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          aria-label="Exit voice quiz"
          onClick={() => exitTo(onExit)}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-ink/5 hover:text-ink"
        >
          <X size={18} />
        </button>
        <SegmentedProgress session={session} idx={idx} results={results} />
        <StreakBadge streak={streak} />
        <button
          type="button"
          onClick={toggleHandsFree}
          aria-pressed={settings.handsFree}
          title="Hands-free: read every question aloud and keep the mic open"
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.1em] transition',
            settings.handsFree ? 'border-dusk/40 bg-dusk/10 text-dusk-600 dark:text-dusk-300' : 'bg-panel text-muted hover:text-ink',
          )}
        >
          {settings.handsFree ? <Headphones size={13} /> : <Hand size={13} />} Hands-free {settings.handsFree ? 'on' : 'off'}
        </button>
        <button
          type="button"
          aria-label={sfxMuted ? 'Unmute sound effects' : 'Mute sound effects'}
          onClick={() => {
            setQuizSoundMuted(!sfxMuted);
            setSfxMuted(!sfxMuted);
          }}
          className="grid h-8 w-8 place-items-center rounded-full border bg-panel text-muted transition hover:text-ink"
        >
          {sfxMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
        </button>
        <QuizStyleSwitch value="voice" onChange={(v) => v === 'classic' && exitTo(() => onSwitchToClassic(answers, idx))} />
      </div>

      {/* ── question card ── */}
      <motion.div
        key={q.id}
        initial={{ opacity: 0, x: 18 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.25 }}
        className="rounded-3xl border bg-panel p-5 shadow-card md:p-7"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-dusk/10 px-2.5 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-dusk-600 dark:text-dusk-300">
            {q.topic}
          </span>
          <span className="rounded-full bg-sunken px-2.5 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-muted">{q.difficulty}</span>
          <span className="ml-auto inline-flex items-center gap-1.5 font-mono text-[11.5px] text-muted">
            <Clock size={12} /> {elapsed}s
          </span>
        </div>

        <div className="mt-5 flex items-start gap-4">
          <div className="flex shrink-0 flex-col items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.93 }}
              aria-label="Play question"
              onClick={() => void readQuestion(1)}
              className={cn(
                'relative grid h-14 w-14 place-items-center rounded-2xl text-white shadow-glow transition',
                'border-b-4 border-tomato-600 bg-tomato hover:bg-tomato-400 active:border-b-2',
              )}
            >
              {speakingQuestion && engine.speakingRate === 1 ? <WaveBars className="text-white" /> : <Volume2 size={24} />}
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.93 }}
              aria-label="Play question slowly"
              title="Slow replay (0.72x)"
              onClick={() => void readQuestion(engine.SLOW_RATE)}
              className="grid h-10 w-10 place-items-center rounded-xl border border-b-[3px] bg-canvas text-tomato transition hover:border-tomato/50 active:border-b"
            >
              {speakingQuestion && engine.speakingRate !== 1 ? <WaveBars className="text-tomato" /> : <Snail size={18} />}
            </motion.button>
          </div>
          <div className="min-w-0 flex-1">
            <h2 className={cn('text-lg font-medium leading-relaxed transition md:text-xl', speakingQuestion && 'text-tomato-600 dark:text-tomato-400')}>
              <RichMathText text={q.prompt} />
            </h2>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void readOptions()}
                className="inline-flex items-center gap-1.5 rounded-full border bg-canvas/60 px-3 py-1 text-[12px] font-medium text-muted transition hover:border-tomato/40 hover:text-ink"
              >
                <AudioLines size={13} /> Read options aloud
              </button>
              <LanguagePill value={settings.style} onChange={(style) => onSettingsChange({ ...settings, style })} />
            </div>
          </div>
        </div>

        {/* ── 2x2 voice-enabled option grid ── */}
        <div className="mt-6 grid gap-3 md:grid-cols-2">
          {q.options.map((opt, i) => (
            <OptionCard
              key={i}
              index={i}
              text={opt}
              speaking={engine.activePart === `option-${i}`}
              selected={selected === i}
              heard={selected === i && inputMode === 'voice' ? heard : null}
              verdict={
                feedback
                  ? i === feedback.correct_option
                    ? 'correct'
                    : i === feedback.selected_option
                      ? 'wrong'
                      : 'dim'
                  : null
              }
              disabled={phase === 'FEEDBACK' || checking}
              onChoose={() => choose(i, 'tap')}
              onSpeak={() => void readOption(i)}
            />
          ))}
        </div>

        {settings.lock === 'confirm' && phase === 'MATCHED' && selected !== null && (
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              disabled={checking}
              onClick={() => void evaluate(selected, inputMode)}
              className="inline-flex items-center gap-2 rounded-2xl border-b-4 border-ink/60 bg-ink px-6 py-2.5 text-[14px] font-medium text-canvas transition active:border-b-2 disabled:opacity-50"
            >
              Check <span className="font-mono text-[11px] opacity-70">(Enter / “check”)</span>
            </button>
          </div>
        )}
      </motion.div>

      {/* ── feedback card: takes the dock's place, so it never covers the options ── */}
      <AnimatePresence>
        {phase === 'FEEDBACK' && feedback && (
          <FeedbackDrawer
            key={`fb-${q.id}`}
            result={feedback}
            option={q.options[feedback.correct_option]}
            correctPhrase={N.correct}
            weakTopic={weakSpotted && !feedback.is_correct && weakSpotted === feedback.topic ? weakSpotted : null}
            isLast={idx === total - 1}
            loading={loading}
            onContinue={() => void continueNext()}
            onExplainNow={(topic) => exitTo(() => onExplainNow(topic, recordAndBuild()))}
          />
        )}
      </AnimatePresence>

      {/* ── voice capture dock ── */}
      <div className={cn('flex flex-col items-center gap-2.5', phase === 'FEEDBACK' && feedback && 'hidden')}>
        <div className="h-7 max-w-full">
          <AnimatePresence mode="wait">
            {engine.interim ? (
              <motion.p key="interim" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="truncate rounded-full bg-dusk/10 px-3.5 py-1 text-[13px] text-dusk-600 dark:text-dusk-300">
                “{engine.interim}”
              </motion.p>
            ) : notHeard ? (
              <motion.p key="miss" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="truncate text-[12.5px] text-muted">
                Heard “{notHeard}” — try “Option B”, or say the answer itself
              </motion.p>
            ) : engine.micError ? (
              <motion.p key="err" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex max-w-[44rem] items-center gap-2 text-[12.5px] text-rose">
                <span className="truncate">{engine.micError}</span>
                {engine.sttTier !== 'none' && (
                  <button type="button" onClick={toggleMic} className="shrink-0 rounded-full border border-rose/40 px-2 py-0.5 text-[11px] font-medium hover:bg-rose/10">
                    Try again
                  </button>
                )}
              </motion.p>
            ) : engine.hearing ? (
              <motion.p key="hearing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-[12.5px] text-dusk-600 dark:text-dusk-300">
                Hearing you…
              </motion.p>
            ) : reading ? (
              <motion.p key="reading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-[12.5px] text-muted">
                Reading aloud… speak or tap the mic any time to answer
              </motion.p>
            ) : null}
          </AnimatePresence>
        </div>

        <div className="relative grid place-items-center">
          {engine.listening && (
            <>
              <motion.span className="absolute h-20 w-20 rounded-full bg-dusk/25" animate={{ scale: [1, 1.55], opacity: [0.6, 0] }} transition={{ duration: 1.4, repeat: Infinity }} />
              <motion.span className="absolute h-20 w-20 rounded-full bg-dusk/20" animate={{ scale: [1, 1.9], opacity: [0.45, 0] }} transition={{ duration: 1.4, repeat: Infinity, delay: 0.45 }} />
            </>
          )}
          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={toggleMic}
            disabled={engine.sttTier === 'none'}
            aria-pressed={engine.listening}
            aria-label={engine.listening ? 'Stop listening' : 'Tap to speak your answer'}
            className={cn(
              'relative grid h-20 w-20 place-items-center rounded-full border-b-4 text-white shadow-card transition disabled:opacity-40',
              engine.listening ? 'border-dusk-600 bg-dusk' : 'border-ink/50 bg-ink/85 text-canvas hover:bg-ink',
            )}
          >
            {engine.listening ? <Mic size={30} /> : engine.sttTier === 'none' ? <MicOff size={28} /> : <Mic size={30} />}
          </motion.button>
        </div>
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
          {engine.listening ? (engine.sttTier === 'sarvam' ? 'Recording… tap to finish' : 'Listening… just say your answer') : 'Tap to speak answer'} <span className="normal-case tracking-normal">· Space</span>
        </p>
        <div className="flex flex-wrap justify-center gap-1.5 text-[11.5px] text-muted">
          <span>Try saying:</span>
          {HINTS.map((h) => (
            <span key={h} className="rounded-full border bg-panel px-2 py-0.5">
              {h}
            </span>
          ))}
        </div>
        <p className="font-mono text-[10px] text-muted/80">
          Voice: {engine.ttsTier === 'sarvam' ? 'Sarvam bulbul' : engine.ttsTier === 'browser' ? 'browser speech' : 'off'} · Listening:{' '}
          {engine.sttTier === 'browser' ? 'browser recognition' : engine.sttTier === 'sarvam' ? 'Sarvam saaras' : 'not supported'} · Keys 1-4 / A-D, R, Enter
        </p>
        {showSimRow && <SimulateRow onSimulate={(d) => void simulate(d)} />}
      </div>

    </div>
  );
}

// ─────────────────────────────── pieces ───────────────────────────────

function WaveBars({ className }: { className?: string }) {
  return (
    <span className={cn('flex h-5 items-end gap-[3px]', className)} aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <motion.span
          key={i}
          className="w-[3px] rounded-full bg-current"
          animate={{ height: ['30%', '100%', '45%', '80%', '30%'] }}
          transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.12, ease: 'easeInOut' }}
        />
      ))}
    </span>
  );
}

function SegmentedProgress({ session, idx, results }: { session: ActiveTestSession; idx: number; results: Record<string, boolean> }) {
  return (
    <div className="flex min-w-[140px] flex-1 gap-1.5" role="progressbar" aria-valuemin={0} aria-valuemax={session.questions.length} aria-valuenow={idx + 1}>
      {session.questions.map((x, i) => {
        const r = results[x.id];
        return (
          <div key={x.id} className="h-3 flex-1 overflow-hidden rounded-full bg-sunken">
            <motion.div
              className={cn('h-full rounded-full', r === true ? 'bg-dusk' : r === false ? 'bg-rose' : 'bg-tomato')}
              initial={false}
              animate={{ width: r !== undefined ? '100%' : i === idx ? '45%' : '0%' }}
              transition={{ type: 'spring', stiffness: 260, damping: 26 }}
            />
          </div>
        );
      })}
    </div>
  );
}

function StreakBadge({ streak }: { streak: number }) {
  return (
    <motion.span
      key={streak}
      initial={{ scale: streak > 0 ? 1.25 : 1 }}
      animate={{ scale: 1 }}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[12px] font-semibold',
        streak > 0 ? 'border-tomato/40 bg-tomato/10 text-tomato-600 dark:text-tomato-400' : 'bg-panel text-muted',
      )}
      title="Correct answers in a row"
    >
      <Flame size={13} /> {streak}
    </motion.span>
  );
}

export function QuizStyleSwitch({ value, onChange }: { value: 'voice' | 'classic'; onChange: (v: 'voice' | 'classic') => void }) {
  return (
    <div role="radiogroup" aria-label="Quiz style" className="inline-flex rounded-full border bg-panel p-0.5 text-[12px] font-medium">
      {(['voice', 'classic'] as const).map((v) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1 transition', value === v ? 'bg-ink text-canvas' : 'text-muted hover:text-ink')}
        >
          {v === 'voice' ? <Mic size={12} /> : <Hand size={12} />} {v === 'voice' ? 'Voice Quiz' : 'Classic Quiz'}
        </button>
      ))}
    </div>
  );
}

function LanguagePill({ value, onChange }: { value: NarrationStyle; onChange: (s: NarrationStyle) => void }) {
  return (
    <div className="inline-flex items-center gap-1 rounded-full border bg-canvas/60 p-0.5 pl-2 text-[11.5px]" role="radiogroup" aria-label="Narration language">
      <Languages size={12} className="text-muted" />
      {(Object.keys(NARRATION_LABELS) as NarrationStyle[]).map((s) => (
        <button
          key={s}
          type="button"
          role="radio"
          aria-checked={value === s}
          onClick={() => onChange(s)}
          className={cn('rounded-full px-2 py-0.5 transition', value === s ? 'bg-tomato/15 font-medium text-tomato-600 dark:text-tomato-400' : 'text-muted hover:text-ink')}
        >
          {NARRATION_LABELS[s]}
        </button>
      ))}
    </div>
  );
}

function OptionCard({
  index,
  text,
  speaking,
  selected,
  heard,
  verdict,
  disabled,
  onChoose,
  onSpeak,
}: {
  index: number;
  text: string;
  speaking: boolean;
  selected: boolean;
  heard: string | null;
  verdict: 'correct' | 'wrong' | 'dim' | null;
  disabled: boolean;
  onChoose: () => void;
  onSpeak: () => void;
}) {
  const letter = optionLetter(index);
  return (
    <motion.div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-pressed={selected}
      aria-label={`Option ${letter}`}
      onClick={() => !disabled && onChoose()}
      onKeyDown={(e) => {
        if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          e.stopPropagation();
          onChoose();
        }
      }}
      whileTap={disabled ? undefined : { y: 2 }}
      animate={speaking ? { boxShadow: ['0 0 0 0 rgba(224,64,40,0.35)', '0 0 0 6px rgba(224,64,40,0)'] } : { boxShadow: '0 0 0 0 rgba(0,0,0,0)' }}
      transition={speaking ? { duration: 1.1, repeat: Infinity } : { duration: 0.2 }}
      className={cn(
        'group relative flex min-h-[68px] cursor-pointer items-center gap-3 rounded-2xl border-2 border-b-4 px-4 py-3 text-left text-[14.5px] transition-colors',
        verdict === 'correct' && 'border-dusk bg-dusk/15 text-ink',
        verdict === 'wrong' && 'border-rose bg-rose/10',
        verdict === 'dim' && 'opacity-50',
        !verdict && selected && 'border-dusk bg-dusk/10',
        !verdict && !selected && speaking && 'border-tomato bg-tomato/5',
        !verdict && !selected && !speaking && 'border-line bg-canvas/40 hover:border-dusk/45 hover:bg-canvas/70',
        disabled && 'cursor-default',
      )}
    >
      <span
        className={cn(
          'grid h-8 w-8 shrink-0 place-items-center rounded-xl border-2 font-mono text-[12.5px] font-semibold',
          verdict === 'correct' ? 'border-dusk bg-dusk text-white' : verdict === 'wrong' ? 'border-rose bg-rose text-white' : selected ? 'border-dusk bg-dusk text-white' : speaking ? 'border-tomato text-tomato' : 'border-line text-muted',
        )}
      >
        {verdict === 'correct' ? <Check size={15} /> : verdict === 'wrong' ? <X size={15} /> : letter}
      </span>
      <RichMathText text={text} className="min-w-0 flex-1 leading-snug" />
      {heard && (
        <motion.span
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          className="absolute -top-2.5 left-12 max-w-[70%] truncate rounded-full bg-dusk px-2 py-0.5 font-mono text-[10px] text-white"
        >
          Heard: “{heard}”
        </motion.span>
      )}
      <button
        type="button"
        aria-label={`Read option ${letter} aloud`}
        onClick={(e) => {
          e.stopPropagation();
          onSpeak();
        }}
        onKeyDown={(e) => e.stopPropagation()}
        className={cn(
          'grid h-9 w-9 shrink-0 place-items-center rounded-xl transition',
          speaking ? 'bg-tomato/15 text-tomato' : 'text-muted hover:bg-tomato/10 hover:text-tomato',
        )}
      >
        {speaking ? <WaveBars /> : <Volume2 size={17} />}
      </button>
    </motion.div>
  );
}

function FeedbackDrawer({
  result,
  option,
  correctPhrase,
  weakTopic,
  isLast,
  loading,
  onContinue,
  onExplainNow,
}: {
  result: AnswerCheckResult;
  option: string;
  correctPhrase: string;
  weakTopic: string | null;
  isLast: boolean;
  loading: boolean;
  onContinue: () => void;
  onExplainNow: (topic: string) => void;
}) {
  const ok = result.is_correct;
  const title = ok ? correctPhrase : result.selected_option === null ? 'Skipped' : 'Not quite';
  return (
    <motion.div
      initial={{ y: 40, opacity: 0, scale: 0.98 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      exit={{ y: 40, opacity: 0, scale: 0.98 }}
      transition={{ type: 'spring', stiffness: 340, damping: 30 }}
      ref={(el) => el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })}
      role="status"
      aria-live="polite"
    >
      <div
        className={cn(
          'overflow-hidden rounded-3xl border bg-panel shadow-[0_18px_50px_-18px_rgba(35,49,64,0.45)]',
          ok ? 'border-dusk/30' : 'border-rose/30',
        )}
      >
        {/* colour strip on the left edge carries the verdict; the body stays on the theme surface */}
        <div className="flex">
          <div className={cn('w-1.5 shrink-0', ok ? 'bg-dusk' : 'bg-rose')} aria-hidden />
          <div className={cn('flex flex-1 flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between md:p-5', ok ? 'bg-dusk/[0.06]' : 'bg-rose/[0.06]')}>
            <div className="flex min-w-0 flex-1 items-start gap-3.5">
              <motion.span
                initial={{ scale: 0.6, rotate: -12 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: 'spring', stiffness: 500, damping: 18 }}
                className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-white shadow-sm', ok ? 'bg-dusk' : 'bg-rose')}
              >
                {ok ? <Check size={22} strokeWidth={2.6} /> : <X size={22} strokeWidth={2.6} />}
              </motion.span>
              <div className="min-w-0 pt-0.5">
                <p className={cn('font-serif text-[22px] leading-tight', ok ? 'text-dusk-600 dark:text-dusk-300' : 'text-rose')}>{title}</p>
                {ok ? (
                  <p className="mt-1 text-[13px] leading-snug text-muted">{result.explanation_simple}</p>
                ) : (
                  <>
                    <p className="mt-1 text-[13.5px]">
                      Correct answer{' '}
                      <span className="mx-0.5 inline-grid h-5 w-5 place-items-center rounded-md bg-dusk font-mono text-[11px] font-semibold text-white">
                        {optionLetter(result.correct_option)}
                      </span>{' '}
                      <RichMathText text={option} />
                    </p>
                    <p className="mt-1 text-[13px] leading-snug text-muted">{result.explanation_simple}</p>
                    {result.detected_misconception && (
                      <p className="mt-1.5 font-mono text-[11px] text-rose">Misconception noted: {result.detected_misconception}</p>
                    )}
                  </>
                )}
                {weakTopic && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onExplainNow(weakTopic)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-tomato px-3 py-1 text-[12px] font-medium text-white shadow-glow transition hover:bg-tomato-600"
                    >
                      <Sparkles size={12} /> Weak topic spotted — Explain {weakTopic} simply with Voice Tutor
                    </button>
                    <span className="text-[11px] text-muted">or keep going: it is on the results screen too</span>
                  </div>
                )}
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-stretch gap-1 sm:items-end">
              <button
                type="button"
                disabled={loading}
                onClick={onContinue}
                className={cn(
                  'inline-flex items-center justify-center gap-2 rounded-2xl border-b-4 px-7 py-3 text-[14.5px] font-semibold text-white transition active:translate-y-[2px] active:border-b-2 disabled:opacity-60',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-panel',
                  ok ? 'border-dusk-600 bg-dusk hover:bg-dusk-600 focus-visible:ring-dusk' : 'border-[#b0265a] bg-rose hover:brightness-95 focus-visible:ring-rose',
                )}
              >
                {isLast ? 'See results' : 'Continue'} <ArrowRight size={16} />
              </button>
              <span className="text-center font-mono text-[10.5px] text-muted sm:text-right">Enter · or say “Next”</span>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function SimulateRow({ onSimulate }: { onSimulate: (d: VoiceQuizSimulateDetail) => void }) {
  return (
    <div className="mt-1 flex flex-wrap justify-center gap-1.5">
      <span className="self-center font-mono text-[10px] uppercase tracking-[0.12em] text-muted">No mic? Simulate:</span>
      {VOICE_SIM_ACTIONS.map((a) => (
        <button
          key={a.label}
          type="button"
          onClick={() => onSimulate(a.detail)}
          className="inline-flex items-center gap-1 rounded-full border bg-panel px-2.5 py-1 text-[11.5px] transition hover:border-dusk/45"
        >
          <SkipForward size={11} className="text-dusk" /> {a.label}
        </button>
      ))}
    </div>
  );
}

/** Shared with the Demo Simulator bar. */
export const VOICE_SIM_ACTIONS: Array<{ label: string; detail: VoiceQuizSimulateDetail }> = [
  { label: 'Simulate Voice: “Option B”', detail: { text: 'Option B' } },
  { label: 'Simulate Voice: “Dheere bolo” (Slow Replay)', detail: { text: 'dheere bolo' } },
  { label: 'Simulate Voice: Wrong Answer + Weak Trigger', detail: { kind: 'wrong' } },
];
