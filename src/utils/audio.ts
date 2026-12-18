import type { AudioMetrics } from '../types/voice';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Generates a realistic multi-band speech cadence envelope at time `t` (seconds),
 * with natural syllable pulses (~3.2 Hz), word phrasing (~0.55 Hz), and brief
 * inter-phrase pauses.
 */
export function demoSpeechMetrics(t: number, active = true): AudioMetrics {
  if (!active) {
    const breath = 0.03 + 0.02 * Math.sin(t * 1.3);
    return { level: breath, low: breath * 0.8, mid: breath * 0.6, high: breath * 0.4 };
  }

  const phrase = t % 8.4;
  if (phrase > 6.5) {
    const rest = 0.03 + 0.015 * Math.sin(t * 2.1);
    return { level: rest, low: rest, mid: rest * 0.7, high: rest * 0.4 };
  }

  const syllable = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * 3.15 + 0.4 * Math.sin(t * 1.7));
  const word = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * 0.58 + 1.0);
  const micro = 0.84 + 0.16 * Math.sin(t * 21.3);

  const raw = Math.pow(syllable, 1.45) * (0.45 + 0.55 * word) * micro;
  const level = clamp01(raw * 1.08);

  const low = clamp01(level * (0.75 + 0.25 * Math.sin(t * 4.2)));
  const mid = clamp01(level * (0.85 + 0.2 * Math.sin(t * 9.5 + 1.2)));
  const high = clamp01(Math.pow(syllable, 2.0) * (0.45 + 0.45 * Math.cos(t * 14.1)));

  return { level, low, mid, high };
}

/**
 * Reads an AnalyserNode into normalized overall + low/mid/high energy bands
 * using both time-domain RMS and frequency-bin averages so microphones and TTS
 * streams both drive the sphere smoothly.
 */
export function sampleAnalyserMetrics(
  analyser: AnalyserNode,
  freqBuffer: Uint8Array<ArrayBuffer>,
  timeBuffer: Float32Array<ArrayBuffer>,
  sensitivity = 1
): AudioMetrics {
  analyser.getFloatTimeDomainData(timeBuffer);
  let sumSq = 0;
  for (let i = 0; i < timeBuffer.length; i++) {
    sumSq += timeBuffer[i] * timeBuffer[i];
  }
  const rms = Math.sqrt(sumSq / Math.max(1, timeBuffer.length));
  const rawRms = Math.max(0, rms * 5.2 * sensitivity - 0.015);
  const rmsLevel = clamp01(rawRms);

  analyser.getByteFrequencyData(freqBuffer);
  const n = freqBuffer.length;
  if (n === 0) return { level: rmsLevel, low: rmsLevel, mid: rmsLevel, high: rmsLevel * 0.7 };

  const sampleRate = analyser.context?.sampleRate || 48000;
  const binHz = sampleRate / analyser.fftSize;
  const avgBand = (loHz: number, hiHz: number) => {
    const from = Math.max(0, Math.floor(loHz / binHz));
    const to = Math.max(from, Math.min(n - 1, Math.ceil(hiHz / binHz)));
    let acc = 0;
    for (let i = from; i <= to; i++) acc += freqBuffer[i];
    return acc / (to - from + 1) / 255;
  };

  const low = clamp01(Math.max(rmsLevel * 0.8, avgBand(80, 320) * 1.65 * sensitivity));
  const mid = clamp01(Math.max(rmsLevel * 0.9, avgBand(320, 2200) * 1.9 * sensitivity));
  const high = clamp01(Math.max(rmsLevel * 0.55, avgBand(2200, 6500) * 2.2 * sensitivity));
  const level = clamp01(Math.max(rmsLevel, low * 0.35 + mid * 0.5 + high * 0.15));

  return { level, low, mid, high };
}

/**
 * Extracts a logarithmic N-bin voice frequency profile (80 Hz .. 5500 Hz)
 * into `outBands` (0..1) so radial equalizer bars react directly to voice harmonics.
 */
export function sampleVoiceSpectrum(
  analyser: AnalyserNode,
  freqBuffer: Uint8Array<ArrayBuffer>,
  outBands: Float32Array,
  sensitivity = 1
): void {
  const count = outBands.length;
  const n = freqBuffer.length;
  if (n === 0 || count === 0) return;

  const sampleRate = analyser.context?.sampleRate || 48000;
  const binHz = sampleRate / analyser.fftSize;
  const loHz = 85;
  const hiHz = 5200;
  const ratio = hiHz / loHz;

  for (let b = 0; b < count; b++) {
    const f0 = loHz * Math.pow(ratio, b / count);
    const f1 = loHz * Math.pow(ratio, (b + 1) / count);
    const from = Math.max(0, Math.floor(f0 / binHz));
    const to = Math.max(from, Math.min(n - 1, Math.ceil(f1 / binHz)));
    let acc = 0;
    for (let i = from; i <= to; i++) acc += freqBuffer[i];
    const norm = acc / (to - from + 1) / 255;
    outBands[b] = clamp01(norm * 1.75 * sensitivity);
  }
}

/**
 * Connects an HTMLAudioElement (e.g., TTS playback) to a Web Audio AnalyserNode
 * so SpeakingSphere reacts directly to your voice agent's audio output.
 */
export function createElementAnalyser(audioEl: HTMLAudioElement): {
  context: AudioContext;
  analyser: AnalyserNode;
  disconnect: () => void;
} {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const context = new AudioCtx();
  const source = context.createMediaElementSource(audioEl);
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.6;

  source.connect(analyser);
  analyser.connect(context.destination);

  return {
    context,
    analyser,
    disconnect: () => {
      try {
        source.disconnect();
        analyser.disconnect();
      } catch {
        // already disconnected
      }
      void context.close();
    },
  };
}
