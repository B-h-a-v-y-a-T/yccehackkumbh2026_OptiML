/**
 * Voice Lock client helpers: mic capture → 16 kHz mono int16 PCM → base64, and
 * the voice_full `/api/voiceprint/*` endpoints.
 *
 * Privacy: clips live only in JS memory until they are POSTed to the local
 * backend, which turns them into one speaker vector in RAM and drops the audio.
 * The returned token is kept in React state only (never localStorage).
 */

const BOT_URL = ((import.meta.env.VITE_BOT_URL as string | undefined) ?? '').replace(/\/$/, '');

/** Same mic processing as the live call, so the enrolled voice matches what the server hears. */
const CAPTURE_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: 1,
};

export interface EnrollResult {
  token: string;
  enrolled: boolean;
  clips_used: number;
  self_similarity: number;
  dim: number;
  warning?: string;
}

export interface TestResult {
  score: number;
  threshold: number;
  matched: boolean;
}

async function postJSON<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${BOT_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as { detail?: string }).detail || `HTTP ${r.status}`);
  return data as T;
}

export async function voiceprintStatus(): Promise<{ available: boolean; threshold: number } | null> {
  try {
    const r = await fetch(`${BOT_URL}/api/voiceprint/status`);
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

export function enrollVoiceprint(consent: boolean, clips: string[]): Promise<EnrollResult> {
  // The server rejects anything but an explicit `consent: true` (HTTP 400).
  return postJSON('/api/voiceprint/enroll', { consent: consent === true, sample_rate: 16000, clips_pcm16_b64: clips });
}

export function testVoiceprint(token: string, clip: string): Promise<TestResult> {
  return postJSON('/api/voiceprint/test', { token, sample_rate: 16000, clip_pcm16_b64: clip });
}

export function clearVoiceprint(token: string): Promise<{ cleared: boolean }> {
  return postJSON('/api/voiceprint/clear', { token });
}

/** Record `seconds` of mic audio; `onLevel` gets a 0..1 RMS level while recording. */
export async function captureClip(seconds: number, onLevel?: (level: number) => void, deviceId?: string): Promise<string> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { ...CAPTURE_CONSTRAINTS, ...(deviceId && deviceId !== 'default' ? { deviceId: { exact: deviceId } } : {}) },
  });
  const ctx = new AudioContext();
  const chunks: Float32Array[] = [];
  try {
    const src = ctx.createMediaStreamSource(stream);
    // ScriptProcessor is deprecated but universally available and fine for a 3 s clip.
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const sink = ctx.createGain();
    sink.gain.value = 0;
    proc.onaudioprocess = (e) => {
      const x = e.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(x));
      if (onLevel) {
        let s = 0;
        for (let i = 0; i < x.length; i++) s += x[i] * x[i];
        onLevel(Math.min(1, Math.sqrt(s / x.length) * 6));
      }
    };
    src.connect(proc);
    proc.connect(sink);
    sink.connect(ctx.destination);
    await ctx.resume();
    await new Promise((r) => window.setTimeout(r, seconds * 1000));
    proc.disconnect();
    src.disconnect();
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    onLevel?.(0);
  }
  const rate = ctx.sampleRate;
  await ctx.close().catch(() => undefined);
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const all = new Float32Array(total);
  let o = 0;
  for (const c of chunks) {
    all.set(c, o);
    o += c.length;
  }
  return toPcm16Base64(resampleTo16k(all, rate));
}

export function resampleTo16k(x: Float32Array, rate: number): Float32Array {
  if (rate === 16000) return x;
  const ratio = rate / 16000;
  const n = Math.floor(x.length / ratio);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // Box-filter average: cheap anti-aliasing, plenty for speech.
    const a = Math.floor(i * ratio);
    const b = Math.min(x.length, Math.floor((i + 1) * ratio));
    let s = 0;
    for (let j = a; j < b; j++) s += x[j];
    out[i] = s / Math.max(1, b - a);
  }
  return out;
}

export function toPcm16Base64(f32: Float32Array): string {
  const buf = new Int16Array(f32.length);
  for (let i = 0; i < f32.length; i++) buf[i] = Math.max(-1, Math.min(1, f32[i])) * 0x7fff;
  const bytes = new Uint8Array(buf.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
