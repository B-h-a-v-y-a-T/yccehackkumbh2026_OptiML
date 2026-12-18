/**
 * Small, dependency-free Markdown renderer for lecture notes.
 * Supports headings, paragraphs, - / * / 1. lists, > quotes, --- rules,
 * ``` fences, $$ block math $$, and inline `code`, $math$, **bold**, *italic*, [links](https://…).
 * Output is React elements (no innerHTML except KaTeX's own markup), so note text cannot inject HTML.
 */
import type { ReactNode } from 'react';
import { Katex } from '../components/common/Katex';

const INLINE = /(`[^`\n]+`|\$[^$\n]+\$|\*\*[^*\n]+\*\*|\*[^*\n]+\*|_[^_\n]+_|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))/g;

function inline(text: string, key = 'i'): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    const k = `${key}-${i}`;
    if (!part) return null;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 1)
      return (
        <code key={k} className="rounded bg-ink/[0.06] px-1.5 py-0.5 font-mono text-[0.88em] text-tomato-700 dark:bg-white/10 dark:text-tomato-300">
          {part.slice(1, -1)}
        </code>
      );
    if (part.startsWith('$') && part.endsWith('$') && part.length > 2) return <Katex key={k} latex={part.slice(1, -1)} display={false} />;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={k} className="font-semibold">{inline(part.slice(2, -2), k)}</strong>;
    if (((part.startsWith('*') && part.endsWith('*')) || (part.startsWith('_') && part.endsWith('_'))) && part.length > 2)
      return <em key={k}>{inline(part.slice(1, -1), k)}</em>;
    const link = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(part);
    if (link)
      return (
        <a key={k} href={link[2]} target="_blank" rel="noreferrer noopener" className="text-dusk-600 underline underline-offset-2 dark:text-dusk-300">
          {link[1]}
        </a>
      );
    return part;
  });
}

type Block =
  | { t: 'h'; level: number; text: string }
  | { t: 'p'; text: string }
  | { t: 'ul' | 'ol'; items: string[] }
  | { t: 'quote'; text: string }
  | { t: 'code'; lang: string; text: string }
  | { t: 'math'; text: string }
  | { t: 'hr' };

export function parseMarkdown(md: string): Block[] {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let i = 0;
  const isList = (l: string) => /^\s*([-*+]|\d+[.)])\s+/.test(l);
  const isSpecial = (l: string) => /^(#{1,6}\s|```|\$\$|>|---\s*$|\*\*\*\s*$)/.test(l.trim()) || isList(l);

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i++;
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (h) {
      out.push({ t: 'h', level: h[1].length, text: h[2] });
      i++;
    } else if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) body.push(lines[i++]);
      i++;
      out.push({ t: 'code', lang, text: body.join('\n') });
    } else if (trimmed.startsWith('$$')) {
      let body = trimmed.slice(2);
      if (body.endsWith('$$')) {
        out.push({ t: 'math', text: body.slice(0, -2) });
        i++;
      } else {
        const acc = [body];
        i++;
        while (i < lines.length && !lines[i].includes('$$')) acc.push(lines[i++]);
        if (i < lines.length) acc.push(lines[i].slice(0, lines[i].indexOf('$$')));
        i++;
        body = acc.join('\n');
        out.push({ t: 'math', text: body });
      }
    } else if (/^(---|\*\*\*)\s*$/.test(trimmed)) {
      out.push({ t: 'hr' });
      i++;
    } else if (trimmed.startsWith('>')) {
      const acc: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) acc.push(lines[i++].trim().replace(/^>\s?/, ''));
      out.push({ t: 'quote', text: acc.join(' ') });
    } else if (isList(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && isList(lines[i]) && /^\s*\d+[.)]\s+/.test(lines[i]) === ordered) {
        items.push(lines[i++].replace(/^\s*([-*+]|\d+[.)])\s+/, ''));
      }
      out.push({ t: ordered ? 'ol' : 'ul', items });
    } else {
      const acc: string[] = [];
      while (i < lines.length && lines[i].trim() && !isSpecial(lines[i])) acc.push(lines[i++].trim());
      out.push({ t: 'p', text: acc.join(' ') });
    }
  }
  return out;
}

const H_CLASS: Record<number, string> = {
  1: 'mt-1 font-serif text-[1.9rem] font-light leading-tight tracking-[-0.01em]',
  2: 'mt-7 border-b pb-1.5 text-[1.12rem] font-semibold',
  3: 'mt-5 font-mono text-[11.5px] uppercase tracking-[0.14em] text-muted',
};

export function Markdown({ source }: { source: string }) {
  const blocks = parseMarkdown(source);
  return (
    <div className="indic space-y-3 text-[14.5px] leading-relaxed text-ink/90">
      {blocks.map((b, i) => {
        const k = `b${i}`;
        switch (b.t) {
          case 'h': {
            const Tag = `h${Math.min(b.level, 6)}` as 'h1';
            return <Tag key={k} className={H_CLASS[b.level] ?? 'mt-4 font-semibold'}>{inline(b.text, k)}</Tag>;
          }
          case 'p':
            return <p key={k}>{inline(b.text, k)}</p>;
          case 'ul':
            return (
              <ul key={k} className="space-y-1.5 pl-1">
                {b.items.map((it, j) => (
                  <li key={j} className="flex gap-2.5">
                    <span className="mt-[0.6em] h-1.5 w-1.5 shrink-0 rounded-full bg-tomato" />
                    <span className="min-w-0">{inline(it, `${k}-${j}`)}</span>
                  </li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol key={k} className="space-y-1.5 pl-1">
                {b.items.map((it, j) => (
                  <li key={j} className="flex gap-2.5">
                    <span className="mt-[0.1em] w-5 shrink-0 text-right font-mono text-[12px] text-tomato-600 dark:text-tomato-400">{j + 1}.</span>
                    <span className="min-w-0">{inline(it, `${k}-${j}`)}</span>
                  </li>
                ))}
              </ol>
            );
          case 'quote':
            return (
              <blockquote key={k} className="rounded-r-lg border-l-2 border-amber-500 bg-amber-500/[0.07] px-4 py-2.5">
                {inline(b.text, k)}
              </blockquote>
            );
          case 'code':
            return (
              <pre key={k} className="overflow-x-auto rounded-xl border bg-[var(--code-bg)] px-4 py-3 font-mono text-[12.5px] leading-[1.7]">
                {b.lang && <div className="mb-1 text-[10px] uppercase tracking-[0.14em] text-muted">{b.lang}</div>}
                <code>{b.text}</code>
              </pre>
            );
          case 'math':
            return (
              <div key={k} className="overflow-x-auto rounded-xl bg-ink/[0.03] py-2 text-[1.15rem] dark:bg-white/[0.04]">
                <Katex latex={b.text} />
              </div>
            );
          case 'hr':
            return <hr key={k} className="my-5 border-line" />;
        }
      })}
    </div>
  );
}
