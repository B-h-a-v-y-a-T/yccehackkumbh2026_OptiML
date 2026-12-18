/**
 * Turns question/option text (inline `$LaTeX$`, `code`, Big-O, operators) into words a TTS
 * voice can read, e.g. `$O(n^2)$` -> "O of n squared", `$\sum V = 0$` -> "sum of voltage equals zero".
 * The screen keeps rendering the original text with KaTeX; only the spoken copy is rewritten.
 * The same spoken form is used by voiceAnswerMatcher, so "eight volts" can match `$8\text{ V}$`.
 */

const GREEK: Record<string, string> = {
  alpha: 'alpha', beta: 'beta', gamma: 'gamma', delta: 'delta', Delta: 'delta', epsilon: 'epsilon',
  theta: 'theta', lambda: 'lambda', mu: 'mu', pi: 'pi', sigma: 'sigma', tau: 'tau', phi: 'phi',
  omega: 'omega', Omega: 'ohms',
};

const UNITS: Record<string, string> = {
  V: 'volts', A: 'amps', mA: 'milliamps', W: 'watts', Hz: 'hertz', kHz: 'kilohertz', dB: 'decibels',
  F: 'farads', s: 'seconds', ms: 'milliseconds', m: 'metres', kg: 'kilograms', J: 'joules', N: 'newtons',
};

const POWER_WORDS: Record<string, string> = { '2': 'squared', '3': 'cubed', T: 'transpose', '-1': 'inverse' };

/** Brace-aware read of `{...}` starting at s[i] === '{'. Returns [inner, indexAfter]. */
function readGroup(s: string, i: number): [string, number] {
  if (s[i] !== '{') {
    // single token argument, e.g. \frac12 or x^2
    if (s[i] === '\\') {
      const m = /^\\[a-zA-Z]+/.exec(s.slice(i));
      if (m) return [m[0], i + m[0].length];
    }
    return [s[i] ?? '', i + 1];
  }
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === '{') depth++;
    else if (s[j] === '}') {
      depth--;
      if (depth === 0) return [s.slice(i + 1, j), j + 1];
    }
  }
  return [s.slice(i + 1), s.length];
}

/** Rewrite \frac, ^, _, \text, \sqrt (which take brace groups) into plain words, recursively. */
function expandStructures(s: string): string {
  let out = '';
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    let m: RegExpExecArray | null;
    if ((m = /^\\[dt]?frac/.exec(rest))) {
      const [num, a] = readGroup(s, i + m[0].length);
      const [den, b] = readGroup(s, a);
      // d/dx is "d by d x"
      if (num.trim() === 'd' && /^d\s*[a-z]$/.test(den.trim())) out += ` d by d ${den.trim().slice(-1)} of `;
      else out += ` ${expandStructures(num)} over ${expandStructures(den)} `;
      i = b;
    } else if ((m = /^\\(?:text|mathrm|mathbf|operatorname)\s*/.exec(rest))) {
      const [inner, a] = readGroup(s, i + m[0].length);
      out += ` ${inner} `;
      i = a;
    } else if ((m = /^\\sqrt/.exec(rest))) {
      const [inner, a] = readGroup(s, i + m[0].length);
      out += ` square root of ${expandStructures(inner)} `;
      i = a;
    } else if (s[i] === '^') {
      const [p, a] = readGroup(s, i + 1);
      const key = p.trim();
      if (key === '\\circ') out += ' degrees ';
      else out += ` ${POWER_WORDS[key] ?? `to the power ${expandStructures(key)}`} `;
      i = a;
    } else if (s[i] === '_') {
      const [sub, a] = readGroup(s, i + 1);
      out += ` ${expandStructures(sub)} `;
      i = a;
    } else {
      out += s[i];
      i++;
    }
  }
  return out;
}

/** One `$...$` math segment -> words. */
export function speakLatex(latex: string): string {
  let s = latex.replace(/\\%/g, '%');
  // matrices: read the entries row by row
  s = s.replace(/\\begin\{[bpv]?matrix\}([\s\S]*?)\\end\{[bpv]?matrix\}/g, (_, body: string) => {
    const rows = body.split('\\\\').map((r) => r.split('&').map((c) => c.trim()).join(', '));
    return ` the matrix with rows ${rows.join('; then ')} `;
  });
  s = s.replace(/\\int_\{?([^}\s^]+)\}?\^\{?([^}\s]+)\}?/g, ' integral from $1 to $2 of ');
  s = s.replace(/\\int/g, ' integral of ');
  s = s.replace(/\\sum\s*V\b/g, ' sum of voltage ');
  s = s.replace(/\\sum\s*I\b/g, ' sum of current ');
  s = s.replace(/\\sum/g, ' sum of ');
  s = s.replace(/\\,\s*d([a-z])\b/g, ' d $1 ');
  s = s.replace(/\\[,;:!]|\\ /g, ' ');
  s = expandStructures(s);
  // number + unit ("12 V", "2 \Omega" was already turned into "ohms" below)
  s = s.replace(/\\(Omega|omega|[a-zA-Z]+)\b/g, (_, name: string) => {
    if (name in GREEK) return ` ${GREEK[name]} `;
    const words: Record<string, string> = {
      log: 'log', ln: 'natural log', sin: 'sine', cos: 'cos', tan: 'tan', cdot: 'times', times: 'times',
      le: 'less than or equal to', leq: 'less than or equal to', ge: 'greater than or equal to',
      geq: 'greater than or equal to', neq: 'not equal to', ne: 'not equal to', approx: 'approximately',
      infty: 'infinity', to: 'to', rightarrow: 'gives', partial: 'partial', circ: 'degrees',
      left: '', right: '', quad: ' ', qquad: ' ',
    };
    return ` ${words[name] ?? name} `;
  });
  return speakPlain(s);
}

/** Big-O, operators, units and code tokens outside (or after) LaTeX. */
function speakPlain(text: string): string {
  let s = text;
  // O(...) -> "O of ..."  (also handles nested parens one level deep)
  s = s.replace(/\bO\s*\(((?:[^()]|\([^()]*\))*)\)/g, (_, inner: string) => ` O of ${inner.replace(/[()]/g, ' ')} `);
  s = s.replace(/\bn\s*log\s*n\b/g, 'n log n');
  s = s.replace(/>=|≥/g, ' greater than or equal to ');
  s = s.replace(/<=|≤/g, ' less than or equal to ');
  s = s.replace(/!=|≠/g, ' not equal to ');
  s = s.replace(/==/g, ' equals ');
  s = s.replace(/->|→|=>/g, ' gives ');
  s = s.replace(/(\d)\s*%/g, '$1 percent');
  // numbers with units: "12 V", "4 A", "2 ohms"
  s = s.replace(/(\d(?:\.\d+)?)\s*(mA|kHz|Hz|dB|kg|ms|V|A|W|F|J|N)\b/g, (_, n: string, u: string) => {
    const unit = UNITS[u] ?? u;
    return `${n} ${n === '1' ? unit.replace(/s$/, '') : unit}`; // "1 amp", "2 amps"
  });
  s = s.replace(/(^|\s)1 ohms\b/g, '$11 ohm');
  s = s.replace(/\s=\s?|\s?=\s/g, ' equals ').replace(/=/g, ' equals ');
  s = s.replace(/\s*\+\s*/g, ' plus ');
  s = s.replace(/(\w)\s+-\s+(\w)/g, '$1 minus $2');
  s = s.replace(/(\w)-(\d)/g, '$1 minus $2'); // fib(n-1)
  s = s.replace(/^\s*-\s*(\d)/, 'minus $1').replace(/\s-(\d)/g, ' minus $1');
  s = s.replace(/(\w)\s*\*\s*(\w)/g, '$1 times $2');
  s = s.replace(/(\w)\s*\/\s*(\w)/g, '$1 over $2');
  s = s.replace(/\b(\w+)\(([^()]*)\)/g, (_, fn: string, arg: string) => `${fn} of ${arg}`); // fib(n) -> fib of n
  s = s.replace(/[{}$\\^_`|()]/g, ' ');
  s = s.replace(/(^|\s)0(?=\s|$|[,.?])/g, '$1zero');
  s = s.replace(/\s*[—–]\s*/g, ', ');
  return s.replace(/\s+/g, ' ').trim();
}

/** Full text (prose mixed with `$math$` and `code`) -> speakable words. */
export function toSpeech(text: string): string {
  const parts = text.split(/(\$[^$]+\$|`[^`]+`)/g);
  const spoken = parts.map((p) => {
    if (p.startsWith('$') && p.endsWith('$') && p.length > 2) return ` ${speakLatex(p.slice(1, -1))} `;
    if (p.startsWith('`') && p.endsWith('`') && p.length > 2) return ` ${speakPlain(p.slice(1, -1))} `;
    return speakPlain(p);
  });
  return spoken.join(' ').replace(/\s+([,.?!;:])/g, '$1').replace(/\s+/g, ' ').trim();
}

export type NarrationStyle = 'hinglish' | 'marathi' | 'tamil' | 'english';

export const NARRATION_LABELS: Record<NarrationStyle, string> = {
  hinglish: 'Hinglish',
  marathi: 'Marathi-Eng',
  tamil: 'Tamil-Eng',
  english: 'English',
};

/** Spoken frame words per narration style (the STEM content itself stays in English). */
export const NARRATION: Record<
  NarrationStyle,
  {
    /** Sarvam / Neural target language and browser voice preference, best first. */
    sarvamLang: 'hi-IN' | 'mr-IN' | 'ta-IN' | 'en-IN';
    browserLangs: string[];
    question: (n: number) => string;
    option: (letter: string) => string;
    correct: string;
    wrong: (letter: string) => string;
    listening: string;
    skipped: string;
  }
> = {
  hinglish: {
    sarvamLang: 'hi-IN',
    browserLangs: ['en-IN', 'hi-IN', 'en-GB', 'en-US'],
    question: (n) => `Sawaal ${n}.`,
    option: (l) => `Option ${l}:`,
    correct: 'Sahi jawab! Correct!',
    wrong: (l) => `Galat. Sahi jawab hai option ${l}.`,
    listening: 'Boliye, kaunsa option?',
    skipped: 'Chalo, agla sawaal.',
  },
  marathi: {
    sarvamLang: 'mr-IN',
    browserLangs: ['mr-IN', 'en-IN', 'hi-IN', 'en-US'],
    question: (n) => `Prashna ${n}.`,
    option: (l) => `Option ${l}:`,
    correct: 'Barobar uttar! Correct!',
    wrong: (l) => `Chukla. Barobar uttar aahe option ${l}.`,
    listening: 'Sanga, kuthla option?',
    skipped: 'Chala, pudhcha prashna.',
  },
  tamil: {
    sarvamLang: 'ta-IN',
    browserLangs: ['ta-IN', 'en-IN', 'en-US'],
    question: (n) => `Kelvi ${n}.`,
    option: (l) => `Option ${l}:`,
    correct: 'Sariyana badhil! Correct!',
    wrong: (l) => `Thavaru. Sariyana badhil option ${l}.`,
    listening: 'Sollunga, endha option?',
    skipped: 'Adutha kelvikku pogalam.',
  },
  english: {
    sarvamLang: 'en-IN',
    browserLangs: ['en-IN', 'en-GB', 'en-US'],
    question: (n) => `Question ${n}.`,
    option: (l) => `Option ${l}:`,
    correct: 'Correct!',
    wrong: (l) => `Not quite. The right answer is option ${l}.`,
    listening: 'Which option?',
    skipped: 'Skipping to the next question.',
  },
};
