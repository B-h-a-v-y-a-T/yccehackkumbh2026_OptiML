import { Captions } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NEXT_STEP_CONFIG } from '../../config/calmModeConfig';
import { cn } from '../../lib/cn';

interface Props {
  /** Latest tutor caption; stays until the next turn starts streaming (never cleared on a timer). */
  text: string;
  streaming: boolean;
  interrupted?: boolean;
  /** Sends `next_step_request`; returns false when not connected. Omitted in demo mode. */
  onNextStep?: () => boolean;
  onNotConnected?: () => void;
}

const DISPATCH_LOCK_MS = 900;

/**
 * One Step at a Time: high-readability caption bar under the whiteboard with a Next Step
 * button. Plain markup with no enter/exit motion, so Sensory-Calm needs no extra rules.
 */
export function StepCaptionStrip({ text, streaming, interrupted, onNextStep, onNotConnected }: Props) {
  const [dispatching, setDispatching] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const next = () => {
    if (!onNextStep || dispatching) return;
    if (!onNextStep()) {
      onNotConnected?.();
      return;
    }
    // Briefly disabled while the request is dispatched; always re-enabled.
    setDispatching(true);
    timer.current = window.setTimeout(() => setDispatching(false), DISPATCH_LOCK_MS);
  };

  return (
    <div
      role="region"
      aria-label="Live captions"
      className="mt-1.5 flex shrink-0 items-center gap-3 rounded-xl border bg-panel px-4 py-2.5 shadow-card"
    >
      <Captions size={16} className="shrink-0 text-dusk" aria-hidden />
      <p
        aria-live="polite"
        className={cn('indic min-w-0 flex-1 text-[16px] leading-snug', text ? 'text-ink' : 'text-muted')}
      >
        {text || (streaming ? 'Edi is speaking…' : '')}
        {interrupted && <span className="ml-1.5 text-[12px] text-muted">(stopped)</span>}
      </p>
      {onNextStep && (
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur(); // the Space shortcut (Walkie-Talkie send) must not re-press it
            next();
          }}
          disabled={dispatching}
          className="shrink-0 whitespace-nowrap rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-canvas transition hover:opacity-90 disabled:opacity-50"
        >
          {NEXT_STEP_CONFIG.label}
        </button>
      )}
    </div>
  );
}
