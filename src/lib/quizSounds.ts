/**
 * Voice Quiz micro-sounds, synthesised with Web Audio (no audio files). The quiz owns its own
 * AudioContext, separate from Live Studio's, and closes it when the quiz unmounts.
 */

const MUTE_KEY = 'vanistem.voiceQuiz.sfxMuted';

let ctx: AudioContext | null = null;
let muted = readMuted();

function readMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function isQuizSoundMuted(): boolean {
  return muted;
}

export function setQuizSoundMuted(value: boolean): void {
  muted = value;
  try {
    window.localStorage.setItem(MUTE_KEY, value ? '1' : '0');
  } catch {
    /* storage disabled */
  }
}

function audio(): AudioContext | null {
  if (muted) return null;
  if (!ctx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** One enveloped tone. `glideTo` bends the pitch (used for the mic pop). */
function tone(
  c: AudioContext,
  { freq, start, dur, type = 'sine', gain = 0.16, glideTo }: { freq: number; start: number; dur: number; type?: OscillatorType; gain?: number; glideTo?: number },
) {
  const t0 = c.currentTime + start;
  const osc = c.createOscillator();
  const amp = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t0 + dur);
  amp.gain.setValueAtTime(0.0001, t0);
  amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

/** Warm ascending two-tone chime (E5 -> B5, with a soft octave shimmer). */
export function playCorrect(): void {
  const c = audio();
  if (!c) return;
  tone(c, { freq: 659.25, start: 0, dur: 0.16, type: 'triangle', gain: 0.18 });
  tone(c, { freq: 987.77, start: 0.11, dur: 0.32, type: 'triangle', gain: 0.18 });
  tone(c, { freq: 1975.5, start: 0.11, dur: 0.22, type: 'sine', gain: 0.03 });
}

/** Soft low double-tap. */
export function playWrong(): void {
  const c = audio();
  if (!c) return;
  tone(c, { freq: 220, start: 0, dur: 0.11, type: 'sine', gain: 0.2 });
  tone(c, { freq: 185, start: 0.15, dur: 0.16, type: 'sine', gain: 0.18 });
}

/** Subtle mic-open pop. */
export function playMicOpen(): void {
  const c = audio();
  if (!c) return;
  tone(c, { freq: 520, glideTo: 880, start: 0, dur: 0.07, type: 'sine', gain: 0.09 });
}

/** Light tick when a spoken answer is matched and locked. */
export function playLock(): void {
  const c = audio();
  if (!c) return;
  tone(c, { freq: 1320, start: 0, dur: 0.05, type: 'triangle', gain: 0.07 });
}

/** Release the quiz's AudioContext (called when the Voice Quiz unmounts). */
export function disposeQuizSounds(): void {
  const c = ctx;
  ctx = null;
  if (c && c.state !== 'closed') void c.close();
}
