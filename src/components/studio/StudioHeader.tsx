import { ArrowLeft, Languages, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { motion } from 'framer-motion';
import type { ConnectionState } from '../../lib/sessionReducer';
import { BrandMark } from '../common/BrandMark';
import { ThemeToggle } from '../common/ThemeToggle';
import { cn } from '../../lib/cn';

interface Props {
  connection: ConnectionState;
  language: string;
  noiseFloorDb: number;
  hudOpen: boolean;
  onBack: () => void;
  onToggleHud: () => void;
}

function NoiseMeter({ db }: { db: number }) {
  // Map −60..−20 dBFS onto 0..5 bars.
  const bars = Math.max(1, Math.min(5, Math.round(((db + 60) / 40) * 5)));
  const noisy = db > -40;
  return (
    <div className="hidden items-center gap-2 rounded-full border bg-panel px-3 py-1.5 lg:flex" title="Ambient noise floor">
      <div className="flex h-3.5 items-end gap-[2px]">
        {[1, 2, 3, 4, 5].map((b) => (
          <motion.span
            key={b}
            className={cn('w-[3px] rounded-full', b <= bars ? (noisy ? 'bg-tomato' : 'bg-dusk') : 'bg-ink/15 dark:bg-white/15')}
            animate={{ height: 4 + b * 2 }}
          />
        ))}
      </div>
      <span className={cn('font-mono text-[11px]', noisy ? 'text-tomato-600 dark:text-tomato-400' : 'text-muted')}>{db} dBFS</span>
    </div>
  );
}

export function StudioHeader({ connection, language, noiseFloorDb, hudOpen, onBack, onToggleHud }: Props) {
  const live = connection === 'live';
  const lang = language.replace(' / ', ' + ');
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b bg-panel/60 px-4 backdrop-blur-xl">
      <div className="flex min-w-0 items-center gap-3">
        <button onClick={onBack} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[13px] text-muted transition hover:bg-ink/5 hover:text-ink">
          <ArrowLeft size={15} /> <span className="hidden sm:inline">Home</span>
        </button>
        <span className="h-5 w-px bg-ink/10 dark:bg-white/10" />
        <BrandMark className="hidden md:inline-flex" />
        <span
          className={cn(
            'inline-flex items-center gap-2 rounded-full px-3 py-1 text-[12px] font-medium ring-1 ring-inset',
            live ? 'bg-dusk/10 text-dusk-600 ring-dusk/25 dark:text-dusk-300' : connection === 'connecting' ? 'bg-tomato/10 text-tomato-600 ring-tomato/25' : 'bg-ink/5 text-muted ring-ink/10',
          )}
        >
          <span className="relative flex h-2 w-2">
            {live && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-dusk opacity-60" />}
            <span className={cn('relative inline-flex h-2 w-2 rounded-full', live ? 'bg-dusk' : connection === 'connecting' ? 'bg-tomato' : 'bg-muted')} />
          </span>
          {live ? 'Live Demo Mode' : connection === 'connecting' ? 'Connecting…' : 'Session ended'}
        </span>
      </div>

      <div className="flex items-center gap-2">
        <motion.span
          key={lang}
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="hidden items-center gap-1.5 rounded-full border bg-panel px-3 py-1.5 font-mono text-[11.5px] sm:inline-flex"
        >
          <Languages size={13} className="text-tomato" /> Auto: {lang}
        </motion.span>
        <NoiseMeter db={noiseFloorDb} />
        <ThemeToggle />
        <button
          onClick={onToggleHud}
          aria-pressed={hudOpen}
          className={cn(
            'inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition',
            hudOpen ? 'border-dusk/40 bg-dusk/10 text-dusk-600 dark:text-dusk-300' : 'bg-panel hover:border-tomato/40',
          )}
        >
          {hudOpen ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
          <span className="hidden md:inline">Judge Telemetry</span>
        </button>
      </div>
    </header>
  );
}
