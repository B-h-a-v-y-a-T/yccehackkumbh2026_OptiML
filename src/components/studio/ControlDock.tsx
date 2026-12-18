import { AnimatePresence, motion } from 'framer-motion';
import { AudioLines, Check, ChevronUp, Mic, MicOff, PhoneOff, RotateCcw, Zap } from 'lucide-react';
import type { LiveMicStatus } from '../../hooks/useLiveMicrophone';
import { useEffect, useRef, useState } from 'react';
import type { MicDevice, StarterId } from '../../hooks/useMockVoiceSession';
import { cn } from '../../lib/cn';

interface Props {
  muted: boolean;
  ended: boolean;
  micDevices: MicDevice[];
  selectedMicId: string;
  onSelectMic: (id: string) => void;
  onToggleMute: () => void;
  onEnd: () => void;
  onReconnect: () => void;
  onStarter: (id: StarterId) => void;
  /** Real microphone that drives the voice orb animation. */
  liveMic?: { status: LiveMicStatus; error: string | null; onToggle: () => void };
}

const STARTERS: Array<{ id: StarterId; label: string; tag: string }> = [
  { id: 'dsa', label: 'Dijkstra in Hinglish', tag: 'hi' },
  { id: 'circuits', label: 'Kirchhoff KVL in Marathi', tag: 'mr' },
  { id: 'bigO', label: 'Big-O Curve Comparison', tag: 'hi' },
];

function MicSelect({ devices, selected, onSelect }: { devices: MicDevice[]; selected: string; onSelect: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  const current = devices.find((d) => d.id === selected);
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex max-w-[210px] items-center gap-2 rounded-full border bg-panel px-3 py-2 text-[12.5px] transition hover:border-tomato/40"
      >
        <Mic size={14} className="shrink-0 text-muted" />
        <span className="truncate">{current?.label}</span>
        <ChevronUp size={14} className={cn('shrink-0 text-muted transition', open ? '' : 'rotate-180')} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul
            role="listbox"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            className="absolute bottom-full left-0 z-30 mb-2 w-72 overflow-hidden rounded-xl border bg-panel p-1 shadow-xl"
          >
            <li className="px-3 pb-1 pt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">Input device (mock)</li>
            {devices.map((d) => (
              <li key={d.id}>
                <button
                  role="option"
                  aria-selected={d.id === selected}
                  onClick={() => { onSelect(d.id); setOpen(false); }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13px] hover:bg-ink/5 dark:hover:bg-white/5"
                >
                  <span className="truncate">{d.label}</span>
                  {d.id === selected && <Check size={14} className="text-dusk" />}
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

export function ControlDock(p: Props) {
  return (
    <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-t bg-panel/60 px-4 backdrop-blur-xl">
      <div className="flex min-w-0 items-center gap-2">
        <MicSelect devices={p.micDevices} selected={p.selectedMicId} onSelect={p.onSelectMic} />
        {p.liveMic && (
          <button
            onClick={p.liveMic.onToggle}
            aria-pressed={p.liveMic.status === 'live'}
            title={p.liveMic.error ?? 'Let the orb react to your real microphone (stays in your browser)'}
            className={cn(
              'hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-2 text-[12.5px] transition lg:inline-flex',
              p.liveMic.status === 'live'
                ? 'border-dusk/40 bg-dusk/10 text-dusk dark:text-dusk-300'
                : p.liveMic.status === 'denied' || p.liveMic.status === 'error'
                  ? 'border-rose/40 text-rose'
                  : 'bg-panel hover:border-tomato/40',
            )}
          >
            <AudioLines size={14} />
            {p.liveMic.status === 'live' ? 'Live mic on' : p.liveMic.status === 'requesting' ? 'Allow mic…' : p.liveMic.status === 'denied' ? 'Mic blocked' : 'Use my mic'}
          </button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <motion.button
          whileTap={{ scale: 0.94 }}
          onClick={p.onToggleMute}
          disabled={p.ended}
          aria-pressed={p.muted}
          aria-label={p.muted ? 'Unmute microphone' : 'Mute microphone'}
          className={cn(
            'grid h-11 w-11 place-items-center rounded-full transition disabled:opacity-40',
            p.muted ? 'bg-ink/10 text-ink dark:bg-white/10' : 'bg-dusk text-white shadow-[0_8px_24px_-8px_rgba(72,94,117,0.7)] hover:bg-dusk-600',
          )}
        >
          {p.muted ? <MicOff size={18} /> : <Mic size={18} />}
        </motion.button>
        {p.ended ? (
          <motion.button whileTap={{ scale: 0.96 }} onClick={p.onReconnect} className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-4 text-[13px] font-medium text-canvas">
            <RotateCcw size={15} /> Reconnect
          </motion.button>
        ) : (
          <motion.button whileTap={{ scale: 0.94 }} onClick={p.onEnd} aria-label="End call" className="grid h-11 w-11 place-items-center rounded-full bg-rose text-white shadow-[0_8px_24px_-8px_rgba(224,51,110,0.7)] hover:bg-rose-400">
            <PhoneOff size={18} />
          </motion.button>
        )}
      </div>

      <div className="no-scrollbar flex min-w-0 items-center justify-end gap-1.5 overflow-x-auto">
        {STARTERS.map((s) => (
          <button
            key={s.id}
            onClick={() => p.onStarter(s.id)}
            disabled={p.ended}
            className="group inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border bg-panel px-3 py-1.5 text-[12.5px] transition hover:-translate-y-0.5 hover:border-tomato/50 disabled:opacity-40"
          >
            <Zap size={12} className="text-tomato" />
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
}
