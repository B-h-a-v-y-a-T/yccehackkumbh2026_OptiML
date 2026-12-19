import { useMemo } from 'react';
import { Katex } from '../common/Katex';
import { tokenizeRichMath } from '../../lib/mathText';

/** Inline `$...$` and bare-LaTeX KaTeX renderer so prompts, options, and board text render math cleanly. */
export function RichMathText({ text, className }: { text: string; className?: string }) {
  const parts = useMemo(() => tokenizeRichMath(text), [text]);
  return (
    <span className={className}>
      {parts.map((p, i) =>
        p.type === 'math' ? (
          <Katex key={i} latex={p.raw} display={false} className="mx-0.5 inline max-w-full align-baseline" />
        ) : p.type === 'code' ? (
          <code key={i} className="mx-0.5 rounded bg-sunken px-1.5 py-0.5 font-mono text-[0.9em]">
            {p.raw}
          </code>
        ) : (
          <span key={i}>{p.raw}</span>
        ),
      )}
    </span>
  );
}
