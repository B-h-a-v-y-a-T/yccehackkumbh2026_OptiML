import { AnimatePresence, motion } from 'framer-motion';
import { Cpu, Eraser, FlaskConical, Mic, Languages, LineChart, NotebookText, PenLine, RotateCcw, ShieldAlert, ShieldCheck, SlidersHorizontal, Sparkles, Trash2, Waves, X, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { VoiceSession } from '../../hooks/useMockVoiceSession';
import { cn } from '../../lib/cn';
import { VOICE_QUIZ_SIMULATE_EVENT, VOICE_SIM_ACTIONS } from '../test/VoiceTestView';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sim: VoiceSession['simulator'];
  /** Reports the bar's rendered height so the workspace can keep clear of it. */
  onHeight?: (px: number) => void;
  /** Test Mode is open: offer the Voice Quiz "spoken answer" pills. */
  voiceQuiz?: boolean;
}

const ACTIONS: Array<{ key: keyof VoiceSession['simulator']; label: string; icon: LucideIcon; tone: string }> = [
  { key: 'choreographLesson', label: 'Play Full Chalkboard Choreography', icon: PenLine, tone: 'border-tomato/40 bg-tomato/10 hover:border-tomato [&_svg]:text-tomato' },
  { key: 'rubRightSteps', label: 'Toggle Duster & Rub Right Steps', icon: Eraser, tone: 'border-tomato/30 hover:border-tomato/60 [&_svg]:text-tomato' },
  { key: 'solveDoubtInRubbed', label: 'Solve Doubt in Rubbed Space', icon: Sparkles, tone: 'border-dusk/35 hover:border-dusk/65 [&_svg]:text-dusk' },
  { key: 'wipeFullBoard', label: 'Full Board Duster Wipe', icon: Trash2, tone: 'hover:border-rose/50 [&_svg]:text-rose' },
  { key: 'hinglishDsaTurn', label: 'Keyterms + Code (python)', icon: Cpu, tone: 'hover:border-tomato/50 [&_svg]:text-tomato' },
  { key: 'marathiCircuitsTurn', label: 'Formula · KVL + Misconception', icon: Languages, tone: 'hover:border-tomato/50 [&_svg]:text-tomato' },
  { key: 'bigOPlotTurn', label: 'Mini Plot · n log n vs n²', icon: LineChart, tone: 'hover:border-dusk/50 [&_svg]:text-dusk' },
  { key: 'modeUpdate', label: 'Mode Update', icon: SlidersHorizontal, tone: 'hover:border-dusk/50 [&_svg]:text-dusk' },
  { key: 'lectureNotes', label: 'Lecture Notes', icon: NotebookText, tone: 'hover:border-dusk/50 [&_svg]:text-dusk' },
  { key: 'staleTurnTest', label: 'Simulate Stale Turn (Barge-In Guard Test)', icon: ShieldCheck, tone: 'hover:border-rose/50 [&_svg]:text-rose' },
  { key: 'bargeIn', label: 'Barge-In (< 300 ms)', icon: Zap, tone: 'hover:border-rose/50 [&_svg]:text-rose' },
  { key: 'noisyRecovery', label: 'Noisy-Room Recovery', icon: Waves, tone: 'hover:border-dusk/50 [&_svg]:text-dusk' },
  { key: 'outOfContextQuestion', label: 'Simulate Out-of-Context Question', icon: ShieldAlert, tone: 'hover:border-rose/50 [&_svg]:text-rose' },
  { key: 'reset', label: 'Reset', icon: RotateCcw, tone: 'hover:border-ink/30 [&_svg]:text-muted' },
];

/** Floating dev pill bar (Ctrl+Shift+D) that drives the mock transport. */
export function SimulatorBar({ open, onOpenChange, sim, onHeight, voiceQuiz }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !onHeight) return;
    const ro = new ResizeObserver(() => onHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [onHeight]);
  return (
    <div ref={ref} className="pointer-events-none absolute bottom-4 left-4 right-4 z-30 flex items-end">
      <AnimatePresence mode="wait" initial={false}>
        {open ? (
          <motion.div
            key="open"
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={{ duration: 0.2 }}
            className="pointer-events-auto flex max-w-full items-center gap-1.5 rounded-2xl border bg-panel/90 p-1.5 shadow-2xl backdrop-blur-xl"
          >
            <span className="flex shrink-0 items-center gap-1.5 pl-2 pr-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
              <FlaskConical size={13} className="text-tomato" /> <span className="hidden 2xl:inline">UI Demo Simulator</span>
            </span>
            <div className="flex min-w-0 flex-wrap gap-1.5">
              {voiceQuiz &&
                VOICE_SIM_ACTIONS.map((a) => (
                  <motion.button
                    key={a.label}
                    whileTap={{ scale: 0.96 }}
                    onClick={() => window.dispatchEvent(new CustomEvent(VOICE_QUIZ_SIMULATE_EVENT, { detail: a.detail }))}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-dusk/30 bg-dusk/5 px-3 py-1.5 text-[12px] font-medium transition hover:border-dusk/60 [&_svg]:text-dusk"
                  >
                    <Mic size={13} /> {a.label}
                  </motion.button>
                ))}
              {ACTIONS.map(({ key, label, icon: Icon, tone }) => (
                <motion.button
                  key={key}
                  whileTap={{ scale: 0.96 }}
                  onClick={() => sim[key]()}
                  className={cn('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border bg-canvas/70 px-3 py-1.5 text-[12px] font-medium transition', tone)}
                >
                  <Icon size={13} /> {label}
                </motion.button>
              ))}
            </div>
            <button onClick={() => onOpenChange(false)} aria-label="Collapse simulator" className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-ink/5 hover:text-ink">
              <X size={14} />
            </button>
          </motion.div>
        ) : (
          <motion.button
            key="closed"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            onClick={() => onOpenChange(true)}
            className="pointer-events-auto inline-flex items-center gap-2 rounded-full border bg-panel/90 px-3 py-1.5 text-[12px] font-medium shadow-lg backdrop-blur-xl transition hover:border-tomato/40"
          >
            <FlaskConical size={13} className="text-tomato" /> Simulator
            <kbd className="rounded border bg-canvas px-1.5 font-mono text-[10px] text-muted">Ctrl ⇧ D</kbd>
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
