import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Fingerprint, Globe, Lock, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { VoiceLockInfo } from '../../hooks/useMockVoiceSession';
import { cn } from '../../lib/cn';

interface Props {
  voiceLock: VoiceLockInfo;
  onSetup: () => void;
}

/**
 * Header control: one click flips My Voice Only ⇄ All Voices live (no reconnect).
 * The chevron opens setup / delete and the live match stats.
 */
export function VoiceLockPill({ voiceLock, onSetup }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  const locked = voiceLock.enrolled && voiceLock.locked;
  const item = 'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] hover:bg-ink/5 disabled:opacity-40 dark:hover:bg-white/5';

  return (
    <div ref={ref} className="relative">
      <div
        className={cn(
          'inline-flex items-center rounded-full border shadow-card transition',
          locked ? 'border-emerald-500/40 bg-emerald-500/10' : 'bg-panel hover:border-dusk/40',
        )}
      >
        <button
          onClick={() => (voiceLock.enrolled ? voiceLock.setLocked(!voiceLock.locked) : onSetup())}
          title={voiceLock.enrolled ? 'Click to switch between My Voice Only and All Voices' : 'Set up Voice Lock'}
          aria-pressed={locked}
          className={cn('inline-flex items-center gap-1.5 py-2 pl-3 pr-2 text-[12px] font-medium', locked ? 'text-emerald-600 dark:text-emerald-400' : 'text-ink')}
        >
          {locked ? <Lock size={13} /> : <Globe size={13} className="text-muted" />}
          <span className="hidden whitespace-nowrap 2xl:inline">{locked ? 'My Voice Only' : 'All Voices'}</span>
          {locked && voiceLock.blocked > 0 && (
            <span className="rounded-full bg-rose/15 px-1.5 font-mono text-[10px] text-rose" title="Other voices ignored">
              {voiceLock.blocked}
            </span>
          )}
        </button>
        <button onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label="Voice Lock options" className="py-2 pl-1 pr-2.5">
          <ChevronDown size={12} className={cn('text-muted transition', open && 'rotate-180')} />
        </button>
      </div>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 top-full z-40 mt-2 w-72 overflow-hidden rounded-xl border bg-panel p-1 shadow-xl"
          >
            <div className="px-3 pb-1 pt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
              Voice lock · {voiceLock.enrolled ? 'voiceprint in RAM' : 'no voiceprint'}
            </div>
            {voiceLock.enrolled && (
              <div className="mx-3 mb-1 grid grid-cols-2 gap-2 rounded-lg bg-canvas/60 px-3 py-2 text-[12px]">
                <div>
                  <div className="text-muted">Last match</div>
                  <div className={cn('font-mono font-semibold', voiceLock.score === null ? 'text-muted' : voiceLock.verified === false ? 'text-rose' : 'text-emerald-500')}>
                    {voiceLock.score === null ? '—' : voiceLock.score.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-muted">Blocked</div>
                  <div className="font-mono font-semibold">{voiceLock.blocked}</div>
                </div>
              </div>
            )}
            {voiceLock.enrolled && (
              <button role="menuitem" className={item} onClick={() => { voiceLock.setLocked(!voiceLock.locked); setOpen(false); }}>
                {voiceLock.locked ? <Globe size={14} /> : <Lock size={14} />}
                {voiceLock.locked ? 'Switch to All Voices' : 'Switch to My Voice Only'}
              </button>
            )}
            <button role="menuitem" className={item} disabled={voiceLock.available === false} onClick={() => { onSetup(); setOpen(false); }}>
              <Fingerprint size={14} /> {voiceLock.enrolled ? 'Voice setup / re-enroll' : 'Setup / Enroll Voice'}
            </button>
            {voiceLock.enrolled && (
              <button role="menuitem" className={cn(item, 'text-rose')} onClick={() => { void voiceLock.remove(); setOpen(false); }}>
                <Trash2 size={14} /> Delete Voiceprint
              </button>
            )}
            {voiceLock.available === false && (
              <div className="mx-3 my-1 rounded-md bg-rose/10 px-2 py-1.5 text-[12px] text-rose">Speaker model not installed on the backend.</div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
