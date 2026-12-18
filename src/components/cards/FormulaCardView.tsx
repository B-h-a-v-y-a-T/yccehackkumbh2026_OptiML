import katex from 'katex';
import { Sigma } from 'lucide-react';
import { useMemo } from 'react';
import type { FormulaCard } from '../../types/rtvi';
import { Katex } from '../common/Katex';
import { CardShell } from './CardShell';
import { cn } from '../../lib/cn';

/**
 * Wraps the first occurrence of `term` in `\htmlClass{vs-hl}{…}` so it glows.
 * Falls back to the untouched latex if the term isn't found or the result doesn't parse.
 */
export function spotlightLatex(latex: string, term: string | null | undefined): string {
  const t = (term ?? '').trim();
  if (!t || latex.includes('\\htmlClass')) return latex;
  let from = 0;
  while (from <= latex.length) {
    const i = latex.indexOf(t, from);
    if (i < 0) return latex;
    // Don't split a longer command: "\lambda" must not match inside "\lambdax".
    const next = latex[i + t.length] ?? '';
    if (!(/[a-zA-Z]$/.test(t) && t.startsWith('\\') && /[a-zA-Z]/.test(next))) {
      const cand = `${latex.slice(0, i)}\\htmlClass{vs-hl}{${t}}${latex.slice(i + t.length)}`;
      try {
        katex.renderToString(cand, { throwOnError: true, strict: false, trust: (c) => c.command === '\\htmlClass' });
        return cand;
      } catch {
        return latex;
      }
    }
    from = i + 1;
  }
  return latex;
}

export function FormulaCardView({ card, size = 'lg' }: { card: FormulaCard; size?: 'sm' | 'lg' }) {
  const lg = size === 'lg';
  const latex = useMemo(() => spotlightLatex(card.latex, card.highlight_term), [card.latex, card.highlight_term]);
  return (
    <CardShell
      icon={Sigma}
      kind="formula_card"
      title={card.title}
      size={size}
      right={
        card.highlight_term && (
          <span className="hidden items-center gap-1.5 rounded-full bg-tomato/10 px-2.5 py-1 font-mono text-[11px] text-tomato-600 ring-1 ring-inset ring-tomato/25 dark:text-tomato-400 sm:inline-flex">
            focus · <Katex latex={card.highlight_term} display={false} className="text-[13px]" />
          </span>
        )
      }
    >
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <div className={cn('max-w-full overflow-x-auto overflow-y-hidden', lg ? 'text-[clamp(1.8rem,3.6vw,3.2rem)]' : 'text-[1.85rem]')}>
          <Katex latex={latex} />
        </div>
        {card.note && (
          <p className={cn('indic max-w-xl text-balance text-ink/80', lg ? 'mt-2 text-[15px]' : 'mt-1 text-[12.5px]')}>
            <span className="mr-1 font-serif text-xl leading-none text-tomato">“</span>
            {card.note}
          </p>
        )}
      </div>
    </CardShell>
  );
}
