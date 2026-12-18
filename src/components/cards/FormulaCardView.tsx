import { Sigma } from 'lucide-react';
import type { FormulaCard } from '../../types/rtvi';
import { Katex } from '../common/Katex';
import { CardShell } from './CardShell';
import { cn } from '../../lib/cn';

export function FormulaCardView({ card, size = 'lg' }: { card: FormulaCard; size?: 'sm' | 'lg' }) {
  const lg = size === 'lg';
  return (
    <CardShell
      icon={Sigma}
      kind="formula_card"
      title={card.title}
      size={size}
      right={
        card.target_term && (
          <span className="hidden rounded-full bg-tomato/10 px-2.5 py-1 font-mono text-[11px] text-tomato-600 ring-1 ring-inset ring-tomato/25 dark:text-tomato-400 sm:inline">
            target · {card.target_term}
          </span>
        )
      }
    >
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <div className={cn('max-w-full overflow-hidden', lg ? 'text-[clamp(1.8rem,3.6vw,3.2rem)]' : 'text-[1.85rem]')}>
          <Katex latex={card.latex} />
        </div>
        {card.sub_latex && (
          <div className={cn('text-muted', lg ? 'text-lg' : 'text-sm')}>
            <Katex latex={card.sub_latex} />
          </div>
        )}
        <p className={cn('indic max-w-xl text-balance text-ink/80', lg ? 'mt-2 text-[15px]' : 'mt-1 text-[12.5px]')}>
          <span className="mr-1 font-serif text-xl leading-none text-tomato">“</span>
          {card.intuition}
        </p>
      </div>
    </CardShell>
  );
}
