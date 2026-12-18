import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, BookOpenCheck, CheckCircle2, GraduationCap, Mic, TriangleAlert } from 'lucide-react';
import type { MisconceptionAlert, SolvedExample, StemCard } from '../../types/rtvi';
import { cn } from '../../lib/cn';
import { RichMathText } from '../test/RichMathText';
import { CodeHighlightView } from './CodeHighlightView';
import { FormulaCardView } from './FormulaCardView';
import { MiniPlotView } from './MiniPlotView';
import { RecoveryPromptView } from './RecoveryPromptView';

interface Props {
  card: StemCard;
  size?: 'sm' | 'lg';
  onRecoveryChoose?: (optionId: string) => void;
  /** Follow-up chip clicked. Chips are hidden when omitted. */
  onFollowUp?: (text: string) => void;
  /** The follow-up the student picked, highlighted as their next question. */
  selectedFollowUp?: string | null;
}

/** Rose/amber callout: what the student said vs the correction. Shared by every card type. */
function MisconceptionBanner({ alert, size }: { alert: MisconceptionAlert; size: 'sm' | 'lg' }) {
  const lg = size === 'lg';
  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
      role="note"
      className={cn(
        'mb-4 grid shrink-0 overflow-hidden rounded-xl border border-amber-500/30 bg-amber-500/[0.06] dark:border-amber-400/25',
        lg ? 'sm:grid-cols-2' : 'grid-cols-1',
      )}
    >
      <div className={cn('flex gap-2.5 border-b border-amber-500/20 sm:border-b-0 sm:border-r', lg ? 'px-4 py-3' : 'px-3 py-2')}>
        <TriangleAlert size={lg ? 16 : 13} className="mt-0.5 shrink-0 text-rose" />
        <div className="min-w-0">
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-rose">You said</div>
          <p className={cn('indic mt-0.5 text-ink/80 line-through decoration-rose/50', lg ? 'text-[13.5px]' : 'text-[11.5px]')}>{alert.claimed}</p>
        </div>
      </div>
      <div className={cn('flex gap-2.5 bg-amber-500/[0.05]', lg ? 'px-4 py-3' : 'px-3 py-2')}>
        <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-amber-500 shadow-[0_0_10px_rgba(245,158,11,0.7)]" />
        <div className="min-w-0">
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-amber-700 dark:text-amber-400">Correction</div>
          <p className={cn('indic mt-0.5 font-medium', lg ? 'text-[13.5px]' : 'text-[11.5px]')}>{alert.correction}</p>
        </div>
      </div>
    </motion.div>
  );
}

/** 2–3 pill chips the student can tap — or say aloud — as their next question. */
function FollowUpChips({ items, onPick, selected, size }: { items: string[]; onPick: (t: string) => void; selected?: string | null; size: 'sm' | 'lg' }) {
  const lg = size === 'lg';
  return (
    <div className="mt-4 shrink-0">
      <div className="mb-2 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
        <Mic size={11} /> Ask next
        <AnimatePresence>
          {selected && (
            <motion.span initial={{ opacity: 0, x: -4 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="normal-case tracking-normal text-tomato-600 dark:text-tomato-400">
              · say it aloud or wait for the tutor
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      <div className="flex flex-wrap gap-2">
        {items.slice(0, 4).map((q, i) => {
          const on = selected === q;
          return (
            <motion.button
              key={q}
              type="button"
              onClick={() => onPick(q)}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 + i * 0.07, duration: 0.3 }}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.97 }}
              aria-pressed={on}
              className={cn(
                'indic group inline-flex items-center gap-1.5 rounded-full border transition',
                lg ? 'px-3.5 py-1.5 text-[13px]' : 'px-2.5 py-1 text-[11px]',
                on
                  ? 'border-tomato bg-tomato text-white shadow-[0_8px_20px_-10px_rgba(224,64,40,0.9)]'
                  : 'bg-canvas/70 hover:border-tomato/50 hover:text-tomato-600 dark:hover:text-tomato-400',
              )}
            >
              {q}
              <ArrowRight size={12} className={cn('transition', on ? 'translate-x-0.5' : 'opacity-50 group-hover:translate-x-0.5 group-hover:opacity-100')} />
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}

function Body({ card, size, onRecoveryChoose }: { card: StemCard; size: 'sm' | 'lg'; onRecoveryChoose?: (optionId: string) => void }) {
  switch (card.card_type) {
    case 'formula_card':
      return <FormulaCardView card={card} size={size} />;
    case 'code_highlight':
      return <CodeHighlightView card={card} size={size} />;
    case 'mini_plot':
      return <MiniPlotView card={card} size={size} />;
    case 'recovery_prompt':
      return <RecoveryPromptView card={card} size={size} onChoose={onRecoveryChoose} />;
  }
}

const CLASSROOM_PROMPTS = ['Solve another question', 'Explain with an easier example'];

function ClassroomBoardPanel({ breakdown, example }: { breakdown?: string; example?: SolvedExample | null }) {
  const diffLabel = example?.difficulty ?? 'medium';
  const diffTone =
    diffLabel === 'easy'
      ? 'bg-emerald-500/10 text-emerald-600 ring-emerald-500/25 dark:text-emerald-400'
      : diffLabel === 'hard'
        ? 'bg-rose/10 text-rose ring-rose/25'
        : 'bg-tomato/10 text-tomato-600 ring-tomato/25 dark:text-tomato-400';

  return (
    <motion.div
      initial={{ opacity: 0, x: 10 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className="flex min-h-0 flex-col gap-3 overflow-y-auto rounded-2xl border bg-canvas/65 p-4"
    >
      {breakdown && (
        <div className="rounded-xl border border-dusk/20 bg-dusk/[0.04] p-3">
          <div className="mb-1 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-dusk dark:text-dusk-300">
            <GraduationCap size={12} /> Professor&apos;s Board · Concept
          </div>
          <p className="indic text-[13.5px] leading-relaxed text-ink/90">
            <RichMathText text={breakdown} />
          </p>
        </div>
      )}

      {example && (
        <div className="flex flex-col gap-2.5 rounded-xl border bg-panel p-3.5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-tomato-600 dark:text-tomato-400">
              <BookOpenCheck size={12} /> Solved Example
            </span>
            <span className={cn('rounded-full px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] ring-1 ring-inset', diffTone)}>
              {diffLabel}
            </span>
          </div>

          <div className="rounded-lg border border-ink/10 bg-canvas/70 px-3 py-2 text-[13.5px] font-medium leading-snug text-ink">
            <RichMathText text={example.problem} />
          </div>

          <ol className="space-y-1.5">
            {example.steps.map((step, idx) => (
              <li key={idx} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-ink/85">
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-ink/[0.06] font-mono text-[10.5px] font-semibold text-ink/75 dark:bg-white/[0.08]">
                  {idx + 1}
                </span>
                <span className="indic min-w-0 flex-1">
                  <RichMathText text={step} />
                </span>
              </li>
            ))}
          </ol>

          <div className="mt-0.5 flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.07] px-3 py-2 text-[13px] font-medium text-ink">
            <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="indic min-w-0 flex-1">
              <span className="mr-1 font-mono text-[10.5px] uppercase tracking-[0.12em] text-emerald-700 dark:text-emerald-300">Answer:</span>
              <RichMathText text={example.answer} />
            </span>
          </div>
        </div>
      )}
    </motion.div>
  );
}

/** Dispatches a contract card to its renderer, with the shared misconception banner and follow-up chips. */
export function CardView({ card, size = 'lg', onRecoveryChoose, onFollowUp, selectedFollowUp }: Props) {
  const followUps = card.follow_ups ?? [];
  const breakdown = card.card_type !== 'recovery_prompt' ? card.concept_breakdown : undefined;
  const solvedExample = card.card_type !== 'recovery_prompt' ? card.solved_example : undefined;
  const hasClassroomBoard = size === 'lg' && Boolean(breakdown || solvedExample);

  // Merge card follow-ups with classroom "more / easier" action chips (max 4, deduplicated).
  const chipSet = new Set<string>(followUps);
  if (size === 'lg' && card.card_type !== 'recovery_prompt') {
    for (const c of CLASSROOM_PROMPTS) {
      if (chipSet.size < 4) chipSet.add(c);
    }
  }
  const displayFollowUps = Array.from(chipSet).slice(0, 4);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Landing-page previews (sm) stay clean; the Studio board (lg) shows the banner. */}
      {size === 'lg' && card.misconception_alert && <MisconceptionBanner alert={card.misconception_alert} size={size} />}
      {hasClassroomBoard ? (
        <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[1.06fr_0.94fr]">
          <div className="min-h-[220px] min-w-0">
            <Body card={card} size={size} onRecoveryChoose={onRecoveryChoose} />
          </div>
          <ClassroomBoardPanel breakdown={breakdown} example={solvedExample} />
        </div>
      ) : (
        <div className="min-h-0 flex-1">
          <Body card={card} size={size} onRecoveryChoose={onRecoveryChoose} />
        </div>
      )}
      {onFollowUp && displayFollowUps.length > 0 && (
        <FollowUpChips items={displayFollowUps} onPick={onFollowUp} selected={selectedFollowUp} size={size} />
      )}
    </div>
  );
}
