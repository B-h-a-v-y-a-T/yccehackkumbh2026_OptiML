import { Leaf } from 'lucide-react';
import { CALM_MODE_CONFIG } from '../../config/calmModeConfig';
import { useCalmMode } from '../../lib/calmMode';
import { cn } from '../../lib/cn';

/**
 * 1-click master toggle for Calm Mode. Turns on every feature checked in the
 * Settings preset; the resolved flags are sent to the live session by useVoiceSession.
 */
export function CalmModeToggle({ className }: { className?: string }) {
  const { state, toggleMaster } = useCalmMode();
  const on = state.master_enabled;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.currentTarget.blur(); // the Space shortcut (Walkie-Talkie send) must not re-toggle it
        toggleMaster();
      }}
      aria-pressed={on}
      aria-label={CALM_MODE_CONFIG.label}
      title={CALM_MODE_CONFIG.tooltip}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-[12px] font-medium shadow-card transition',
        on ? 'border-dusk/40 bg-dusk/10 text-dusk-600 dark:text-dusk-300' : 'bg-panel text-ink hover:border-dusk/40',
        className,
      )}
    >
      <Leaf size={13} className={on ? 'text-dusk-600 dark:text-dusk-300' : 'text-muted'} />
      <span className="hidden whitespace-nowrap xl:inline">{CALM_MODE_CONFIG.label}</span>
      <span className="font-mono text-[10px] uppercase tracking-[0.1em] opacity-80">{on ? 'ON' : 'OFF'}</span>
    </button>
  );
}
