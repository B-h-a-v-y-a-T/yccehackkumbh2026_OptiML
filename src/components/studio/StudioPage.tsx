import { AnimatePresence, motion } from 'framer-motion';
import { Activity, PhoneOff, RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useMockVoiceSession } from '../../hooks/useMockVoiceSession';
import { VaniVoiceOrb } from '../voice/VaniVoiceOrb';
import type { VaniOrbState } from '../voice/VaniVoiceOrb';
import { ThemeToggle } from '../common/ThemeToggle';
import { BrandMark } from '../common/BrandMark';
import { CompanionCanvas } from './CompanionCanvas';
import { TelemetryHUD } from './TelemetryHUD';
import { SimulatorBar } from './SimulatorBar';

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

/**
 * Focused Live Studio: the whiteboard takes ~¾ of the screen, the voice orb sits centred below it.
 * Telemetry opens from the header; the demo simulator stays hidden behind Ctrl+Shift+D.
 */
export function StudioPage({ onBack, autoplayDemo }: Props) {
  // ↓ Swap this one line for a real `useVoiceSession()` once the backend exists.
  const session = useMockVoiceSession();
  const { state, controls, simulator } = session;
  const orbSize = useOrbSize();

  const [hudOpen, setHudOpen] = useState(false);
  const [simOpen, setSimOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        setSimOpen((o) => !o);
      } else if (e.key === 'Escape') {
        setHudOpen(false);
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
    ended || state.connection === 'connecting'
      ? 'IDLE'
      : session.muted && state.orb === 'LISTENING'
        ? 'IDLE'
        : state.orb === 'LISTENING' && state.vad === 'SILENT'
          ? 'PROCESSING' // end-of-speech → waiting for first tutor audio (TTFA window)
          : state.orb;

  return (
    <div className="relative flex h-screen flex-col overflow-hidden bg-canvas px-4">
      {/* ── Header ── */}
      <header className="flex h-16 shrink-0 items-center justify-between">
        <button onClick={onBack} aria-label="Back to home" className="rounded-md px-1 py-1 transition hover:opacity-80">
          <BrandMark />
        </button>
        <div className="flex items-center gap-2">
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
        />
      </div>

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
              <TelemetryHUD state={state} keytermsEnabled={session.keytermsEnabled} onToggleKeyterms={controls.setKeytermsEnabled} />
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {simOpen && <SimulatorBar open onOpenChange={setSimOpen} sim={simulator} onHeight={() => {}} />}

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
