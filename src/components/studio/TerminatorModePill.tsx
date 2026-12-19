import { Hourglass } from 'lucide-react';
import type { TerminatorModeInfo } from '../../hooks/useMockVoiceSession';
import { cn } from '../../lib/cn';

interface Props {
  terminatorMode: TerminatorModeInfo;
}

/**
 * Header toggle for Terminator Mode (inclusive turn-taking: waits for "Done" or Space).
 */
export function TerminatorModePill({ terminatorMode }: Props) {
  const on = terminatorMode.enabled;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.currentTarget.blur(); // a focused pill would be toggled off by the Space shortcut
        terminatorMode.setEnabled(!on);
      }}
      aria-pressed={on}
      title='Say "Done" or press Space'
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-[12px] font-medium shadow-card transition',
        on
          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          : 'bg-panel text-ink hover:border-dusk/40',
      )}
    >
      <Hourglass size={13} className={on ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted'} />
      <span className="hidden whitespace-nowrap 2xl:inline">Terminator Mode</span>
      <span className="font-mono text-[10px] uppercase tracking-[0.1em] opacity-80">
        {on ? 'ON' : 'OFF'}
      </span>
    </button>
  );
}
