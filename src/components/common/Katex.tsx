import katex from 'katex';
import { memo, useMemo } from 'react';

interface Props {
  latex: string;
  display?: boolean;
  className?: string;
}

/** Renders KaTeX to HTML. `\htmlClass{vs-hl}{…}` spotlights a term. */
export const Katex = memo(function Katex({ latex, display = true, className }: Props) {
  const html = useMemo(
    () =>
      katex.renderToString(latex, {
        displayMode: display,
        throwOnError: false,
        strict: false,
        output: 'html',
        trust: (ctx) => ctx.command === '\\htmlClass',
      }),
    [latex, display],
  );
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
});
