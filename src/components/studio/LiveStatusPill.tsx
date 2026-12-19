import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Cloud, Cpu, Moon, NotebookPen, PhoneOff, Radio, RotateCcw, Sun } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { LiveVoiceInfo } from '../../hooks/useMockVoiceSession';
import type { ConnectionState } from '../../lib/sessionReducer';
import { cn } from '../../lib/cn';

export type VoiceMode = 'live' | 'demo';

/** Live ⇄ Demo transport switch (remounts the session). */
export function VoiceModeSwitch({ mode, onChange }: { mode: VoiceMode; onChange: (m: VoiceMode) => void }) {
  return (
    <div role="radiogroup" aria-label="Voice transport" className="hidden items-center rounded-full border bg-panel p-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] sm:flex">
      {(['live', 'demo'] as const).map((m) => (
        <button
          key={m}
          role="radio"
          aria-checked={mode === m}
          onClick={() => mode !== m && onChange(m)}
          title={m === 'live' ? 'Real tutor: voice_full backend over WebRTC' : 'Scripted demo, no backend needed (Ctrl+Shift+D for the simulator)'}
          className={cn('rounded-full px-2.5 py-1.5 transition', mode === m ? 'bg-ink text-canvas' : 'text-muted hover:text-ink')}
        >
          {m}
        </button>
      ))}
    </div>
  );
}

interface PillProps {
  live: LiveVoiceInfo;
  connection: ConnectionState;
  onEnd: () => void;
  onReconnect: () => void;
}

/** Connection + privacy-gate status for the live voice_full session, with its actions. */
export function LiveStatusPill({ live, connection, onEnd, onReconnect }: PillProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  const active = live.sessionState === 'ACTIVE_SESSION';
  const standby = live.sessionState === 'PRIVACY_STANDBY';
  const label =
    connection === 'connecting' ? 'Connecting…' : connection === 'ended' ? 'Offline' : active ? 'Listening' : standby ? 'Standby · say “Edi”' : 'Connecting…';
  const dot = connection === 'ended' ? 'bg-rose' : active ? 'bg-emerald-500' : standby ? 'bg-amber-400' : 'bg-muted';

  const item = 'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] hover:bg-ink/5 disabled:opacity-40 dark:hover:bg-white/5';

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={live.error ?? `voice_full @ ${live.botUrl}`}
        className="inline-flex items-center gap-2 rounded-full border bg-panel px-3 py-2 text-[12px] shadow-card transition hover:border-dusk/40"
      >
        <span className="relative flex h-2 w-2">
          {active && <span className="absolute inset-0 animate-ping rounded-full bg-emerald-500 opacity-60" />}
          <span className={cn('relative h-2 w-2 rounded-full', dot)} />
        </span>
        <span className="hidden whitespace-nowrap lg:inline">{label}</span>
        {live.backendMode === 'offline' ? <Cpu size={12} className="text-muted" /> : <Cloud size={12} className="text-muted" />}
        <ChevronDown size={12} className={cn('text-muted transition', open && 'rotate-180')} />
      </button>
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
              voice_full · {live.backendMode} · {live.cloudBytesSent.toLocaleString()} B sent
            </div>
            {live.noiseProfile && (
              <div className="px-3 pb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted" title="Background-noise suppressor: room profile, measured noise floor, share of audio suppressed">
                noise · {live.noiseProfile.replace(/_/g, ' ')}
                {typeof live.ambientNoiseDbfs === 'number' && ` · ${live.ambientNoiseDbfs.toFixed(0)} dBFS`}
                {typeof live.noiseSuppressedPct === 'number' && ` · ${live.noiseSuppressedPct.toFixed(0)}% gated`}
              </div>
            )}
            {live.error && <div className="mx-3 mb-1 rounded-md bg-rose/10 px-2 py-1.5 text-[12px] text-rose">{live.error}</div>}
            {connection === 'ended' ? (
              <button role="menuitem" className={item} onClick={() => { onReconnect(); setOpen(false); }}>
                <RotateCcw size={14} /> Reconnect
              </button>
            ) : (
              <>
                {active ? (
                  <button role="menuitem" className={item} onClick={() => { live.sleep(); setOpen(false); }}>
                    <Moon size={14} /> Privacy standby (stop sending audio)
                  </button>
                ) : (
                  <button role="menuitem" className={item} disabled={connection !== 'live'} onClick={() => { live.wake(); setOpen(false); }}>
                    <Sun size={14} /> Wake tutor (same as saying “Edi”)
                  </button>
                )}
                <button role="menuitem" className={item} disabled={connection !== 'live'} onClick={() => { live.exportNotes(); setOpen(false); }}>
                  <NotebookPen size={14} /> Export lecture notes now
                </button>
                <button
                  role="menuitem"
                  className={item}
                  disabled={connection !== 'live'}
                  onClick={() => { live.setBackendMode(live.backendMode === 'offline' ? 'cloud' : 'offline'); setOpen(false); }}
                >
                  <Radio size={14} /> Use {live.backendMode === 'offline' ? 'cloud (Sarvam)' : 'offline'} mode on reconnect
                </button>
                <button role="menuitem" className={cn(item, 'text-rose')} onClick={() => { onEnd(); setOpen(false); }}>
                  <PhoneOff size={14} /> End session
                </button>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
