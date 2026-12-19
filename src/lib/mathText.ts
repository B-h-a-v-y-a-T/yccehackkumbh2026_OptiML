export interface MixedTextToken {
  type: 'text' | 'math' | 'code';
  raw: string;
}

const KNOWN_MATH_FUNCS = new Set([
  'sin',
  'cos',
  'tan',
  'csc',
  'sec',
  'cot',
  'arcsin',
  'arccos',
  'arctan',
  'sinh',
  'cosh',
  'tanh',
  'log',
  'ln',
  'exp',
  'lim',
  'max',
  'min',
  'sup',
  'inf',
  'det',
  'dim',
  'ker',
  'gcd',
  'lcm',
  'mod',
  'arg',
  'deg',
  'sqrt',
]);

const DIFFERENTIALS = new Set(['dx', 'dy', 'dz', 'dt', 'du', 'dv']);

const LATEX_CMD_PREFIXES = new Set([
  'frac',
  'dfrac',
  'tfrac',
  'int',
  'iint',
  'iiint',
  'oint',
  'sum',
  'prod',
  'lim',
  'sin',
  'cos',
  'tan',
  'csc',
  'sec',
  'cot',
  'arcsin',
  'arccos',
  'arctan',
  'sinh',
  'cosh',
  'tanh',
  'log',
  'ln',
  'exp',
  'sqrt',
  'text',
  'mathrm',
  'mathbf',
  'mathit',
  'mathbb',
  'mathcal',
  'operatorname',
  'vec',
  'hat',
  'bar',
  'dot',
  'ddot',
  'tilde',
  'overline',
  'underline',
  'left',
  'right',
  'cdot',
  'times',
  'div',
  'pm',
  'mp',
  'leq',
  'le',
  'geq',
  'ge',
  'neq',
  'ne',
  'approx',
  'equiv',
  'sim',
  'propto',
  'to',
  'rightarrow',
  'leftarrow',
  'longrightarrow',
  'longleftarrow',
  'rightleftharpoons',
  'leftrightharpoons',
  'xrightarrow',
  'xleftarrow',
  'uparrow',
  'downarrow',
  'Rightarrow',
  'Leftarrow',
  'leftrightarrow',
  'Leftrightarrow',
  'mapsto',
  'ce',
  'pu',
  'degree',
  'infty',
  'partial',
  'nabla',
  'forall',
  'exists',
  'in',
  'notin',
  'subset',
  'subseteq',
  'cup',
  'cap',
  'emptyset',
  'alpha',
  'beta',
  'gamma',
  'delta',
  'epsilon',
  'varepsilon',
  'zeta',
  'eta',
  'theta',
  'iota',
  'kappa',
  'lambda',
  'mu',
  'nu',
  'xi',
  'pi',
  'rho',
  'sigma',
  'tau',
  'upsilon',
  'phi',
  'varphi',
  'chi',
  'psi',
  'omega',
  'Gamma',
  'Delta',
  'Theta',
  'Lambda',
  'Xi',
  'Pi',
  'Sigma',
  'Phi',
  'Psi',
  'Omega',
  'begin',
  'end',
  'binom',
  'quad',
  'qquad',
]);

/** Clean stray JSON control-char escapes and doubled LaTeX command backslashes. */
export function cleanLatexExpr(raw: string): string {
  let s = raw
    // eslint-disable-next-line no-control-regex
    .replace(/\x0c/g, '\\f')
    // eslint-disable-next-line no-control-regex
    .replace(/\x08(?=[a-zA-Z])/g, '\\b')
    // eslint-disable-next-line no-control-regex
    .replace(/\x0d(?=[a-zA-Z])/g, '\\r')
    // eslint-disable-next-line no-control-regex
    .replace(/\x09(?=ext|imes|heta|an|au|ilde|riangle|o\b|op\b)/g, '\\t')
    .replace(/\n(?=(?:abla|eq\b|u\b|ot\b))/g, '\\n');

  // Collapse accidentally double-escaped LaTeX commands (`\\int`, `\\frac`, `\\,`) without touching matrix `\\ `
  s = s.replace(/\\\\([a-zA-Z]{2,}|[,;!:])/g, (m, cmd: string) => {
    if (cmd.length === 1 || LATEX_CMD_PREFIXES.has(cmd)) {
      return `\\${cmd}`;
    }
    return m;
  });

  // Repair ` ext{...}` corrupted when `\t` in JSON was stripped or rendered weirdly
  s = s.replace(/\$\s*F_\{?\s*ext\{([^}]+)\}\}?/gi, '$F_{\\text{$1}}');

  return s;
}

type RawKind =
  | 'ws'
  | 'latex_cmd'
  | 'sup_sub'
  | 'func_call'
  | 'differential'
  | 'num_var'
  | 'op'
  | 'open'
  | 'close'
  | 'comma'
  | 'punct'
  | 'word';

interface RawTok {
  kind: RawKind;
  text: string;
}

function readBalancedBraces(src: string, start: number): number {
  if (src[start] !== '{') return start;
  let depth = 0;
  let i = start;
  while (i < src.length) {
    if (src[i] === '\\' && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
    i += 1;
  }
  return i;
}

function scanPlainTokens(src: string): RawTok[] {
  const out: RawTok[] = [];
  let i = 0;
  const n = src.length;

  while (i < n) {
    const ch = src[i];

    // Whitespace
    if (/\s/.test(ch)) {
      let j = i + 1;
      while (j < n && /\s/.test(src[j])) j += 1;
      out.push({ kind: 'ws', text: src.slice(i, j) });
      i = j;
      continue;
    }

    // Backslash LaTeX command (plus attached `{...}` / `_` / `^` arguments)
    if (ch === '\\' && i + 1 < n) {
      let j = i + 1;
      if (/[a-zA-Z]/.test(src[j])) {
        while (j < n && /[a-zA-Z]/.test(src[j])) j += 1;
      } else if (/[,;!:|\\ {}^_]/.test(src[j])) {
        j += 1;
      } else {
        out.push({ kind: 'punct', text: ch });
        i += 1;
        continue;
      }

      // Attach trailing brace args, subscripts, superscripts directly hooked to the command
      while (j < n) {
        if (src[j] === '{') {
          j = readBalancedBraces(src, j);
        } else if ((src[j] === '_' || src[j] === '^') && j + 1 < n) {
          let k = j + 1;
          if (src[k] === '{') {
            j = readBalancedBraces(src, k);
          } else if (/[a-zA-Z0-9]/.test(src[k])) {
            while (k < n && /[a-zA-Z0-9]/.test(src[k])) k += 1;
            j = k;
          } else {
            break;
          }
        } else {
          break;
        }
      }

      out.push({ kind: 'latex_cmd', text: src.slice(i, j) });
      i = j;
      continue;
    }

    // Standalone braced group (e.g. `_{0}^{1}` after `]`)
    if (ch === '{') {
      const j = readBalancedBraces(src, i);
      out.push({ kind: 'latex_cmd', text: src.slice(i, j) });
      i = j;
      continue;
    }

    // Subscript/superscript operator followed by brace or simple char/number
    if ((ch === '^' || ch === '_') && i + 1 < n) {
      const prevKind = out[out.length - 1]?.kind;
      // Ignore snake_case `_word` directly following a prose/code word (`min_heap`, `base_case`)
      if (ch === '_' && prevKind === 'word' && src[i + 1] !== '{') {
        let j = i + 1;
        while (j < n && /[a-zA-Z0-9_]/.test(src[j])) j += 1;
        out.push({ kind: 'word', text: src.slice(i, j) });
        i = j;
        continue;
      }
      let j = i + 1;
      if (src[j] === '{') {
        j = readBalancedBraces(src, j);
        out.push({ kind: 'sup_sub', text: src.slice(i, j) });
        i = j;
        continue;
      }
      if (/[a-zA-Z0-9]/.test(src[j])) {
        while (j < n && /[a-zA-Z0-9]/.test(src[j])) j += 1;
        out.push({ kind: 'sup_sub', text: src.slice(i, j) });
        i = j;
        continue;
      }
    }

    // Open / Close delimiters (leave attached ^/_ for next iteration so paren balance stays exact)
    if (ch === '(' || ch === '[') {
      out.push({ kind: 'open', text: ch });
      i += 1;
      continue;
    }
    if (ch === ')' || ch === ']') {
      out.push({ kind: 'close', text: ch });
      i += 1;
      continue;
    }

    // Comma
    if (ch === ',') {
      out.push({ kind: 'comma', text: ch });
      i += 1;
      continue;
    }

    // Math operators
    if (/[=+\-*/<>|≈≤≥≠→⇒↔′]/.test(ch)) {
      out.push({ kind: 'op', text: ch });
      i += 1;
      continue;
    }

    // Numbers possibly followed by decimal and single letter (`2x`, `0.8415`, `10^6`)
    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[0-9.]/.test(src[j])) j += 1;
      // Do not consume trailing sentence dot like `1.`
      if (src[j - 1] === '.') j -= 1;
      if (j < n && /[a-zA-Z]/.test(src[j]) && (j + 1 >= n || !/[a-zA-Z]/.test(src[j + 1]))) {
        j += 1;
      }
      // Attach `^2` / `_{0}`
      while (j < n && (src[j] === '^' || src[j] === '_')) {
        if (src[j + 1] === '{') j = readBalancedBraces(src, j + 1);
        else if (j + 1 < n && /[a-zA-Z0-9]/.test(src[j + 1])) j += 2;
        else break;
      }
      const txt = src.slice(i, j);
      const hasSup = /[\^_]/.test(txt);
      out.push({ kind: hasSup ? 'sup_sub' : 'num_var', text: txt });
      i = j;
      continue;
    }

    // ASCII identifier / word
    if (/[a-zA-Z]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[a-zA-Z]/.test(src[j])) j += 1;
      const baseWord = src.slice(i, j);

      // Avoid treating snake_case English identifiers (`min_heap`) as math subscripts
      const nextIsSubWithWord =
        j < n &&
        src[j] === '_' &&
        baseWord.length > 1 &&
        j + 1 < n &&
        /[a-zA-Z0-9]/.test(src[j + 1]);

      if (!nextIsSubWithWord && (src[j] === '^' || (src[j] === '_' && baseWord.length === 1))) {
        let k = j;
        while (k < n && (src[k] === '^' || src[k] === '_')) {
          if (src[k + 1] === '{') {
            k = readBalancedBraces(src, k + 1);
          } else if (k + 1 < n && /[a-zA-Z0-9]/.test(src[k + 1])) {
            let m = k + 2;
            while (m < n && /[a-zA-Z0-9]/.test(src[m])) m += 1;
            k = m;
          } else {
            break;
          }
        }
        out.push({ kind: 'sup_sub', text: src.slice(i, k) });
        i = k;
        continue;
      }

      // Check `f'(x)` prime notation
      if (baseWord.length === 1 && src[j] === "'" && src[j + 1] === '(') {
        out.push({ kind: 'sup_sub', text: `${baseWord}'` });
        i = j + 1;
        continue;
      }

      const afterSub = src[j + 1] ?? '';
      if (
        KNOWN_MATH_FUNCS.has(baseWord) &&
        (src[j] === '(' || src[j] === '^' || (src[j] === '_' && (afterSub === '{' || /[0-9]/.test(afterSub))))
      ) {
        out.push({ kind: 'func_call', text: baseWord });
        i = j;
        continue;
      }

      if (DIFFERENTIALS.has(baseWord)) {
        out.push({ kind: 'differential', text: baseWord });
        i = j;
        continue;
      }

      if (baseWord.length === 1) {
        out.push({ kind: 'num_var', text: baseWord });
        i = j;
        continue;
      }

      out.push({ kind: 'word', text: baseWord });
      i = j;
      continue;
    }

    // Anything else (Indic script, sentence punctuation, etc.)
    out.push({ kind: 'punct', text: ch });
    i += 1;
  }

  return out;
}

function isStrongAnchor(tok: RawTok): boolean {
  return tok.kind === 'latex_cmd' || tok.kind === 'sup_sub' || tok.kind === 'func_call';
}

function splitPlainTextWithBareMath(text: string): MixedTextToken[] {
  // Fast exit when there is no backslash, caret, subscript, `=`, or math function call
  if (!/[\\_^{}=]/.test(text) && !/\b(?:sin|cos|tan|log|ln|sqrt|lim)\s*\(/i.test(text)) {
    return text ? [{ type: 'text', raw: cleanLatexExpr(text) }] : [];
  }

  const repaired = cleanLatexExpr(text);
  const tokens = scanPlainTokens(repaired);
  const n = tokens.length;

  const isMathCompatible = (idx: number, parenDepth: number): boolean => {
    const t = tokens[idx];
    if (isStrongAnchor(t)) return true;
    if (t.kind === 'op' || t.kind === 'open' || t.kind === 'close') return true;
    if (t.kind === 'differential') return true;
    if (t.kind === 'comma') return parenDepth > 0;
    if (t.kind === 'ws') return true;
    if (t.kind === 'num_var') {
      // Single letters 'a'/'I'/'A' require an adjacent math operator/anchor so English "a \frac" isn't corrupted
      if (t.text === 'a' || t.text === 'A' || t.text === 'I') {
        const prev = tokens[idx - 1]?.kind === 'ws' ? tokens[idx - 2] : tokens[idx - 1];
        const next = tokens[idx + 1]?.kind === 'ws' ? tokens[idx + 2] : tokens[idx + 1];
        const touchingMath =
          (prev && (prev.kind === 'op' || prev.kind === 'open' || isStrongAnchor(prev))) ||
          (next && (next.kind === 'op' || next.kind === 'close' || isStrongAnchor(next)));
        return Boolean(touchingMath);
      }
      return true;
    }
    return false;
  };

  const out: MixedTextToken[] = [];
  let plainBuf = '';
  const flushPlain = () => {
    if (plainBuf) {
      out.push({ type: 'text', raw: plainBuf });
      plainBuf = '';
    }
  };

  let i = 0;
  while (i < n) {
    // Only consider opening a math span at non-ws math-compatible token
    if (tokens[i].kind === 'ws' || !isMathCompatible(i, 0)) {
      plainBuf += tokens[i].text;
      i += 1;
      continue;
    }

    // Don't start a span with a standalone `-` (hyphen) or `,`
    if (tokens[i].kind === 'op' && tokens[i].text === '-') {
      plainBuf += tokens[i].text;
      i += 1;
      continue;
    }

    // Collect maximal compatible run
    let end = i;
    let depth = 0;
    while (end < n) {
      const tk = tokens[end];
      if (!isMathCompatible(end, depth)) break;
      if (tk.kind === 'open') depth += 1;
      else if (tk.kind === 'close') {
        if (depth > 0) depth -= 1;
      }
      end += 1;
    }

    // Trim trailing whitespace/commas/stray unclosed openers/dangling operators from span tail
    let spanEnd = end;
    while (spanEnd > i) {
      const tail = tokens[spanEnd - 1];
      if (
        tail.kind === 'ws' ||
        tail.kind === 'comma' ||
        tail.kind === 'open' ||
        (tail.kind === 'op' && !/[|′]/.test(tail.text))
      ) {
        spanEnd -= 1;
      } else {
        break;
      }
    }

    // Verify the candidate span has at least one strong anchor or a complete equation (`x = 0`)
    let hasAnchor = false;
    let hasEqInMiddle = false;
    let parenDelta = 0;
    for (let k = i; k < spanEnd; k += 1) {
      if (isStrongAnchor(tokens[k])) hasAnchor = true;
      if (tokens[k].kind === 'op' && tokens[k].text === '=' && k > i && k < spanEnd - 1) {
        hasEqInMiddle = true;
      }
      if (tokens[k].kind === 'open') parenDelta += 1;
      if (tokens[k].kind === 'close') parenDelta -= 1;
    }

    // If span starts with `[` / `(` that had no matching `]` / `)` inside span, don't swallow it
    let spanStart = i;
    if (tokens[spanStart].kind === 'open' && parenDelta > 0) {
      spanStart += 1;
    }

    if (spanEnd > spanStart && (hasAnchor || hasEqInMiddle)) {
      while (spanStart < spanEnd && tokens[spanStart].kind === 'ws') {
        plainBuf += tokens[spanStart].text;
        spanStart += 1;
      }
      const mathRaw = tokens
        .slice(spanStart, spanEnd)
        .map((t) => t.text)
        .join('')
        .trim();

      if (mathRaw) {
        flushPlain();
        out.push({ type: 'math', raw: cleanLatexExpr(mathRaw) });
        i = spanEnd;
        continue;
      }
    }

    // Otherwise treat tokens[i..spanEnd) as plain text
    for (let k = i; k < Math.max(i + 1, spanEnd); k += 1) {
      plainBuf += tokens[k].text;
    }
    i = Math.max(i + 1, spanEnd);
  }

  flushPlain();
  return out;
}

/**
 * Tokenize prose containing `$...$`, `$$...$$`, `\(...\)`, `\[...\]`, `` `...` ``,
 * AND bare un-delimited LaTeX math spans (e.g. `Evaluate \int_0^1 2x \cos(x^2)\,dx`).
 */
export function tokenizeRichMath(text: string): MixedTextToken[] {
  if (!text) return [];

  // Normalize `\(...\)`, `\[...\]`, and `$$...$$` delimiters cleanly without breaking backticks
  const out: MixedTextToken[] = [];
  const delimiterRe =
    /(`[^`]+`|\$\$[\s\S]+?\$\$|\$[^$\n]+\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = delimiterRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      out.push(...splitPlainTextWithBareMath(text.slice(lastIndex, match.index)));
    }

    const tok = match[0];
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      out.push({ type: 'code', raw: tok.slice(1, -1) });
    } else if (tok.startsWith('$$') && tok.endsWith('$$') && tok.length > 4) {
      out.push({ type: 'math', raw: cleanLatexExpr(tok.slice(2, -2)).trim() });
    } else if (tok.startsWith('$') && tok.endsWith('$') && tok.length > 2) {
      out.push({ type: 'math', raw: cleanLatexExpr(tok.slice(1, -1)).trim() });
    } else if ((tok.startsWith('\\(') && tok.endsWith('\\)')) || (tok.startsWith('\\[') && tok.endsWith('\\]'))) {
      out.push({ type: 'math', raw: cleanLatexExpr(tok.slice(2, -2)).trim() });
    } else {
      out.push(...splitPlainTextWithBareMath(tok));
    }

    lastIndex = delimiterRe.lastIndex;
  }

  if (lastIndex < text.length) {
    out.push(...splitPlainTextWithBareMath(text.slice(lastIndex)));
  }

  return out;
}
