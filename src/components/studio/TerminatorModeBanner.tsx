import { AnimatePresence, motion } from 'framer-motion';
import { Send, Trash2 } from 'lucide-react';
import { useEffect } from 'react';
import type { TerminatorModeInfo } from '../../hooks/useMockVoiceSession';
import { cn } from '../../lib/cn';

interface Props {
  terminatorMode: TerminatorModeInfo;
}

/**
 * Calm, high-contrast panel shown while Terminator Mode is ON.
 * Displays the live accumulated draft across pauses and binds Space / Ctrl+Enter
 * to submit whenever a draft is open, a partial exists, or VAD is speaking.
 */
export function TerminatorModeBanner({ terminatorMode }: Props) {
  const { enabled, turnOpen, draft, partial, vadSpeaking, remainingS, warning, commit, cancel } = terminatorMode;
  const canCommit = enabled && (turnOpen || Boolean(partial) || vadSpeaking);

  useEffect(() => {
    if (!canCommit) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const tag = (el?.tagName ?? '').toUpperCase();
      // Only real text fields keep Space. A focused BUTTON must NOT: the browser would
      // "click" it instead (e.g. Clear draft after you clicked it once -> draft wiped).
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el?.isContentEditable);
      if ((e.code === 'Space' && !typing) || (e.code === 'Enter' && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        if (tag === 'BUTTON') el?.blur();
        commit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canCommit, commit]);

  return (
    <AnimatePresence>
      {enabled && (
        <motion.div
          key="terminator-banner"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8 }}
          transition={{ duration: 0.2 }}
          className={cn(
            'mx-auto mb-2 flex w-full max-w-3xl flex-wrap items-center gap-3 rounded-2xl border px-4 py-2.5 shadow-card backdrop-blur',
            warning
              ? 'border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-100'
              : 'border-emerald-500/35 bg-emerald-500/10 text-ink',
          )}
          role="status"
          aria-live="polite"
        >
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-semibold">
              {warning && remainingS !== null
                ? `Auto-sending in ${remainingS}s — say "Done" or press Space now.`
                : 'Terminator Mode active — take your time. Say "Done" (or हो गया / झालं / etc.) or press Space when ready.'}
            </div>
            {(draft || partial) && (
              <div className="mt-0.5 truncate text-[13px]">
                <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Draft: </span>
                <span>{draft}</span>
                {partial && <span className="italic text-muted">{draft ? ` ${partial}` : partial}</span>}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={!canCommit}
              onClick={(e) => {
                e.currentTarget.blur();
                commit();
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-1.5 text-[12px] font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Send size={12} /> Send now (&quot;Done&quot;) [Space]
            </button>
            <button
              type="button"
              disabled={!canCommit}
              onClick={(e) => {
                e.currentTarget.blur(); // never leave Clear draft focused for the next Space press
                cancel();
              }}
              className="inline-flex items-center gap-1 rounded-full border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-muted transition hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 size={12} /> Clear draft
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
