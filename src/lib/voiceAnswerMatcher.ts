/**
 * Maps a spoken (English / Hinglish / Marathi-English, Latin or Devanagari) transcript to
 * a Voice Quiz action: pick an option (by letter, ordinal or by saying its content) or a
 * hands-free command (repeat, slow, read option X, read options, skip, next, check).
 */
import { toSpeech } from './speechNormalizer';

export type VoiceCommand = 'repeat' | 'slow' | 'readOption' | 'readOptions' | 'skip' | 'next' | 'check';

export type VoiceMatch =
  | { kind: 'select'; option: number; via: 'letter' | 'ordinal' | 'content'; heard: string; confidence: number }
  | { kind: 'command'; command: VoiceCommand; option?: number; heard: string }
  | { kind: 'none'; heard: string };

const LETTERS = ['A', 'B', 'C', 'D'];

/** What a recognizer may write for each spoken letter (kept to forms that are rarely real words). */
const LETTER_FORMS: string[][] = [
  ['a', 'ay', 'ae', 'ए', 'ऐ'],
  ['b', 'be', 'bee', 'bi', 'बी'],
  ['c', 'see', 'sea', 'si', 'सी'],
  ['d', 'dee', 'di', 'डी'],
];

const ORDINAL_FORMS: string[][] = [
  ['first', 'pehla', 'pahla', 'pehli', 'pahila', 'pehila', 'one', '1', '1st', 'ek', 'पहला', 'पहली', 'पहिला', 'एक'],
  ['second', 'doosra', 'dusra', 'dusri', 'doosri', 'dusara', 'two', '2', '2nd', 'do', 'don', 'दूसरा', 'दूसरी', 'दुसरा', 'दो', 'दोन'],
  ['third', 'teesra', 'tisra', 'tisri', 'teesri', 'tisara', 'three', '3', '3rd', 'teen', 'तीसरा', 'तीसरी', 'तिसरा', 'तीन'],
  ['fourth', 'chautha', 'chotha', 'chouthi', 'chauthi', 'char', 'chaar', 'four', '4', '4th', 'चौथा', 'चौथी', 'चार'],
];

/** Words before a letter/ordinal that mark it as an answer choice ("option B", "answer C"). */
const LEAD_MARKERS = new Set([
  'option', 'options', 'opt', 'answer', 'ans', 'vikalp', 'number', 'choice', 'select', 'choose',
  'ऑप्शन', 'ओप्शन', 'विकल्प', 'उत्तर', 'नंबर',
]);
/** Words after it ("B wala", "dusra option"). */
const TRAIL_MARKERS = new Set(['option', 'wala', 'wali', 'vala', 'vali', 'waala', 'wale', 'वाला', 'वाली', 'ऑप्शन']);
/** Fillers allowed between a lead marker and the letter: "answer is B", "option hai C". */
const BRIDGE = new Set(['is', 'hai', 'he', 'aahe', 'ahe', 'number', 'no']);

const STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'is', 'it', 'to', 'in', 'on', 'and', 'or', 'i', 'think', 'my', 'answer', 'option', 'its',
  'that', 'this', 'with', 'for', 'be', 'hai', 'he', 'ki', 'ka', 'ke', 'mera', 'wala', 'wali', 'vala', 'select',
  'choose', 'go', 'ahead', 'please', 'maybe', 'sir', 'madam', 'ji', 'toh', 'to', 'aahe', 'ahe', 'je',
]);

/** Each command: phrases (normalized, matched as whole-word sequences). Order = priority. */
const COMMANDS: Array<[VoiceCommand, string[]]> = [
  ['slow', ['slow', 'slowly', 'slower', 'dheere', 'dhire', 'dheere bolo', 'aaram se', 'halu', 'धीरे', 'धीरे बोलो', 'हळू']],
  ['readOptions', ['read options', 'read all options', 'read the options', 'options padho', 'saare options', 'sab options', 'all options']],
  ['repeat', ['repeat', 'again', 'phir se', 'fir se', 'firse', 'phirse', 'dobara', 'dubara', 'once more', 'punha', 'parat', 'दोबारा', 'फिर से', 'पुन्हा']],
  ['skip', ['skip', 'chhod do', 'chod do', 'chhodo', 'chodo', 'pass', 'sodun de', 'सोडून दे', 'छोड़ दो', 'छोड़ो', 'छोड़ो']],
  ['next', ['next', 'agla', 'agle', 'aage', 'continue', 'pudhe', 'pudhcha', 'आगे', 'अगला', 'पुढे']],
  ['check', ['check', 'submit', 'confirm', 'lock', 'final', 'pakka', 'पक्का']],
];

export function normalizeTranscript(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFC')
    .replace(/[“”"'’‘`.,!?;:()[\]{}।-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(s: string): string[] {
  return normalizeTranscript(s).split(' ').filter(Boolean);
}

/** Whole-word phrase test on a normalized string. */
function hasPhrase(norm: string, phrase: string): boolean {
  return ` ${norm} `.includes(` ${phrase} `);
}

function letterIndex(tok: string): number {
  return LETTER_FORMS.findIndex((forms) => forms.includes(tok));
}

function ordinalIndex(tok: string): number {
  return ORDINAL_FORMS.findIndex((forms) => forms.includes(tok));
}

/** Option referred to by letter or ordinal; strict unless the utterance is very short. */
function findChoice(toks: string[]): { option: number; via: 'letter' | 'ordinal'; confidence: number } | null {
  const short = toks.length <= 2;
  for (let i = 0; i < toks.length; i++) {
    const prev = toks[i - 1];
    const next = toks[i + 1];
    const lead =
      (prev !== undefined && LEAD_MARKERS.has(prev)) ||
      (prev !== undefined && BRIDGE.has(prev) && toks[i - 2] !== undefined && LEAD_MARKERS.has(toks[i - 2]));
    const marked = lead || (next !== undefined && TRAIL_MARKERS.has(next));
    const li = letterIndex(toks[i]);
    // "a" alone is usually the article: accept it only when marked ("option a", "a wala") or said alone.
    if (li >= 0 && (marked || (short && (toks[i] !== 'a' || toks.length === 1)))) {
      return { option: li, via: 'letter', confidence: marked ? 0.95 : 0.8 };
    }
    const oi = ordinalIndex(toks[i]);
    // bare numbers/"do"/"ek" are common words: need a marker or a one/two-word utterance
    if (oi >= 0 && (marked || short)) return { option: oi, via: 'ordinal', confidence: marked ? 0.9 : 0.75 };
  }
  return null;
}

/** Content tokens of an option in spoken form ("$8\text{ V}$" -> ["8", "volts"]). */
export function optionTokens(option: string): string[] {
  return tokens(toSpeech(option)).filter((t) => !STOPWORDS.has(t));
}

/** "A min-heap / priority queue" names one thing two ways: score each name on its own. */
function optionAlternatives(option: string): string[] {
  const alts = option.includes('$') ? [option] : option.split(/\s+\/\s+|\s+or\s+/i);
  // "A queue (FIFO)": the bracketed part is an aside, so "a queue" alone is a full match too
  const bare = option.replace(/\s*\([^)]*\)/g, '').trim();
  return [...new Set([option, bare, ...alts])].filter(Boolean);
}

const NUMBER_WORDS: Record<string, string> = {
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  ten: '10', twelve: '12', twenty: '20', hundred: '100', squared: 'squared', square: 'squared',
};

function canon(t: string): string {
  const n = NUMBER_WORDS[t] ?? t;
  return n.replace(/s$/, '').replace(/^bigo$/, 'o'); // volts->volt, amps->amp
}

/**
 * Best option by spoken content. Score = coverage of the option's tokens, lightly penalised by
 * extra words; needs a clear winner so that a vague phrase does not pick an answer.
 */
function matchContent(heard: string, options: string[]): { option: number; confidence: number } | null {
  const said = new Set(tokens(heard).filter((t) => !STOPWORDS.has(t)).map(canon));
  if (!said.size) return null;
  const scoreOne = (text: string) => {
    const want = [...new Set(optionTokens(text).map(canon))];
    if (!want.length) return 0;
    const hit = want.filter((t) => said.has(t)).length;
    const coverage = hit / want.length;
    const precision = hit / said.size;
    return coverage * 0.6 + precision * 0.4;
  };
  const scores = options.map((opt) => Math.max(...optionAlternatives(opt).map(scoreOne)));
  const ranked = scores.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s);
  const [best, second] = ranked;
  if (!best || best.s < 0.55) return null;
  if (second && best.s - second.s < 0.15) return null;
  return { option: best.i, confidence: Math.min(0.95, best.s) };
}

/**
 * @param isFinal  interim transcripts only trigger commands and clearly-marked letters
 *                 ("option B"), never content matches, so a half-heard phrase cannot answer.
 */
export function matchVoiceAnswer(transcript: string, options: string[], isFinal = true): VoiceMatch {
  const heard = transcript.trim();
  const norm = normalizeTranscript(heard);
  const toks = norm.split(' ').filter(Boolean);
  if (!toks.length) return { kind: 'none', heard };

  // "read option C" / "option C padho" / "C sunao"
  const readWord = toks.some((t) => ['read', 'padho', 'padh', 'sunao', 'bolo', 'vacha', 'वाचा', 'पढ़ो', 'सुनाओ'].includes(t));
  if (readWord) {
    if (COMMANDS[1][1].some((p) => hasPhrase(norm, p)) || (toks.includes('options') && !findChoice(toks))) {
      return { kind: 'command', command: 'readOptions', heard };
    }
    const choice = findChoice(toks.filter((t) => !['read', 'padho', 'padh', 'sunao', 'bolo', 'vacha'].includes(t)));
    if (choice) return { kind: 'command', command: 'readOption', option: choice.option, heard };
  }

  for (const [command, phrases] of COMMANDS) {
    if (command === 'readOptions') continue;
    if (phrases.some((p) => hasPhrase(norm, p))) {
      // "B, check" is an answer + confirm: let the choice win, the view confirms it.
      if (command === 'check' && findChoice(toks)) break;
      return { kind: 'command', command, heard };
    }
  }

  const choice = findChoice(toks);
  // A bare number ("four") is more likely the value in an option ("4 V") than its position.
  if (choice && choice.via === 'ordinal' && choice.confidence < 0.9 && isFinal) {
    const content = matchContent(heard, options);
    if (content) return { kind: 'select', option: content.option, via: 'content', heard, confidence: content.confidence };
  }
  if (choice && (isFinal || choice.confidence >= 0.9)) return { kind: 'select', ...choice, heard };
  if (!isFinal) return { kind: 'none', heard };

  const content = matchContent(heard, options);
  if (content) return { kind: 'select', option: content.option, via: 'content', heard, confidence: content.confidence };
  return { kind: 'none', heard };
}

/** Token overlap of what was heard with what the quiz is saying: high = our own TTS echo. */
export function echoSimilarity(heard: string, spoken: string): number {
  const h = tokens(heard);
  if (!h.length) return 0;
  const s = new Set(tokens(spoken));
  return h.filter((t) => s.has(t)).length / h.length;
}

export const optionLetter = (i: number) => LETTERS[i] ?? '?';
