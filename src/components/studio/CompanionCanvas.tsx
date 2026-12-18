import { AnimatePresence, motion } from 'framer-motion';
import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { BookOpenCheck, Code2, LineChart, Loader2, ShieldAlert, Sigma, Waves, X } from 'lucide-react';
import type { StemCard } from '../../types/rtvi';
import type { GuardrailState } from '../../hooks/useStemBrainEvents';
import type { StarterId } from '../../hooks/useMockVoiceSession';
import { CardView } from '../cards/CardView';

interface Props {
  card: StemCard | null;
  cardVersion: number;
  onRecoveryChoose: (optionId: string) => void;
  /** Starter doubts shown on the empty board. */
  onStarter?: (id: StarterId) => void;
  /** A visual for the current turn is on its way (cleared by ui_morph or the student speaking). */
  cardLoading?: boolean;
  onFollowUp?: (text: string) => void;
  selectedFollowUp?: string | null;
  guardrail?: GuardrailState | null;
  onDismissGuardrail?: () => void;
}

const STARTERS: Array<{ id: StarterId; label: string }> = [
  { id: 'dsa', label: 'Dijkstra in Hinglish' },
  { id: 'circuits', label: 'Kirchhoff KVL in Marathi' },
  { id: 'bigO', label: 'Big-O curve comparison' },
];

const TYPES = [
  { icon: Sigma, label: 'formula_card' },
  { icon: Code2, label: 'code_highlight' },
  { icon: LineChart, label: 'mini_plot' },
  { icon: Waves, label: 'recovery_prompt' },
];

function EmptyState({ onStarter }: { onStarter?: (id: StarterId) => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 text-center">
      <div className="flex gap-2">
        {TYPES.map(({ icon: Icon, label }, i) => (
          <motion.span
            key={label}
            className="grid h-11 w-11 place-items-center rounded-xl border bg-sunken text-muted"
            animate={{ y: [0, -5, 0] }}
            transition={{ duration: 2.6, repeat: Infinity, delay: i * 0.2 }}
            title={label}
          >
            <Icon size={18} />
          </motion.span>
        ))}
      </div>
      <div>
        <p className="font-serif text-[clamp(1.6rem,2.6vw,2.2rem)] leading-tight">Ask a doubt out loud.</p>
        <p className="indic mt-2 max-w-md text-[14px] text-muted">
          Formulas, code and curves will morph here in sync with the answer. Pick a doubt to start — or bolo, “Dijkstra samjhao”.
        </p>
      </div>
      {onStarter && (
        <div className="flex flex-wrap justify-center gap-2">
          {STARTERS.map((s) => (
            <button
              key={s.id}
              onClick={() => onStarter(s.id)}
              className="rounded-full border bg-canvas/60 px-4 py-2 text-[13px] transition hover:border-tomato/50 hover:text-tomato-600 dark:hover:text-tomato-400"
            >
              {s.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Calm card container that cross-morphs between the 4 contract card types. */
/** One malformed server card must never blank the whole Studio. */
class CardErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[companion] card failed to render', error, info.componentStack);
  }
  render() {
    return this.state.failed ? (
      <div className="grid h-full place-items-center text-center text-[14px] text-muted">This visual could not be drawn — keep asking, the next one will.</div>
    ) : (
      this.props.children
    );
  }
}

export function CompanionCanvas({
  card,
  cardVersion,
  onRecoveryChoose,
  onStarter,
  cardLoading,
  onFollowUp,
  selectedFollowUp,
  guardrail,
  onDismissGuardrail,
}: Props) {
  const showBlockedBanner = guardrail?.decision === 'OUT_OF_CONTEXT' && !guardrail.dismissed;
  const showCitation = Boolean(card && guardrail?.decision === 'IN_CONTEXT' && guardrail.source);
  return (
    <div className="relative h-full min-h-0 overflow-hidden rounded-[22px] border bg-panel p-[clamp(16px,2.2vw,28px)] shadow-card">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-dots opacity-60 [mask-image:radial-gradient(80%_70%_at_50%_50%,transparent_40%,#000)]" />
      <AnimatePresence>
        {showBlockedBanner && (
          <motion.div
            key={`ooc-${guardrail?.turnId}`}
            role="status"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="relative z-20 mb-3 flex items-center justify-between gap-3 rounded-xl border border-rose/35 bg-rose/10 px-3.5 py-2 text-[12.5px] text-rose"
          >
            <div className="flex min-w-0 items-center gap-2">
              <ShieldAlert size={15} className="shrink-0" />
              <span className="truncate font-medium">
                Out-of-context question detected — please ask a relevant NCERT / STEM question
              </span>
            </div>
            {onDismissGuardrail && (
              <button
                type="button"
                aria-label="Dismiss out-of-context notice"
                onClick={onDismissGuardrail}
                className="grid h-5 w-5 shrink-0 place-items-center rounded-full hover:bg-rose/15"
              >
                <X size={13} />
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence mode="wait">
        <motion.div
          key={card ? `${card.card_type}-${cardVersion}` : 'empty'}
          className={showBlockedBanner ? 'relative h-[calc(100%-46px)]' : 'relative h-full'}
          initial={{ opacity: 0, y: 14, scale: 0.985, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
          exit={{ opacity: 0, y: -10, scale: 0.99, filter: 'blur(6px)' }}
          transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
        >
          {card ? (
            <CardErrorBoundary>
              <CardView card={card} size="lg" onRecoveryChoose={onRecoveryChoose} onFollowUp={onFollowUp} selectedFollowUp={selectedFollowUp} />
            </CardErrorBoundary>
          ) : (
            <EmptyState onStarter={onStarter} />
          )}
        </motion.div>
      </AnimatePresence>
      {showCitation && (
        <div className="pointer-events-none absolute bottom-3 right-4 z-10 inline-flex max-w-[60%] items-center gap-1.5 rounded-full border bg-canvas/80 px-2.5 py-1 font-mono text-[10px] text-muted backdrop-blur">
          <BookOpenCheck size={11} className="shrink-0 text-dusk" />
          <span className="truncate">Source: {guardrail?.source}</span>
        </div>
      )}
      <AnimatePresence>
        {cardLoading && (
          <motion.div
            key="loading"
            role="status"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="absolute right-4 top-4 z-10 inline-flex items-center gap-2 rounded-full border bg-panel/90 px-3 py-1.5 font-mono text-[11px] text-muted shadow-card backdrop-blur"
          >
            <Loader2 size={13} className="animate-spin text-tomato" /> Preparing visual…
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
