import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Mic,
  RotateCcw,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Minus,
  Brain,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { cn } from '../../lib/cn';
import { useNaturalVoice } from '../../hooks/useNaturalVoice';
import { LEARNING_UI, type LearningLanguage } from '../../lib/learningI18n';
import { translateMisconception, translateStatus, translateSubject, translateTopic } from '../../data/learningTranslations';
import { LearningLanguagePicker, SpeakButton } from '../common/LearningLanguagePicker';
import { STRATEGY_LABELS, type FeedbackLoopEvent, type StudentProfileResponse, type TopicTrend } from '../../types/learning';

interface Props {
  profile: StudentProfileResponse;
  backendMode: 'sqlite' | 'local';
  onExplainWeakTopic: (topic: string) => void;
  onStartRetest: (topic?: string | null) => void;
  onStartDiagnostic: () => void;
  /** 2-question topic_practice on an untested prerequisite. */
  onCheckFoundation?: (topic: string) => void;
  onResetDemo?: () => void;
  language?: LearningLanguage;
  onLanguageChange?: (lang: LearningLanguage) => void;
}

const TREND_ICON: Record<TopicTrend, { icon: typeof TrendingUp; tone: string; label: string }> = {
  improving: { icon: TrendingUp, tone: 'text-dusk', label: 'improving' },
  declining: { icon: TrendingDown, tone: 'text-rose', label: 'declining' },
  stable: { icon: Minus, tone: 'text-muted', label: 'stable' },
};

const STATUS_BADGE = {
  WEAK: 'border-rose/35 bg-rose/10 text-rose',
  DEVELOPING: 'border-tomato/35 bg-tomato/10 text-tomato-600 dark:text-tomato-400',
  MASTERED: 'border-dusk/35 bg-dusk/10 text-dusk-600 dark:text-dusk-300',
} as const;

const BAR_FILL = {
  WEAK: 'bg-rose',
  DEVELOPING: 'bg-tomato',
  MASTERED: 'bg-dusk',
} as const;

const EVENT_LABEL: Record<FeedbackLoopEvent['event_type'], string> = {
  test_evaluated: 'Test Evaluated',
  weak_topic_flagged: 'Weak Topic Flagged',
  voice_remediation_started: 'Simplified Voice Remediation',
  voice_remediation_completed: 'Remediation Completed',
  retest_improved: 'Retest Improved!',
  retest_no_gain: 'Retest: No Gain Yet',
  prereq_check_recommended: 'Foundation Check Suggested',
};

function formatDueDate(iso: string | null): string {
  if (!iso) return 'Not scheduled';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Soon';
  const diffHrs = Math.round((d.getTime() - Date.now()) / 3600_000);
  if (diffHrs <= 1) return 'Due now';
  if (diffHrs < 24) return `In ${diffHrs}h`;
  return `In ${Math.round(diffHrs / 24)}d`;
}

export function MasteryDashboard({
  profile,
  backendMode,
  onExplainWeakTopic,
  onStartRetest,
  onStartDiagnostic,
  onCheckFoundation,
  onResetDemo,
  language = 'en-IN',
  onLanguageChange,
}: Props) {
  const ui = LEARNING_UI[language];
  const voice = useNaturalVoice();
  const { stats, topic_mastery, weak_topics, feedback_events } = profile;
  const weakest = weak_topics[0] ?? topic_mastery[0] ?? null;
  // Remediate the root cause when the weak topic's prerequisite is itself weak.
  const focusTopic = weakest?.root_topic || weakest?.topic || null;
  const strategy = profile.strategy_stats;

  // Build chronological trend series from feedback events that carry mastery_after.
  const trendData = [...feedback_events]
    .reverse()
    .filter((ev) => ev.mastery_after !== null)
    .map((ev, i) => ({
      step: `#${i + 1}`,
      topic: ev.topic,
      mastery: Math.round(ev.mastery_after ?? 0),
      label: EVENT_LABEL[ev.event_type] || ev.event_type,
    }));

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-6 overflow-y-auto px-2 pb-10 pt-3 no-scrollbar">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="indic font-mono text-[11px] uppercase tracking-[0.18em] text-tomato">{ui.masteryEyebrow}</p>
          <h1 className="indic mt-1 font-serif text-3xl tracking-tight md:text-4xl">
            {ui.masteryTitle}
          </h1>
          <p className="indic mt-1 text-[14px] text-muted">
            {ui.masterySub}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onLanguageChange && <LearningLanguagePicker language={language} onChange={onLanguageChange} />}
          <span className="inline-flex items-center gap-2 rounded-full border bg-panel px-3 py-1.5 font-mono text-[11px] text-muted">
            <span className={cn('h-2 w-2 rounded-full', backendMode === 'sqlite' ? 'bg-dusk' : 'bg-tomato')} />
            {backendMode === 'sqlite' ? ui.sqliteLive : ui.offlineStore}
          </span>
          {backendMode === 'local' && onResetDemo && (
            <button
              type="button"
              onClick={onResetDemo}
              className="indic rounded-full border px-3 py-1.5 text-[12px] text-muted transition hover:text-ink"
            >
              {ui.resetDemo}
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: ui.kpiOverall, value: `${stats.overall_mastery.toFixed(0)}%`, icon: TrendingUp, tone: 'text-dusk' },
          { label: ui.kpiWeak, value: `${stats.weak_count}`, icon: AlertTriangle, tone: stats.weak_count ? 'text-rose' : 'text-dusk' },
          { label: ui.kpiMastered, value: `${stats.mastered_count}`, icon: CheckCircle2, tone: 'text-dusk' },
          { label: ui.kpiTests, value: `${stats.tests_completed}`, icon: Activity, tone: 'text-tomato' },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-2xl border bg-panel p-4 shadow-card">
            <div className="flex items-center justify-between text-muted">
              <span className="indic font-mono text-[10.5px] uppercase tracking-[0.12em]">{kpi.label}</span>
              <kpi.icon size={15} className={kpi.tone} />
            </div>
            <p className="mt-2 font-serif text-3xl">{kpi.value}</p>
          </div>
        ))}
      </div>

      {/* Personalized Next Action Card */}
      <div className="rounded-2xl border border-tomato/30 bg-gradient-to-br from-tomato/10 via-panel to-panel p-5 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-tomato text-white">
              <Sparkles size={18} />
            </span>
            <div>
              <p className="indic font-mono text-[11px] uppercase tracking-[0.14em] text-tomato">{ui.nextStep}</p>
              {weakest && weakest.status !== 'MASTERED' ? (
                <>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2">
                    <h2 className="indic text-[16px] font-medium">
                      <span className="text-tomato">{translateTopic(focusTopic || '', language)}</span>
                      {focusTopic === weakest.topic ? ` (${weakest.mastery_score.toFixed(0)}%)` : ''}
                    </h2>
                    <SpeakButton
                      id={`mastery-next-step-${language}`}
                      segments={[
                        { text: `${ui.nextStep}: ${translateTopic(focusTopic || '', language)}`, pauseAfterMs: 400 },
                        {
                          text:
                            translateMisconception(weakest.topic, weakest.last_misconception, language) ||
                            ui.retestSummaryWeak(translateTopic(focusTopic || '', language)),
                        },
                      ]}
                      language={language}
                      speakingId={voice.speakingId}
                      loadingId={voice.loadingId}
                      onSpeak={(id, text, lang) => void voice.speak(id, text, lang)}
                      onSpeakSequence={(id, segs, lang) => void voice.speakSequence(id, segs, lang)}
                    />
                  </div>
                  <p className="indic mt-0.5 text-[13px] text-muted">
                    {focusTopic !== weakest.topic
                      ? `${translateTopic(weakest.topic, language)} → ${translateTopic(focusTopic || '', language)}`
                      : translateMisconception(weakest.topic, weakest.last_misconception, language) || ui.retestSummaryWeak(translateTopic(weakest.topic, language))}
                  </p>
                </>
              ) : (
                <>
                  <h2 className="indic mt-0.5 text-[16px] font-medium">
                    {topic_mastery.length === 0 ? ui.launchDiagBtn : ui.retestSummaryStrong}
                  </h2>
                  <p className="indic mt-0.5 text-[13px] text-muted">{ui.quickDiagDesc}</p>
                </>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {weakest && weakest.status !== 'MASTERED' ? (
              <>
                <button
                  type="button"
                  onClick={() => onExplainWeakTopic(focusTopic || weakest.topic)}
                  className="indic inline-flex items-center gap-2 rounded-full bg-tomato px-4 py-2 text-[13px] font-medium text-white shadow-glow transition hover:bg-tomato-600"
                >
                  <Mic size={14} /> {ui.startRemediation}
                </button>
                {weakest.prereq_check && onCheckFoundation && (
                  <button
                    type="button"
                    onClick={() => onCheckFoundation(weakest.prereq_check as string)}
                    className="indic inline-flex items-center gap-2 rounded-full border bg-panel px-4 py-2 text-[13px] font-medium transition hover:border-dusk/50"
                  >
                    {translateTopic(weakest.prereq_check, language)}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onStartRetest(focusTopic || weakest.topic)}
                  className="indic inline-flex items-center gap-2 rounded-full border bg-panel px-4 py-2 text-[13px] font-medium transition hover:border-dusk/50"
                >
                  <RotateCcw size={14} /> {ui.retest3Q}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onStartDiagnostic}
                className="indic inline-flex items-center gap-2 rounded-full bg-tomato px-4 py-2 text-[13px] font-medium text-white shadow-glow transition hover:bg-tomato-600"
              >
                {ui.takeDiagnostic} <ArrowUpRight size={14} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Topic Mastery Grid */}
      <div>
        <h3 className="indic font-serif text-xl">{ui.topicGridTitle}</h3>
        {topic_mastery.length === 0 ? (
          <div className="mt-3 rounded-2xl border border-dashed bg-panel/60 p-8 text-center">
            <p className="indic text-[14px] text-muted">{ui.noMasteryYet}</p>
            <button
              type="button"
              onClick={onStartDiagnostic}
              className="indic mt-4 inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-canvas"
            >
              {ui.launchDiagBtn}
            </button>
          </div>
        ) : (
          <div className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {topic_mastery.map((m) => (
              <motion.div
                key={m.id}
                layout
                className="flex flex-col rounded-2xl border bg-panel p-4 shadow-card"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="indic font-medium leading-snug">{translateTopic(m.topic, language)}</p>
                    <p className="indic mt-0.5 font-mono text-[10.5px] uppercase text-muted">{translateSubject(m.subject, language)}</p>
                  </div>
                  <span className={cn('indic rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium', STATUS_BADGE[m.status])}>
                    {translateStatus(m.status, language)}
                  </span>
                </div>

                <div className="mt-3">
                  <div className="flex justify-between font-mono text-[11px] text-muted">
                    <span>{m.mastery_score.toFixed(0)}%</span>
                    <span>
                      {m.wrong_streak > 0 ? `${m.wrong_streak} miss streak` : `${m.correct_count}/${m.attempts_count} ok`}
                    </span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-sunken">
                    <div className={cn('h-full rounded-full transition-all', BAR_FILL[m.status])} style={{ width: `${Math.min(100, Math.max(4, m.mastery_score))}%` }} />
                  </div>
                </div>

                {m.root_topic && m.root_topic !== m.topic && (
                  <p className="mt-2 font-mono text-[10.5px] text-tomato">Root cause: {m.root_topic}</p>
                )}

                <div className="mt-3 flex items-center justify-between text-[11.5px] text-muted">
                  <span className="inline-flex items-center gap-3 font-mono">
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock size={12} /> {formatDueDate(m.next_review_at)}
                    </span>
                    {m.trend && (() => {
                      const t = TREND_ICON[m.trend];
                      return (
                        <span className={cn('inline-flex items-center gap-1', t.tone)} title={`Trend: ${t.label}`}>
                          <t.icon size={12} /> {t.label}
                        </span>
                      );
                    })()}
                  </span>
                  {m.status !== 'MASTERED' ? (
                    <button
                      type="button"
                      onClick={() => onExplainWeakTopic(m.topic)}
                      className="indic font-medium text-tomato hover:underline"
                    >
                      {ui.simplifyAction}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onStartRetest(m.topic)}
                      className="indic font-medium text-dusk hover:underline"
                    >
                      {ui.reviewAction}
                    </button>
                  )}
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>

      {/* What works for you: the self-learning teaching-strategy bandit */}
      <div className="rounded-2xl border bg-panel p-5 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Brain size={16} className="text-dusk" />
            <h3 className="font-serif text-lg">What explanation style works for you</h3>
          </div>
          {strategy?.best_overall && (
            <span className="rounded-full border border-dusk/35 bg-dusk/10 px-3 py-1 font-mono text-[11px] text-dusk-600 dark:text-dusk-300">
              Best so far: {STRATEGY_LABELS[strategy.best_overall.strategy]}
            </span>
          )}
        </div>
        <p className="mt-1 text-[12.5px] text-muted">
          Each simplified voice session uses one style. The 3-question retest after it scores that style, and the tutor
          picks the best-scoring style more often (it still tries others 20% of the time).
        </p>
        {strategy && strategy.overall.length > 0 ? (
          <div className="mt-4 grid gap-2.5 md:grid-cols-2">
            {strategy.overall.map((s) => (
              <div key={s.strategy} className="rounded-xl border bg-canvas/40 px-3 py-2.5">
                <div className="flex justify-between text-[12.5px]">
                  <span className="font-medium">{STRATEGY_LABELS[s.strategy]}</span>
                  <span className="font-mono text-[11px] text-muted">
                    score {s.q_value >= 0 ? '+' : ''}
                    {s.q_value.toFixed(2)} · {s.pulls} retest{s.pulls === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-sunken">
                  <div
                    className={cn('h-full rounded-full', s.q_value >= 0 ? 'bg-dusk' : 'bg-rose')}
                    style={{ width: `${Math.max(4, Math.min(100, Math.abs(s.q_value) * 100))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-4 rounded-xl border border-dashed px-3 py-4 text-center text-[13px] text-muted">
            No data yet: finish a simplified voice session and its 3-question retest to score the first style.
          </p>
        )}
      </div>

      {/* Feedback Loop Chart + Timeline */}
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="rounded-2xl border bg-panel p-5 shadow-card lg:col-span-3">
          <h3 className="indic font-serif text-lg">{ui.trajectoryTitle}</h3>
          <p className="indic text-[12.5px] text-muted">{ui.trajectorySub}</p>
          <div className="mt-4 h-56 w-full">
            {trendData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData}>
                  <defs>
                    <linearGradient id="masteryGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#E04028" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#E04028" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="step" />
                  <YAxis domain={[0, 100]} unit="%" />
                  <Tooltip
                    contentStyle={{
                      background: 'rgb(var(--panel))',
                      border: '1px solid var(--line)',
                      borderRadius: 12,
                      fontSize: 12,
                    }}
                  />
                  <Area type="monotone" dataKey="mastery" stroke="#E04028" strokeWidth={2.2} fill="url(#masteryGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="indic grid h-full place-items-center rounded-xl border border-dashed text-[13px] text-muted">
                {ui.trajectoryEmpty}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border bg-panel p-5 shadow-card lg:col-span-2">
          <h3 className="indic font-serif text-lg">{ui.eventLogTitle}</h3>
          <div className="mt-3 max-h-56 space-y-2.5 overflow-y-auto pr-1 no-scrollbar">
            {feedback_events.length === 0 ? (
              <p className="indic text-[13px] text-muted">{ui.eventLogEmpty}</p>
            ) : (
              feedback_events.slice(0, 12).map((ev) => (
                <div key={ev.id} className="rounded-xl border bg-canvas/40 px-3 py-2.5 text-[12.5px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{EVENT_LABEL[ev.event_type] || ev.event_type}</span>
                    {ev.mastery_before !== null && ev.mastery_after !== null && ev.mastery_before !== ev.mastery_after && (
                      <span className={cn('font-mono text-[11px]', ev.mastery_after >= ev.mastery_before ? 'text-dusk' : 'text-rose')}>
                        {Math.round(ev.mastery_before)}% → {Math.round(ev.mastery_after)}%
                      </span>
                    )}
                  </div>
                  <p className="indic mt-0.5 text-[11.5px] text-muted">{translateTopic(ev.topic, language)}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
