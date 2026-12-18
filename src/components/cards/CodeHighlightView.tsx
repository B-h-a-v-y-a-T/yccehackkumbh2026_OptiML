import { Code2 } from 'lucide-react';
import { Fragment } from 'react';
import type { CodeHighlightCard } from '../../types/rtvi';
import { CardShell } from './CardShell';
import { cn } from '../../lib/cn';

const KEYWORDS = new Set(['def', 'while', 'for', 'if', 'in', 'return', 'continue', 'import', 'from', 'else', 'elif', 'not', 'and', 'or']);

/** Very small Python-ish highlighter: keywords, numbers, calls, comments. */
function tokenize(line: string) {
  const hash = line.indexOf('#');
  const code = hash >= 0 ? line.slice(0, hash) : line;
  const comment = hash >= 0 ? line.slice(hash) : '';
  const parts = code.split(/(\b\w+\b)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (KEYWORDS.has(p)) return <span key={i} className="text-tomato-600 dark:text-tomato-400">{p}</span>;
        if (/^\d+$/.test(p)) return <span key={i} className="text-dusk-600 dark:text-dusk-300">{p}</span>;
        if (/^\w+$/.test(p) && parts[i + 1]?.startsWith('(')) return <span key={i} className="text-sky-700 dark:text-sky-300">{p}</span>;
        return <Fragment key={i}>{p}</Fragment>;
      })}
      {comment && <span className="italic text-muted">{comment}</span>}
    </>
  );
}

export function CodeHighlightView({ card, size = 'lg' }: { card: CodeHighlightCard; size?: 'sm' | 'lg' }) {
  const lines = card.code.split('\n');
  const hl = new Set(card.highlight_lines);
  const lg = size === 'lg';
  return (
    <CardShell icon={Code2} kind="code_highlight" title={card.title} size={size} accent="dusk"
      right={<span className="rounded-md bg-ink/[0.04] px-2 py-0.5 font-mono text-[10px] text-muted dark:bg-white/5">{card.language}</span>}
    >
      <div className="flex h-full min-h-0 flex-col gap-3">
        <div className="min-h-0 flex-1 overflow-hidden rounded-xl border bg-[var(--code-bg)] py-2.5">
          <pre className={cn('font-mono', lg ? 'text-[clamp(11.5px,1.05vw,14px)] leading-[1.75]' : 'text-[10.5px] leading-[1.6]')}>
            {lines.map((line, i) => {
              const n = i + 1;
              const on = hl.has(n);
              return (
                <div
                  key={n}
                  className={cn(
                    'relative flex pr-4 transition-colors duration-500',
                    on ? 'bg-tomato/[0.09] dark:bg-tomato/[0.12]' : hl.size ? 'opacity-55' : '',
                  )}
                >
                  {on && <span className="absolute inset-y-0 left-0 w-[3px] bg-tomato shadow-[0_0_12px_rgba(224,64,40,0.8)]" />}
                  <span className={cn('w-10 shrink-0 select-none pr-3 text-right', on ? 'text-tomato' : 'text-muted/60')}>{n}</span>
                  <code className="whitespace-pre">{tokenize(line)}</code>
                </div>
              );
            })}
          </pre>
        </div>
        <p className={cn('indic text-ink/80', lg ? 'text-[14px]' : 'line-clamp-2 text-[12px]')}>{card.caption}</p>
      </div>
    </CardShell>
  );
}
