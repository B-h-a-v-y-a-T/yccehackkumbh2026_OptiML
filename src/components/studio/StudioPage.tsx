import { AnimatePresence, motion } from 'framer-motion';
import { Activity, CheckCircle2, Info, NotebookText, PhoneOff, RotateCcw, TriangleAlert, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useMockVoiceSession } from '../../hooks/useMockVoiceSession';
import type { VoiceSession } from '../../hooks/useMockVoiceSession';
import { useVoiceSession } from '../../hooks/useVoiceSession';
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
import { TeachingModePills } from './TeachingModePills';
import { LectureNotesDrawer } from './LectureNotesDrawer';
import { VoiceLockPill } from './VoiceLockPill';
import { VoiceLockSetup } from './VoiceLockSetup';
import { TerminatorModePill } from './TerminatorModePill';
import { TerminatorModeBanner } from './TerminatorModeBanner';
import type { StemNotice } from '../../hooks/useStemBrainEvents';
import { cn } from '../../lib/cn';

interface Props {
  onBack: () => void;
  autoplayDemo?: boolean;
}

/** Orb canvas needs a pixel size: fit it into the strip under the board (≈ ¼ of the screen). */
function useOrbSize() {
  const pick = () => Math.round(Math.max(110, Math.min(230, window.innerHeight * 0.28 - 92)));
  const [size, setSize] = useState(pick);
  useEffect(() => {
    const on = () => setSize(pick());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return size;
}

const NOTICE_ICON = { info: Info, ok: CheckCircle2, warn: TriangleAlert } as const;

/** Short-lived status line under the header (follow-up chosen, stale card ignored, …). */
function NoticeToast({ notice, onDone }: { notice: StemNotice | null; onDone: () => void }) {
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(onDone, notice.tone === 'warn' ? 4200 : 3200);
    return () => window.clearTimeout(id);
  }, [notice, onDone]);
  const Icon = notice ? NOTICE_ICON[notice.tone] : Info;
  return (
    <div className="pointer-events-none absolute left-1/2 top-[70px] z-40 -translate-x-1/2">
      <AnimatePresence mode="wait">
        {notice && (
          <motion.div
            key={notice.id}
            role="status"
            initial={{ opacity: 0, y: -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.22 }}
            className={cn(
              'indic inline-flex max-w-[min(640px,90vw)] items-center gap-2 rounded-full border bg-panel/95 px-4 py-2 text-[13px] shadow-xl backdrop-blur',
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
  const onModeChange = (m: VoiceMode) => {
    try {
      window.localStorage.setItem(MODE_KEY, m);
    } catch {
      /* storage disabled */
    }
    setMode(m);
  };
  return mode === 'live' ? (
    <LiveStudio key="live" onBack={onBack} mode={mode} onModeChange={onModeChange} />
  ) : (
    <DemoStudio key="demo" onBack={onBack} autoplayDemo={autoplayDemo} mode={mode} onModeChange={onModeChange} />
  );
}

interface ViewProps extends Props {
  mode: VoiceMode;
  onModeChange: (m: VoiceMode) => void;
}

function LiveStudio(p: ViewProps) {
  const session = useVoiceSession();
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
function StudioView({ onBack, autoplayDemo, mode, onModeChange, session }: ViewProps & { session: VoiceSession }) {
  const { state, controls, simulator, stem } = session;
  const live = session.live;
  const orbSize = useOrbSize();

  const [hudOpen, setHudOpen] = useState(false);
  const [simOpen, setSimOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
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
      <header className="flex h-16 shrink-0 items-center gap-4">
        <button onClick={onBack} aria-label="Back to home" className="shrink-0 rounded-md px-1 py-1 transition hover:opacity-80">
          <BrandMark />
        </button>
        <KeytermRibbon topic={state.topic} keyterms={state.keyterms} enabled={session.keytermsEnabled} variant="inline" className="hidden flex-1 md:flex" />
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <VoiceModeSwitch mode={mode} onChange={onModeChange} />
          {live && <LiveStatusPill live={live} connection={state.connection} onEnd={controls.endCall} onReconnect={controls.reconnect} />}
          {live && <VoiceLockPill voiceLock={live.voiceLock} onSetup={() => setVoiceSetupOpen(true)} />}
          {live && <TerminatorModePill terminatorMode={live.terminatorMode} />}
          <TeachingModePills personality={stem.state.personality} socratic={stem.state.socratic} />
          <AnimatePresence>
            {stem.state.notes && (
              <motion.button
                key="notes"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                onClick={() => setNotesOpen(true)}
                className="relative inline-flex items-center gap-2 rounded-full border border-tomato/30 bg-tomato/10 px-3.5 py-2 text-[12px] font-medium text-tomato-700 transition hover:bg-tomato/15 dark:text-tomato-300"
              >
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inset-0 animate-ping rounded-full bg-tomato opacity-60" />
                  <span className="relative h-1.5 w-1.5 rounded-full bg-tomato" />
                </span>
                <NotebookText size={13} /> <span className="hidden lg:inline">Session Notes Ready</span>
              </motion.button>
            )}
          </AnimatePresence>
          <ThemeToggle />
          <button
            onClick={() => setHudOpen((o) => !o)}
            aria-expanded={hudOpen}
            className="inline-flex items-center gap-2 rounded-full border bg-panel px-3.5 py-2 font-mono text-[11px] uppercase tracking-[0.14em] shadow-card transition hover:border-dusk/40"
          >
            <Activity size={13} className="text-dusk" /> Telemetry
          </button>
        </div>
      </header>

      <AnimatePresence>
        {state.orb === 'BARGE_IN' && (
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

      {/* ── Whiteboard (~¾ of the screen) ── */}
      <div className="h-[72vh] shrink-0">
        <CompanionCanvas
          card={state.card}
          cardVersion={state.cardVersion}
          onRecoveryChoose={controls.chooseRecoveryOption}
          onStarter={controls.runStarter}
          cardLoading={stem.state.cardLoading}
          onFollowUp={stem.chooseFollowUp}
          selectedFollowUp={stem.state.suggestedFollowUp}
        />
      </div>

      {/* ── Terminator Mode live draft panel ── */}
      {live && <TerminatorModeBanner terminatorMode={live.terminatorMode} />}

      {/* ── Voice orb, centred below the board ── */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center">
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

      {/* ── Telemetry bottom pop-up ── */}
      <AnimatePresence>
        {hudOpen && (
          <motion.aside
            key="hud"
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.98 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            className="absolute right-4 top-16 z-30 flex h-[min(80vh,680px)] w-[min(420px,calc(100vw-2rem))] origin-top-right flex-col overflow-hidden rounded-2xl border bg-panel/95 shadow-2xl backdrop-blur-xl"
          >
            <div className="flex h-7 shrink-0 items-center justify-center border-b">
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
      {!live && <SimulatorBar open={simOpen} onOpenChange={setSimOpen} sim={simulator} />}

      <NoticeToast notice={stem.state.notice} onDone={stem.dismissNotice} />
      <LectureNotesDrawer open={notesOpen} notes={stem.state.notes} onClose={() => setNotesOpen(false)} />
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
