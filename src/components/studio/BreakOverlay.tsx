import { Coffee, Play } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { BREAK_MODE_CONFIG } from '../../config/calmModeConfig';

interface Props {
  open: boolean;
  onResume: () => void;
}

/**
 * "Take a break Edi" overlay: a dim, static layer over the workspace (no motion, so it
 * also suits Sensory-Calm). The whiteboard stays mounted underneath, untouched.
 */
export function BreakOverlay({ open, onResume }: Props) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) buttonRef.current?.focus();
  }, [open]);
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="break-title"
      aria-describedby="break-subtitle"
      className="absolute inset-0 z-30 grid place-items-center bg-canvas/80 px-4 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-md rounded-2xl border bg-panel p-7 text-center shadow-xl">
        <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full bg-dusk/10 text-dusk-600 dark:text-dusk-300">
          <Coffee size={20} />
        </div>
        <h2 id="break-title" className="text-[20px] font-semibold">
          {BREAK_MODE_CONFIG.heading}
        </h2>
        <p id="break-subtitle" className="mt-2 text-[14px] leading-relaxed text-muted">
          {BREAK_MODE_CONFIG.subtitle}
        </p>
        <button
          ref={buttonRef}
          type="button"
          onClick={onResume}
          className="mt-6 inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-[14px] font-medium text-canvas transition hover:opacity-90"
        >
          <Play size={15} /> {BREAK_MODE_CONFIG.resumeLabel}
        </button>
      </div>
    </div>
  );
}
