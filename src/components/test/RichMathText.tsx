import { useMemo } from 'react';
import { Katex } from '../common/Katex';

/** Lightweight inline `$...$` KaTeX renderer so prompts & options render math cleanly. */
export function RichMathText({ text, className }: { text: string; className?: string }) {
  const parts = useMemo(() => text.split(/(\$[^$]+\$|`[^`]+`)/g), [text]);
  return (
    <span className={className}>
      {parts.map((p, i) =>
        p.startsWith('$') && p.endsWith('$') && p.length > 2 ? (
          <Katex key={i} latex={p.slice(1, -1)} className="mx-0.5 inline-block align-baseline" />
        ) : p.startsWith('`') && p.endsWith('`') && p.length > 2 ? (
          <code key={i} className="mx-0.5 rounded bg-sunken px-1.5 py-0.5 font-mono text-[0.9em]">
            {p.slice(1, -1)}
          </code>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </span>
  );
}
