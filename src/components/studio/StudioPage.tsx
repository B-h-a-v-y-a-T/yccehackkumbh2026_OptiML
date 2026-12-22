import { AnimatePresence, motion } from 'framer-motion';
import { Activity, CheckCircle2, ClipboardCheck, Info, Mic, NotebookText, PhoneOff, RotateCcw, Sparkles, TrendingUp, TriangleAlert, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useMockVoiceSession } from '../../hooks/useMockVoiceSession';
import type { VoiceSession } from '../../hooks/useMockVoiceSession';
import { useVoiceSession } from '../../hooks/useVoiceSession';
import { useLearningEngine } from '../../hooks/useLearningEngine';
import type { LearningLanguage } from '../../lib/learningI18n';
import { TestModeView } from '../test/TestModeView';
import { MasteryDashboard } from '../mastery/MasteryDashboard';
import type { RemediationPayload, TestModeKind } from '../../types/learning';
import { LiveStatusPill, VoiceModeSwitch } from './LiveStatusPill';
import type { VoiceMode } from './LiveStatusPill';
import { VaniVoiceOrb } from '../voice/VaniVoiceOrb';
import type { VaniOrbState } from '../voice/VaniVoiceOrb';
import { ThemeToggle } from '../common/ThemeToggle';
import { BrandMark } from '../common/BrandMark';
import { CompanionCanvas } from './CompanionCanvas';
import { TelemetryHUD } from './TelemetryHUD';
import { SimulatorBar } from './SimulatorBar';
import { KeytermRibbon } from './KeytermRibbon';
import { LectureNotesDrawer } from './LectureNotesDrawer';
import { VoiceLockPill } from './VoiceLockPill';
import { VoiceLockSetup } from './VoiceLockSetup';
import { CalmModeToggle } from './CalmModeToggle';
import { SettingsButton, SettingsDrawer } from './SettingsDrawer';
import { useCalmMode } from '../../lib/calmMode';
import { BreakOverlay } from './BreakOverlay';
import { StepCaptionStrip } from './StepCaptionStrip';
import { LessonRoadmapStrip } from './LessonRoadmapStrip';
import { ROADMAP_STEPS } from '../../config/calmModeConfig';
import { TerminatorModeBanner } from './TerminatorModeBanner';
import type { StemNotice } from '../../hooks/useStemBrainEvents';
import { cn } from '../../lib/cn';

interface Props {
  onBack: () => void;
  autoplayDemo?: boolean;
}

/** Orb canvas needs a pixel size: fit it into the strip under the board (≈ ¼ of the screen). */
function useOrbSize() {
  // Compact band under the whiteboard: the board takes all remaining height.
  const pick = () => Math.round(Math.max(64, Math.min(120, window.innerHeight * 0.11)));
  const [size, setSize] = useState(pick);
  useEffect(() => {
    const on = () => setSize(pick());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return size;
}

const NOTICE_ICON = { info: Info, ok: CheckCircle2, warn: TriangleAlert } as const;

/** Short-lived status line (follow-up chosen, stale card ignored, …). */
function NoticeToast({
  notice,
  onDone,
  bottomOffsetPx,
  avoidCenterOrb,
}: {
  notice: StemNotice | null;
  onDone: () => void;
  bottomOffsetPx?: number;
  avoidCenterOrb?: boolean;
}) {
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(onDone, notice.tone === 'warn' ? 4200 : 3200);
    return () => window.clearTimeout(id);
  }, [notice, onDone]);
  const Icon = notice ? NOTICE_ICON[notice.tone] : Info;
  return (
    <div
      style={bottomOffsetPx ? { bottom: `${bottomOffsetPx}px` } : undefined}
      className={cn(
        'pointer-events-none absolute right-4 z-40 flex justify-center sm:left-auto sm:justify-end',
        bottomOffsetPx ? 'left-4' : avoidCenterOrb ? 'bottom-28 left-4 sm:bottom-4' : 'bottom-4 left-4',
      )}
    >
      <AnimatePresence mode="wait">
        {notice && (
          <motion.div
            key={notice.id}
            role="status"
            initial={{ opacity: 0, y: 8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.22 }}
            className={cn(
              'indic inline-flex items-center gap-2 rounded-full border bg-panel/95 px-4 py-2 text-[13px] shadow-xl backdrop-blur',
              avoidCenterOrb
                ? 'max-w-[min(520px,calc(100vw-2rem))] sm:max-w-[min(520px,calc(50vw-72px))]'
                : 'max-w-[min(560px,calc(100vw-2rem))]',
              notice.tone === 'warn' && 'border-rose/40',
              notice.tone === 'ok' && 'border-emerald-500/40',
            )}
          >
            <Icon size={14} className={cn('shrink-0', notice.tone === 'warn' ? 'text-rose' : notice.tone === 'ok' ? 'text-emerald-500' : 'text-dusk')} />
            <span className="truncate">{notice.text}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const MODE_KEY = 'stemina.voiceMode';

function initialMode(autoplayDemo?: boolean): VoiceMode {
  if (autoplayDemo) return 'demo';
  try {
    const saved = window.localStorage.getItem(MODE_KEY);
    if (saved === 'live' || saved === 'demo') return saved;
  } catch {
    /* storage disabled */
  }
  return import.meta.env.VITE_VOICE_MODE === 'demo' ? 'demo' : 'live';
}

/**
 * Studio entry: picks the transport. Live = `voice_full` backend over WebRTC
 * (`useVoiceSession`), Demo = scripted `useMockVoiceSession`. Both return the
 * same `VoiceSession`, so the UI below is identical. Switching remounts the
 * session so only one transport is ever active.
 */
export function StudioPage({ onBack, autoplayDemo }: Props) {
  const [mode, setMode] = useState<VoiceMode>(() => initialMode(autoplayDemo));
  /** Set when Live could not reach a voice backend and we dropped to Demo on our own. */
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  /** The user clicked Live in this visit: then show the connection error instead of auto-falling back. */
  const userPickedLive = useRef(false);
  const onModeChange = (m: VoiceMode) => {
    try {
      window.localStorage.setItem(MODE_KEY, m);
    } catch {
      /* storage disabled */
    }
    if (m === 'live') userPickedLive.current = true;
    setFallbackNotice(null);
    setMode(m);
  };
  const onBackendMissing = useCallback((reason: string) => {
    if (userPickedLive.current) return;
    // Not persisted: once `python bot.py -t webrtc` runs, the next visit connects live again.
    setFallbackNotice(`No voice backend reachable (${reason}), so Demo mode is on. Start voice_full/bot.py and pick “live” to talk to the real tutor.`);
    setMode('demo');
  }, []);
  return mode === 'live' ? (
    <LiveStudio key="live" onBack={onBack} mode={mode} onModeChange={onModeChange} onBackendMissing={onBackendMissing} />
  ) : (
    <DemoStudio
      key="demo"
      onBack={onBack}
      autoplayDemo={autoplayDemo}
      mode={mode}
      onModeChange={onModeChange}
      fallbackNotice={fallbackNotice}
    />
  );
}

interface ViewProps extends Props {
  mode: VoiceMode;
  onModeChange: (m: VoiceMode) => void;
  fallbackNotice?: string | null;
}

/** Errors that mean "nothing that speaks /api/offer is there" (not mic or WebRTC problems). */
const BACKEND_MISSING = /Failed to fetch|NetworkError|HTTP 404|HTTP 50[0-4]/i;

function LiveStudio({ onBackendMissing, ...p }: ViewProps & { onBackendMissing: (reason: string) => void }) {
  const session = useVoiceSession();
  const error = session.live?.error ?? null;
  useEffect(() => {
    if (error && BACKEND_MISSING.test(error)) onBackendMissing(error.replace(/ — .*$/, ''));
  }, [error, onBackendMissing]);
  return <StudioView {...p} session={session} />;
}

function DemoStudio(p: ViewProps) {
  const session = useMockVoiceSession();
  return <StudioView {...p} session={session} />;
}

/**
 * Focused Live Studio: the whiteboard takes ~¾ of the screen, the voice orb sits centred below it.
 * Telemetry opens from the header; the demo simulator stays hidden behind Ctrl+Shift+D.
 */
function StudioView({ onBack, autoplayDemo, mode, onModeChange, fallbackNotice, session }: ViewProps & { session: VoiceSession }) {
  const { state, controls, simulator, stem } = session;
  const { notify } = stem;
  useEffect(() => {
    if (fallbackNotice) notify(fallbackNotice, 'warn');
  }, [fallbackNotice, notify]);
  const live = session.live;

  // Voice Quiz isolation: while it speaks and listens, mute the live tutor's mic so quiz audio
  // never reaches the Pipecat session; restore it afterwards (only if we were the ones to mute).
  const mutedRef = useRef(session.muted);
  mutedRef.current = session.muted;
  const toggleMuteRef = useRef(controls.toggleMute);
  toggleMuteRef.current = controls.toggleMute;
  const quizMutedLive = useRef(false);
  const onVoiceQuizActive = useCallback(
    (active: boolean) => {
      if (!live) return;
      if (active && !mutedRef.current) {
        quizMutedLive.current = true;
        toggleMuteRef.current();
      } else if (!active && quizMutedLive.current) {
        quizMutedLive.current = false;
        if (mutedRef.current) toggleMuteRef.current();
      }
    },
    [live],
  );
  const orbSize = useOrbSize();

  const [hudOpen, setHudOpen] = useState(false);
  const [simOpen, setSimOpen] = useState(false);
  const [simHeight, setSimHeight] = useState(0);
  const [notesOpen, setNotesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const calmFlags = useCalmMode().effective;
  const sensoryCalm = calmFlags.sensory_calm_mode;
  const [activeTab, setActiveTab] = useState<'studio' | 'test' | 'mastery'>('studio');
  // Switching away from the Studio tab auto-stops the voice tutor (it waits for "Edi" on return).
  const setLiveSuspended = live?.setSuspended;
  useEffect(() => {
    setLiveSuspended?.('app_tab', activeTab !== 'studio');
  }, [activeTab, setLiveSuspended]);
  useEffect(() => () => setLiveSuspended?.('app_tab', false), [setLiveSuspended]);
  const [activeRemediation, setActiveRemediation] = useState<RemediationPayload | null>(null);
  const [pendingLaunch, setPendingLaunch] = useState<{ mode: TestModeKind; topic: string | null; count?: number } | null>(null);
  /** Whether the live voice tutor has received the current remediation payload. */
  const [remediationSent, setRemediationSent] = useState(false);
  const pendingVoiceRemediation = useRef<RemediationPayload | null>(null);
  /** Teaching mode before remediation, restored afterwards (mirrors StemBrainBridge.clear_remediation_context). */
  const preRemediationMode = useRef<{ personality: typeof stem.state.personality; socratic: boolean } | null>(null);
  const learning = useLearningEngine();
  const preferredLang = (['en-IN', 'hi-IN', 'mr-IN', 'ta-IN'].includes(learning.profile.student.preferred_language)
    ? learning.profile.student.preferred_language
    : 'hi-IN') as LearningLanguage;

  // Hand the remediation to the live voice tutor; if the data channel is not open yet,
  // keep it queued and retry whenever the live connection state changes.
  const liveSessionState = live?.sessionState;
  useEffect(() => {
    const payload = pendingVoiceRemediation.current;
    if (!payload || !live) return;
    if (live.applyRemediation(payload, true)) {
      pendingVoiceRemediation.current = null;
      setRemediationSent(true);
    }
  }, [live, liveSessionState, activeRemediation]);

  const clearVoiceRemediation = useCallback(() => {
    pendingVoiceRemediation.current = null;
    setRemediationSent(false);
    live?.clearRemediation();
    const prev = preRemediationMode.current;
    preRemediationMode.current = null;
    if (prev) {
      stem.handleStemBrainMessage({
        type: 'mode_update',
        turn_id: Math.max(1, stem.latestTurnIdRef.current),
        personality: prev.personality,
        socratic: prev.socratic,
      });
    }
  }, [live, stem]);

  const handleExplainWeakTopic = useCallback(
    async (topic: string) => {
      const payload = await learning.getRemediationContext(topic);
      if (!preRemediationMode.current) {
        preRemediationMode.current = { personality: stem.state.personality, socratic: stem.state.socratic };
      }
      pendingVoiceRemediation.current = payload;
      setRemediationSent(false);
      setActiveRemediation(payload);
      setActiveTab('studio');
      const turnId = Math.max(1, stem.latestTurnIdRef.current);
      // Seed the live/mock stem_brain whiteboard immediately without breaking turn_id rules.
      stem.handleStemBrainMessage({
        type: 'mode_update',
        turn_id: turnId,
        personality: payload.mode_update.personality,
        socratic: payload.mode_update.socratic,
      });
      stem.handleStemBrainMessage({
        type: 'keyterms_update',
        turn_id: turnId,
        topic: payload.keyterms_update.topic,
        keyterms: payload.keyterms_update.keyterms,
      });
      stem.handleStemBrainMessage({
        type: 'ui_morph',
        turn_id: turnId,
        card: payload.ui_morph.card,
      });
      stem.notify(`Simplified Mode active for ${topic}`, 'ok');
    },
    [learning, stem],
  );

  const handleLaunchRetest = useCallback(
    async (topic?: string | null) => {
      if (topic && activeRemediation?.topic === topic) {
        await learning.completeRemediation(topic);
        setActiveRemediation(null);
        clearVoiceRemediation();
      }
      setPendingLaunch({ mode: 'weak_retest', topic: topic || learning.profile.weak_topics[0]?.topic || null, count: 3 });
      setActiveTab('test');
    },
    [activeRemediation, clearVoiceRemediation, learning],
  );

  const handleCheckFoundation = useCallback((topic: string) => {
    setPendingLaunch({ mode: 'topic_practice', topic, count: 2 });
    setActiveTab('test');
  }, []);

  // Voice Lock setup opens on entering the live Studio (skippable).
  const [voiceSetupOpen, setVoiceSetupOpen] = useState(() => !!session.live);

  // Every new lecture_notes payload opens the drawer.
  useEffect(() => {
    if (stem.state.notesVersion > 0) setNotesOpen(true);
  }, [stem.state.notesVersion]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        setSimOpen((o) => !o);
      } else if (e.key === 'Escape') {
        setHudOpen(false);
        setNotesOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (autoplayDemo) simulator.playDemo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoplayDemo]);

  const ended = state.connection === 'ended';
  const displayOrb: VaniOrbState =
    ended || state.connection === 'connecting' || (live && live.sessionState !== 'ACTIVE_SESSION')
      ? 'IDLE'
      : session.muted && state.orb === 'LISTENING'
        ? 'IDLE'
        : state.orb === 'LISTENING' && state.vad === 'SILENT'
          ? 'PROCESSING' // end-of-speech → waiting for first tutor audio (TTFA window)
          : state.orb;

  return (
    <div className="relative flex h-screen flex-col overflow-hidden bg-canvas px-4">
      {/* ── Header ── */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 sm:gap-3">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <button onClick={onBack} aria-label="Back to home" className="shrink-0 rounded-md px-1 py-1 transition hover:opacity-80">
            <BrandMark compact className="sm:hidden" />
            <BrandMark className="hidden sm:inline-flex" />
          </button>
          {/* Segmented View Switcher: Live Studio | Test Mode | Mastery */}
          <nav
            aria-label="Workspace view"
            className="flex shrink-0 items-center rounded-full border bg-panel/90 p-0.5 shadow-card"
          >
            {(
              [
                { id: 'studio', label: 'Live Studio', icon: Mic },
                { id: 'test', label: 'Test Mode', icon: ClipboardCheck, dot: learning.profile.weak_topics.length > 0 },
                { id: 'mastery', label: 'Mastery', icon: TrendingUp },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'relative inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[12px] font-medium transition',
                    active ? 'bg-ink text-canvas shadow-sm' : 'text-muted hover:text-ink',
                  )}
                >
                  <Icon size={13} />
                  <span className={live ? 'hidden lg:inline' : 'hidden md:inline'}>{tab.label}</span>
                  {'dot' in tab && tab.dot && !active && (
                    <span className="h-1.5 w-1.5 rounded-full bg-rose" title="Weak topic flagged" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <VoiceModeSwitch mode={mode} onChange={onModeChange} />
          {live && <LiveStatusPill live={live} connection={state.connection} onEnd={controls.endCall} onReconnect={controls.reconnect} />}
          {live && <VoiceLockPill voiceLock={live.voiceLock} onSetup={() => setVoiceSetupOpen(true)} />}
          <CalmModeToggle />
          <AnimatePresence>
            {stem.state.notes && (
              <motion.button
                key="notes"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                onClick={() => setNotesOpen(true)}
                title="Session Notes Ready"
                className="relative inline-flex items-center gap-1.5 rounded-full border border-tomato/30 bg-tomato/10 px-3 py-2 text-[12px] font-medium text-tomato-700 transition hover:bg-tomato/15 dark:text-tomato-300"
              >
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inset-0 animate-ping rounded-full bg-tomato opacity-60" />
                  <span className="relative h-1.5 w-1.5 rounded-full bg-tomato" />
                </span>
                <NotebookText size={13} />
                <span className="hidden min-[1700px]:inline">Session Notes Ready</span>
                <span className="hidden xl:inline min-[1700px]:hidden">Notes</span>
              </motion.button>
            )}
          </AnimatePresence>
          <ThemeToggle />
          <SettingsButton open={settingsOpen} onClick={() => setSettingsOpen(true)} />
          <button
            onClick={() => setHudOpen((o) => !o)}
            aria-expanded={hudOpen}
            className="inline-flex items-center gap-1.5 rounded-full border bg-panel px-3 py-2 font-mono text-[11px] uppercase tracking-[0.14em] shadow-card transition hover:border-dusk/40"
          >
            <Activity size={13} className="text-dusk" /> <span className={live ? 'hidden 2xl:inline' : 'hidden md:inline'}>Telemetry</span>
          </button>
        </div>
      </header>

      {activeTab === 'studio' && (
        <KeytermRibbon
          topic={state.topic}
          keyterms={state.keyterms}
          enabled={session.keytermsEnabled}
          variant="inline"
          className="mb-1.5 h-8 shrink-0 px-1"
        />
      )}

      <AnimatePresence>
        {state.orb === 'BARGE_IN' && !sensoryCalm && (
          <motion.div
            key={`flash-${state.turnId}`}
            aria-hidden
            className="pointer-events-none absolute inset-0 z-20 ring-[6px] ring-inset ring-rose/70"
            initial={{ opacity: 1 }}
            animate={{ opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
          />
        )}
      </AnimatePresence>

      {activeTab === 'test' ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <TestModeView
            profile={learning.profile}
            backendMode={learning.backendMode}
            loading={learning.loading}
            initialLaunch={pendingLaunch}
            onConsumeLaunch={() => setPendingLaunch(null)}
            onStartTest={learning.startTest}
            onSubmitTest={learning.submitTest}
            onCheckAnswer={learning.checkAnswer}
            onVoiceQuizActive={onVoiceQuizActive}
            onExplainWeakTopic={(topic) => void handleExplainWeakTopic(topic)}
            onOpenMastery={() => setActiveTab('mastery')}
            language={preferredLang}
            onLanguageChange={(lang) => void learning.setPreferredLanguage(lang)}
          />
        </div>
      ) : activeTab === 'mastery' ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <MasteryDashboard
            profile={learning.profile}
            backendMode={learning.backendMode}
            onExplainWeakTopic={(topic) => void handleExplainWeakTopic(topic)}
            onStartRetest={(topic) => void handleLaunchRetest(topic)}
            onStartDiagnostic={() => setActiveTab('test')}
            onCheckFoundation={handleCheckFoundation}
            onResetDemo={learning.resetLocalDemoData}
            language={preferredLang}
            onLanguageChange={(lang) => void learning.setPreferredLanguage(lang)}
          />
        </div>
      ) : (
        <>
          {/* ── Slim Dismissible Remediation Banner (only when launched from a weak topic) ── */}
          <AnimatePresence>
            {activeRemediation && (
              <motion.div
                key="rem-banner"
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-tomato/35 bg-tomato/10 px-3.5 py-2 text-[12.5px]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Sparkles size={14} className="shrink-0 text-tomato" />
                  <span className="truncate font-medium">
                    Weak-Topic Focus: <span className="text-tomato">{activeRemediation.topic}</span>
                    <span className="mx-1.5 text-muted">•</span>
                    <span className="text-muted">Simplified Mode Active ({activeRemediation.mode_update.personality})</span>
                  </span>
                  {live && (
                    <span className="hidden shrink-0 font-mono text-[10.5px] text-muted sm:inline">
                      {remediationSent ? '· tutor briefed' : '· briefs tutor on connect'}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleLaunchRetest(activeRemediation.topic)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-dusk px-3 py-1 text-[11.5px] font-medium text-white transition hover:bg-dusk-600"
                  >
                    <RotateCcw size={12} /> Take 3-Q Mastery Check
                  </button>
                  <button
                    type="button"
                    aria-label="Dismiss remediation banner"
                    onClick={() => {
                      setActiveRemediation(null);
                      clearVoiceRemediation();
                    }}
                    className="grid h-6 w-6 place-items-center rounded-full text-muted transition hover:bg-ink/10 hover:text-ink"
                  >
                    <X size={13} />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── Predictable Lesson Roadmap (above the whiteboard card) ── */}
          {calmFlags.roadmap_enabled &&
            (() => {
              // Live: server roadmap_update. Demo (no backend): the topic's roadmap at its first step.
              const rm = live?.roadmap;
              if (live) {
                if (!rm || !rm.enabled || !rm.topic) return null;
                return <LessonRoadmapStrip topicLabel={rm.topicLabel} steps={rm.steps} currentIndex={rm.currentIndex} completed={rm.completed} />;
              }
              if (!state.topic) return null;
              return <LessonRoadmapStrip topicLabel={state.topic} steps={ROADMAP_STEPS} currentIndex={0} completed={false} />;
            })()}

          {/* ── Whiteboard (~¾ of the screen) ── */}
          <div className="min-h-0 flex-1">
            <CompanionCanvas
              card={state.card}
              cardVersion={state.cardVersion}
              lastUiMorph={stem.state.lastUiMorph}
              bargeInNonce={stem.state.bargeInNonce}
              boardCommand={session.boardCommand}
              onRecoveryChoose={controls.chooseRecoveryOption}
              onStarter={controls.runStarter}
              cardLoading={stem.state.cardLoading}
              onFollowUp={stem.chooseFollowUp}
              selectedFollowUp={stem.state.suggestedFollowUp}
              guardrail={stem.state.guardrail}
              onDismissGuardrail={stem.dismissGuardrail}
            />
          </div>

          {/* ── One Step at a Time: persistent live caption + Next Step ── */}
          {calmFlags.one_step_captions &&
            (() => {
              // Live: server tutor_caption (kept until the next turn). Demo: the mock's tutor caption.
              const cap = live ? live.stepCaptions.current : null;
              const text = live ? cap?.text ?? '' : state.caption.tutor?.text ?? '';
              const streaming = state.orb === 'SPEAKING' || (live ? !!cap && !cap.isFinal : !!state.caption.tutor?.streaming);
              if (!text && !streaming) return null;
              return (
                <StepCaptionStrip
                  text={text}
                  streaming={streaming}
                  interrupted={cap?.interrupted}
                  onNextStep={live?.stepCaptions.nextStep}
                  onNotConnected={() => notify('Not connected: say “next” to the tutor instead', 'warn')}
                />
              );
            })()}

          {/* ── Terminator Mode live draft panel ── */}
          {live && <TerminatorModeBanner terminatorMode={live.terminatorMode} />}

          {/* ── Voice orb, centred below the board ── */}
          <div className="relative flex shrink-0 items-center justify-center py-1.5" style={{ height: orbSize + 12 }}>
            <button
              type="button"
              onClick={controls.toggleMute}
              aria-label={session.muted ? 'Unmute microphone' : 'Mute microphone'}
              title={session.muted ? 'Muted: click to unmute' : 'Click to mute'}
              className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-tomato/50"
            >
              <VaniVoiceOrb state={displayOrb} levelRef={session.levelRef} size={orbSize} />
            </button>
          </div>
        </>
      )}

      {/* ── Telemetry bottom pop-up ── */}
      <AnimatePresence>
        {hudOpen && (
          <motion.aside
            key="hud"
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.98 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            className="absolute right-4 top-14 z-30 flex h-[min(80vh,680px)] w-[min(420px,calc(100vw-2rem))] origin-top-right flex-col overflow-hidden rounded-2xl border bg-panel/95 shadow-2xl backdrop-blur-xl"
          >
            <div className="relative flex h-7 shrink-0 items-center justify-center border-b">
              <span className="h-1 w-10 rounded-full bg-line" />
              <button onClick={() => setHudOpen(false)} aria-label="Close telemetry" className="absolute right-2 top-1 grid h-5 w-5 place-items-center rounded text-muted hover:text-ink">
                <X size={14} />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <TelemetryHUD state={state} keytermsEnabled={session.keytermsEnabled} onToggleKeyterms={controls.setKeytermsEnabled} voiceLock={live?.voiceLock} />
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Bottom-left demo simulator: collapsed pill by default; Ctrl+Shift+D toggles it open. */}
      {!live && <SimulatorBar open={simOpen} onOpenChange={setSimOpen} sim={simulator} onHeight={setSimHeight} voiceQuiz={activeTab === 'test'} />}

      <NoticeToast
        notice={stem.state.notice}
        onDone={stem.dismissNotice}
        bottomOffsetPx={!live && simOpen && simHeight > 0 ? simHeight + 28 : undefined}
        avoidCenterOrb={activeTab === 'studio'}
      />
      <LectureNotesDrawer open={notesOpen} notes={stem.state.notes} onClose={() => setNotesOpen(false)} />
      <SettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      {live && (
        <BreakOverlay
          open={live.breakMode.onBreak}
          onResume={() => {
            if (!live.breakMode.resume()) notify('Not connected: say “Hey Edi” to resume', 'warn');
          }}
        />
      )}
      {live && <VoiceLockSetup open={voiceSetupOpen} voiceLock={live.voiceLock} micId={session.selectedMicId} onClose={() => setVoiceSetupOpen(false)} />}

      <AnimatePresence>
        {ended && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-10 grid place-items-center bg-canvas/70 backdrop-blur-sm"
          >
            <div className="rounded-2xl border bg-panel p-6 text-center shadow-xl">
              <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-rose/10 text-rose"><PhoneOff size={18} /></div>
              <p className="font-medium">Session ended</p>
              <p className="mt-1 text-[13px] text-muted">{state.turnsCompleted} tutor turns · {state.staleDropped} stale events dropped</p>
              {live?.error && <p className="mx-auto mt-2 max-w-sm text-[12px] text-rose">{live.error}</p>}
              {live && (
                <button onClick={() => onModeChange('demo')} className="mt-2 text-[12px] text-muted underline underline-offset-2 hover:text-ink">
                  No backend? Switch to Demo mode
                </button>
              )}
              <div className="mt-4 flex justify-center gap-2">
                <button onClick={controls.reconnect} className="inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-canvas"><RotateCcw size={14} /> Reconnect</button>
                <button onClick={onBack} className="rounded-full border px-4 py-2 text-[13px]">Back home</button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
