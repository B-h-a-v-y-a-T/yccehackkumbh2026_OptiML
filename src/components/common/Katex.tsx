import katex from 'katex';
import { memo, useMemo } from 'react';
import { cleanLatexExpr } from '../../lib/mathText';

interface Props {
  latex: string;
  display?: boolean;
  className?: string;
}

/** Renders KaTeX to HTML. `\htmlClass{vs-hl}{…}` spotlights a term. */
export const Katex = memo(function Katex({ latex, display = true, className }: Props) {
  const html = useMemo(() => {
    let clean = cleanLatexExpr(latex);
    if (clean.startsWith('$$') && clean.endsWith('$$') && clean.length > 4) {
      clean = clean.slice(2, -2).trim();
    } else if (clean.startsWith('$') && clean.endsWith('$') && !clean.slice(1, -1).includes('$') && clean.length > 2) {
      clean = clean.slice(1, -1).trim();
    } else if (clean.includes('$')) {
      // If Sarvam emitted mixed `$math$ where $math$` inside the pure `latex` field, keep `$math$` bare and wrap words in `\text{...}`
      clean = clean
        .split(/(\$[^$]+\$)/g)
        .filter(Boolean)
        .map((seg) =>
          seg.startsWith('$') && seg.endsWith('$') && seg.length > 2
            ? seg.slice(1, -1).trim()
            : ` \\text{ ${seg.trim()} } `,
        )
        .join(' ')
        .replace(/\\text\{\}/g, '')
        .trim();
    }
    return katex.renderToString(clean, {
      displayMode: display,
      throwOnError: false,
      strict: false,
      output: 'html',
      trust: (ctx) => ctx.command === '\\htmlClass',
    });
  }, [latex, display]);
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
});
