import katex from 'katex';
import 'katex/contrib/mhchem';
import { memo, useMemo } from 'react';
import { cleanLatexExpr } from '../../lib/mathText';

interface Props {
  latex: string;
  display?: boolean;
  className?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function fallbackCeToStandardLatex(expr: string): string {
  return expr
    .replace(/\\ce\{([^{}]+)\}/g, (_m, inner: string) => {
      const converted = inner
        .replace(/<=>|<->/g, ' \\rightleftharpoons ')
        .replace(/->/g, ' \\rightarrow ')
        .replace(/([A-Za-z\)])(\d+)/g, '$1_{$2}');
      return converted;
    })
    .replace(/\\pu\{([^{}]+)\}/g, '$1');
}

/** Renders KaTeX to HTML (with mhchem chemistry support & error-safe fallback). */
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
    const opts = {
      displayMode: display,
      throwOnError: false,
      strict: false,
      output: 'html' as const,
      trust: (ctx: { command: string }) => ctx.command === '\\htmlClass',
    };
    try {
      return katex.renderToString(clean, opts);
    } catch {
      try {
        return katex.renderToString(fallbackCeToStandardLatex(clean), opts);
      } catch {
        return `<span>${escapeHtml(clean)}</span>`;
      }
    }
  }, [latex, display]);
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
});
