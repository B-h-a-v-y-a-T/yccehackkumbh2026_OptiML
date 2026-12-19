import { useCallback, useEffect, useRef, useState } from 'react';
import { NARRATION, type NarrationStyle } from '../lib/speechNormalizer';
import { echoSimilarity } from '../lib/voiceAnswerMatcher';

/**
 * Voice Quiz audio controller: speaks question/option parts in sequence and listens for answers.
 *
 * TTS, best first:
 *   1. Sarvam via `POST /api/voice-test/tts` (when the backend reports a key), cached as blob URLs
 *      keyed `${id}_${speed}_${lang}`, so a replay starts with no network wait;
 *   2. the browser's speechSynthesis, picking the best hi-IN / mr-IN / en-IN voice.
 * STT, best first:
 *   1. browser SpeechRecognition (streams interim words, so speaking can barge in mid-sentence);
 *   2. Sarvam via `POST /api/voice-test/stt` when the browser has none: hands-free and real
 *      time. The mic stays open (also while the quiz reads aloud), a local energy VAD cuts each
 *      answer the moment the student stops talking, and only that short WAV clip is uploaded.
 *
 * Nothing here touches Live Studio's WebRTC session: separate <audio> element, recognizer and
 * mic stream, all released on unmount.
 */

export type TtsTier = 'sarvam' | 'browser' | 'none';
export type SttTier = 'browser' | 'sarvam' | 'none';

export interface SpeechPart {
  /** UI key of what is being read: 'question', 'option-0'..'option-3', 'feedback'. */
  key: string;
  /** Already-normalised words to speak. */
  text: string;
  /** Stable id for the TTS cache, e.g. `${questionId}_option-2`. */
  cacheId: string;
  /** Silence after this part, in ms. */
  pauseAfterMs?: number;
}

export interface TranscriptEvent {
  text: string;
  isFinal: boolean;
}

interface Options {
  style: NarrationStyle;
  /** Gets every non-echo transcript (interim and final). */
  onTranscript: (ev: TranscriptEvent) => void;
}

const BASE = (
  ((import.meta.env.VITE_BOT_URL as string | undefined) ?? (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '') as string
).replace(/\/+$/, '');
const VOICE_API = `${BASE}/api/voice-test`;
const SLOW_RATE = 0.72;
const ECHO_THRESHOLD = 0.6;
const SEG_MAX_MS = 7000; // longest single answer clip
const SEG_END_SILENCE_MS = 650; // silence that ends an answer
const SEG_MIN_SPEECH_MS = 220; // shorter blips (clicks, coughs) are ignored
const SEG_PREROLL_MS = 300; // audio kept from just before speech onset

/** 16 kHz mono 16-bit WAV from float samples at `rate`. */
function encodeWav(chunks: Float32Array[], rate: number): Blob {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const ratio = rate / 16000;
  const outLen = Math.floor(total / ratio);
  const flat = new Float32Array(total);
  let off = 0;
  for (const c of chunks) {
    flat.set(c, off);
    off += c.length;
  }
  const buf = new ArrayBuffer(44 + outLen * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  w(0, 'RIFF');
  v.setUint32(4, 36 + outLen * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true);
  v.setUint32(28, 32000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, 'data');
  v.setUint32(40, outLen * 2, true);
  for (let i = 0; i < outLen; i++) {
    const s = Math.max(-1, Math.min(1, flat[Math.floor(i * ratio)]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

type RecognitionCtor = new () => SpeechRecognitionLike;
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onaudiostart: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

function recognitionCtor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/** Best installed voice for the narration style ("Google" / "Natural" voices sound best). */
function pickVoice(langs: string[]): SpeechSynthesisVoice | null {
  if (!('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  for (const lang of langs) {
    const matches = voices.filter((v) => v.lang.replace('_', '-').toLowerCase() === lang.toLowerCase());
    if (matches.length) {
      return matches.find((v) => /google|natural|neural|online/i.test(v.name)) ?? matches[0];
    }
  }
  const prefix = langs[0]?.slice(0, 2);
  return voices.find((v) => v.lang.toLowerCase().startsWith(prefix ?? 'en')) ?? null;
}

/** Remembered when browser recognition proved unusable here, so the next quiz starts on Sarvam. */
const STT_PREF_KEY = 'vanistem.voiceQuiz.stt';
function rememberedSarvam(): boolean {
  try {
    return window.localStorage.getItem(STT_PREF_KEY) === 'sarvam';
  } catch {
    return false;
  }
}
function initialSttTier(): SttTier {
  // Tentative: confirmed (or undone) once /status says whether the backend has STT.
  if (rememberedSarvam() && 'MediaRecorder' in window) return 'sarvam';
  return recognitionCtor() ? 'browser' : 'none';
}

export function useVoiceTestEngine({ style, onTranscript }: Options) {
  const [ttsTier, setTtsTier] = useState<TtsTier>('speechSynthesis' in window ? 'browser' : 'none');
  const [sttTier, setSttTier] = useState<SttTier>(initialSttTier);
  const [speaking, setSpeaking] = useState(false);
  const [activePart, setActivePart] = useState<string | null>(null);
  const [speakingRate, setSpeakingRate] = useState<number | null>(null);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  /** The recognizer is receiving speech right now (drives the "Hearing you…" label). */
  const [hearing, setHearing] = useState(false);
  /** Backend STT is available: used if browser recognition turns out not to work here. */
  const backendSttRef = useRef(false);
  const sttTierRef = useRef<SttTier>(initialSttTier());
  /** Set once startSarvamRecording exists: lets the browser-failure path switch over live. */
  const startSarvamRef = useRef<(() => Promise<void>) | null>(null);
  const micGranted = useRef(false);
  const failures = useRef({ network: 0, quickEnds: 0, startedAt: 0, gotResult: false });

  const styleRef = useRef(style);
  styleRef.current = style;
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  const ttsTierRef = useRef(ttsTier);
  ttsTierRef.current = ttsTier;

  const genRef = useRef(0); // bumps on every cancel: stale sequences stop at their next await
  const speakingTextRef = useRef(''); // what we are saying right now (echo filter)
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const blobCache = useRef(new Map<string, string>());
  const inflight = useRef(new Map<string, Promise<string | null>>());
  const sarvamFailures = useRef(0);
  const finishCurrent = useRef<(() => void) | null>(null);
  const statusPromiseRef = useRef<Promise<void> | null>(null);

  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const wantListening = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  /** Hands-free Sarvam listener: AudioContext + processor, torn down by stopRecorder. */
  const vadRef = useRef<{ ctx: AudioContext; proc: ScriptProcessorNode; src: MediaStreamAudioSourceNode; flush: () => void } | null>(null);
  const unmounted = useRef(false);

  // ── tier detection: awaitable so Question 1 never races ahead onto robotic browser speech ──
  useEffect(() => {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 2500);
    statusPromiseRef.current = fetch(`${VOICE_API}/status`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((s: { tts?: boolean; stt?: boolean } | null) => {
        const tier: TtsTier = s?.tts ? 'sarvam' : 'speechSynthesis' in window ? 'browser' : 'none';
        ttsTierRef.current = tier;
        setTtsTier(tier);
        backendSttRef.current = !!s?.stt && 'MediaRecorder' in window;
        if (sttTierRef.current === 'sarvam' && !backendSttRef.current) {
          // remembered preference, but this backend has no STT: back to the browser
          const st: SttTier = recognitionCtor() ? 'browser' : 'none';
          sttTierRef.current = st;
          setSttTier(st);
        } else if (!recognitionCtor()) {
          const st: SttTier = backendSttRef.current ? 'sarvam' : 'none';
          sttTierRef.current = st;
          setSttTier(st);
        }
      })
      .catch(() => {
        const tier: TtsTier = 'speechSynthesis' in window ? 'browser' : 'none';
        ttsTierRef.current = tier;
        setTtsTier(tier);
      })
      .finally(() => window.clearTimeout(timer));
    // Chrome loads voices lazily
    if ('speechSynthesis' in window) window.speechSynthesis.getVoices();
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, []);

  // ── TTS ────────────────────────────────────────────────────────────────────

  const fetchSarvam = useCallback((part: SpeechPart, rate: number): Promise<string | null> => {
    const lang = NARRATION[styleRef.current].sarvamLang;
    const key = `${part.cacheId}_${rate}_${lang}`;
    const hit = blobCache.current.get(key);
    if (hit) return Promise.resolve(hit);
    const pending = inflight.current.get(key);
    if (pending) return pending;
    const p = fetch(`${VOICE_API}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: part.text, lang, pace: rate }),
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(`tts ${r.status}`);
        const url = URL.createObjectURL(await r.blob());
        blobCache.current.set(key, url);
        sarvamFailures.current = 0;
        return url;
      })
      .catch(() => {
        // two failures in a row: stop asking the backend for this quiz
        sarvamFailures.current += 1;
        if (sarvamFailures.current >= 2) setTtsTier('speechSynthesis' in window ? 'browser' : 'none');
        return null;
      })
      .finally(() => inflight.current.delete(key));
    inflight.current.set(key, p);
    return p;
  }, []);

  const playUrl = useCallback((url: string): Promise<void> => {
    return new Promise((resolve) => {
      const el = audioElRef.current ?? new Audio();
      audioElRef.current = el;
      const done = () => {
        el.onended = null;
        el.onerror = null;
        finishCurrent.current = null;
        resolve();
      };
      finishCurrent.current = done;
      el.onended = done;
      el.onerror = done;
      el.src = url;
      el.currentTime = 0;
      void el.play().catch(done);
    });
  }, []);

  const browserSpeak = useCallback((text: string, rate: number): Promise<void> => {
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window)) return resolve();
      const u = new SpeechSynthesisUtterance(text);
      const langs = NARRATION[styleRef.current].browserLangs;
      const voice = pickVoice(langs);
      if (voice) u.voice = voice;
      u.lang = voice?.lang ?? langs[0];
      u.rate = rate;
      const done = () => {
        finishCurrent.current = null;
        resolve();
      };
      finishCurrent.current = done;
      u.onend = done;
      u.onerror = done; // includes "interrupted" from cancel()
      window.speechSynthesis.speak(u);
    });
  }, []);

  const speakOne = useCallback(
    async (part: SpeechPart, rate: number) => {
      speakingTextRef.current = part.text;
      if (ttsTierRef.current === 'sarvam') {
        const url = await fetchSarvam(part, rate);
        if (url) return playUrl(url);
      }
      if (ttsTierRef.current !== 'none' || 'speechSynthesis' in window) return browserSpeak(part.text, rate);
    },
    [browserSpeak, fetchSarvam, playUrl],
  );

  const stopSpeaking = useCallback(() => {
    genRef.current += 1;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    const el = audioElRef.current;
    if (el && !el.paused) el.pause();
    finishCurrent.current?.();
    speakingTextRef.current = '';
    setSpeaking(false);
    setActivePart(null);
    setSpeakingRate(null);
  }, []);

  /**
   * Speak parts in order. Resolves true when all were spoken, false if cancelled (barge-in,
   * a new speak call, or unmount). `onPart` fires as each part starts.
   */
  const speak = useCallback(
    async (parts: SpeechPart[], opts: { rate?: number; onPart?: (key: string) => void } = {}): Promise<boolean> => {
      stopSpeaking();
      const gen = genRef.current;
      const rate = opts.rate ?? 1;
      if (!parts.length) return true;
      setSpeaking(true);
      setSpeakingRate(rate);
      // Wait for /status detection so Question 1 uses the neural backend voice instead of browser fallback.
      if (statusPromiseRef.current) {
        await statusPromiseRef.current;
        if (gen !== genRef.current) return false;
      }
      // warm the cache for the rest of the sequence while the first part plays
      if (ttsTierRef.current === 'sarvam') parts.slice(1).forEach((p) => void fetchSarvam(p, rate));
      for (const part of parts) {
        if (gen !== genRef.current) return false;
        setActivePart(part.key);
        opts.onPart?.(part.key);
        await speakOne(part, rate);
        if (gen !== genRef.current) return false;
        if (part.pauseAfterMs) await sleep(part.pauseAfterMs);
      }
      if (gen !== genRef.current) return false;
      speakingTextRef.current = '';
      setSpeaking(false);
      setActivePart(null);
      setSpeakingRate(null);
      return true;
    },
    [fetchSarvam, speakOne, stopSpeaking],
  );

  /** Fetch Sarvam audio ahead of time (no-op on browser speech). */
  const prefetch = useCallback(
    (parts: SpeechPart[], rate = 1) => {
      if (ttsTierRef.current === 'sarvam') parts.forEach((p) => void fetchSarvam(p, rate));
    },
    [fetchSarvam],
  );

  // ── STT ────────────────────────────────────────────────────────────────────

  /** Our own TTS heard through the speakers is dropped; anything else while speaking = barge-in. */
  const deliver = useCallback(
    (text: string, isFinal: boolean) => {
      const clean = text.trim();
      if (!clean) return;
      if (speakingTextRef.current) {
        if (echoSimilarity(clean, speakingTextRef.current) >= ECHO_THRESHOLD) return;
        stopSpeaking(); // the student talked over the quiz
      }
      setInterim(isFinal ? '' : clean);
      onTranscriptRef.current({ text: clean, isFinal });
    },
    [stopSpeaking],
  );

  const stopRecorder = useCallback(() => {
    const vad = vadRef.current;
    vadRef.current = null;
    if (vad) {
      vad.flush(); // an answer in progress is still transcribed
      vad.proc.disconnect();
      vad.src.disconnect();
      void vad.ctx.close().catch(() => undefined);
    }
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') rec.stop();
    recorderRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  /** Give up on browser recognition: switch to Sarvam STT if the backend has it, else explain. */
  const browserRecognitionUnusable = useCallback((why: string) => {
    const wasListening = wantListening.current;
    setHearing(false);
    setInterim('');
    if (backendSttRef.current) {
      // Switch to Sarvam silently and keep listening: no tap needed, no error shown.
      sttTierRef.current = 'sarvam';
      setSttTier('sarvam');
      setMicError(null);
      try {
        window.localStorage.setItem(STT_PREF_KEY, 'sarvam');
      } catch {
        /* private mode: just not remembered */
      }
      console.info(`[voice quiz] ${why} Using server speech recognition.`);
      const dead = recRef.current;
      recRef.current = null;
      try {
        dead?.abort();
      } catch {
        /* already stopped */
      }
      if (wasListening && !unmounted.current && startSarvamRef.current) {
        wantListening.current = true;
        setListening(true);
        void startSarvamRef.current();
      } else {
        wantListening.current = false;
        setListening(false);
      }
    } else {
      wantListening.current = false;
      setListening(false);
      setMicError(`${why} Use Chrome or Edge, or tap an option / press 1-4.`);
    }
  }, []);

  const startBrowserRecognition = useCallback(
    (lang = 'en-IN'): boolean => {
      const Ctor = recognitionCtor();
      if (!Ctor) return false;
      const rec = new Ctor();
      // Indian-English recognition copes best with romanised Hinglish / Marathi-English answers;
      // the matcher also reads Devanagari if a browser returns it.
      rec.lang = lang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      const f = failures.current;
      f.startedAt = Date.now();
      f.gotResult = false;
      rec.onaudiostart = () => setMicError(null);
      rec.onspeechstart = () => setHearing(true);
      rec.onspeechend = () => setHearing(false);
      rec.onresult = (ev) => {
        f.gotResult = true;
        f.network = 0;
        f.quickEnds = 0;
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          deliver(r[0].transcript, r.isFinal);
        }
      };
      rec.onerror = (ev) => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          // Chrome reports a blocked mic, and also a speech service it may not use, this way
          wantListening.current = false;
          setListening(false);
          setMicError(
            micGranted.current
              ? 'This browser does not allow speech recognition here.'
              : 'Microphone blocked: allow it in the address bar, or tap an option.',
          );
          if (micGranted.current) browserRecognitionUnusable('This browser does not allow speech recognition here.');
        } else if (ev.error === 'audio-capture') {
          wantListening.current = false;
          setListening(false);
          setMicError('No microphone found: plug one in, or tap an option.');
        } else if (ev.error === 'network') {
          // Brave, embedded browsers and offline Chrome cannot reach the recognition service
          f.network += 1;
          if (f.network >= 2) browserRecognitionUnusable('Speech recognition cannot reach its online service in this browser.');
        } else if (ev.error === 'language-not-supported' && lang !== 'en-US') {
          rec.onend = null;
          recRef.current = null;
          startBrowserRecognition('en-US');
        }
        // 'no-speech' / 'aborted': onend restarts while we still want to listen
      };
      rec.onend = () => {
        if (recRef.current === rec) recRef.current = null;
        if (sttTierRef.current !== 'browser') return; // switched to Sarvam: never restart this
        setHearing(false);
        if (!wantListening.current || unmounted.current) {
          setListening(false);
          setInterim('');
          return;
        }
        // Chrome ends continuous recognition after a silence: restart, but not in a tight loop
        f.quickEnds = !f.gotResult && Date.now() - f.startedAt < 1500 ? f.quickEnds + 1 : 0;
        if (f.quickEnds >= 5) {
          browserRecognitionUnusable('Speech recognition keeps stopping immediately in this browser.');
          return;
        }
        window.setTimeout(() => {
          if (wantListening.current && !recRef.current && !unmounted.current && sttTierRef.current === 'browser')
            startBrowserRecognition(lang);
        }, 150 + f.quickEnds * 250);
      };
      try {
        rec.start();
        recRef.current = rec;
        return true;
      } catch {
        return false;
      }
    },
    [browserRecognitionUnusable, deliver],
  );

  /** Ask for the mic once up front: gives a real permission prompt and a precise error. */
  const ensureMic = useCallback(async (): Promise<boolean> => {
    if (micGranted.current) return true;
    if (!navigator.mediaDevices?.getUserMedia) return true; // let the recognizer try
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      micGranted.current = true;
      return true;
    } catch (e) {
      const name = (e as { name?: string }).name;
      setMicError(
        name === 'NotFoundError'
          ? 'No microphone found: plug one in, or tap an option.'
          : name === 'NotReadableError'
            ? 'The microphone is busy in another app: close it, or tap an option.'
            : 'Microphone blocked: allow it in the address bar (or system settings), then tap the mic.',
      );
      return false;
    }
  }, []);

  const transcribeClip = useCallback(
    async (blob: Blob) => {
      setInterim('…');
      try {
        const r = await fetch(`${VOICE_API}/stt`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: blob });
        const data = r.ok ? ((await r.json()) as { transcript?: string }) : null;
        setInterim('');
        if (data?.transcript && !unmounted.current) deliver(data.transcript, true);
      } catch {
        setInterim('');
        setMicError('Could not transcribe that: say it again, or tap an option.');
      }
    },
    [deliver],
  );

  /** Hands-free: open mic + local energy VAD; each spoken answer is uploaded as soon as it ends. */
  const startSarvamRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!wantListening.current || unmounted.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const src = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(1024, 1, 1);
      const rate = ctx.sampleRate;
      const blockMs = (1024 / rate) * 1000;
      const preroll: Float32Array[] = [];
      const prerollMax = Math.ceil(SEG_PREROLL_MS / blockMs);
      let seg: Float32Array[] = [];
      let inSpeech = false;
      let speechMs = 0;
      let silenceMs = 0;
      let floor = 0.004;

      const finish = () => {
        const clip = seg;
        const voiced = speechMs;
        seg = [];
        inSpeech = false;
        speechMs = 0;
        silenceMs = 0;
        setHearing(false);
        if (voiced >= SEG_MIN_SPEECH_MS && clip.length) void transcribeClip(encodeWav(clip, rate));
      };

      proc.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        const block = new Float32Array(input);
        let sum = 0;
        for (let i = 0; i < block.length; i++) sum += block[i] * block[i];
        const level = Math.sqrt(sum / block.length);
        // While the quiz is talking, demand a clearly louder voice (echo-cancel residue).
        const thr = Math.max(0.012, floor * 3.2) * (speakingTextRef.current ? 1.8 : 1);
        const loud = level >= thr;
        if (!inSpeech) {
          floor = floor * 0.97 + Math.min(level, 0.05) * 0.03;
          preroll.push(block);
          if (preroll.length > prerollMax) preroll.shift();
          if (loud) {
            inSpeech = true;
            seg = preroll.splice(0);
            speechMs = blockMs;
            silenceMs = 0;
            setHearing(true);
          }
          return;
        }
        seg.push(block);
        if (loud) {
          speechMs += blockMs;
          silenceMs = 0;
        } else {
          silenceMs += blockMs;
        }
        if (silenceMs >= SEG_END_SILENCE_MS || seg.length * blockMs >= SEG_MAX_MS) finish();
      };
      src.connect(proc);
      proc.connect(ctx.destination); // required for onaudioprocess to fire; output stays silent
      vadRef.current = { ctx, proc, src, flush: () => inSpeech && finish() };
    } catch {
      wantListening.current = false;
      setListening(false);
      setMicError('Microphone blocked: tap an option instead, or allow the mic.');
    }
  }, [transcribeClip]);
  startSarvamRef.current = startSarvamRecording;

  const startListening = useCallback((): boolean => {
    // already running (a dead recognizer that is still "wanted" is restarted below)
    if (wantListening.current && (recRef.current || recorderRef.current || vadRef.current)) return true;
    setMicError(null);
    const tier = sttTierRef.current;
    if (tier === 'none') {
      setMicError('Voice answers are not supported in this browser: use Chrome or Edge, or tap an option / press 1-4.');
      return false;
    }
    wantListening.current = true;
    setListening(true);
    failures.current = { network: 0, quickEnds: 0, startedAt: 0, gotResult: false };
    void (async () => {
      if (!(await ensureMic())) {
        wantListening.current = false;
        setListening(false);
        return;
      }
      if (!wantListening.current || unmounted.current) return;
      if (tier === 'browser') {
        if (!startBrowserRecognition()) {
          wantListening.current = false;
          setListening(false);
          setMicError('Could not start speech recognition: tap the mic again, or tap an option.');
        }
        return;
      }
      // hands-free: keeps listening while the quiz reads (talking over it = barge-in)
      void startSarvamRecording();
    })();
    return true;
  }, [ensureMic, startBrowserRecognition, startSarvamRecording]);

  const stopListening = useCallback(() => {
    wantListening.current = false;
    const rec = recRef.current;
    recRef.current = null;
    if (rec) {
      try {
        rec.abort();
      } catch {
        /* already stopped */
      }
    }
    // Sarvam tier: stopping uploads an answer still in progress
    if (recorderRef.current || vadRef.current) stopRecorder();
    setListening(false);
    setHearing(false);
    setInterim('');
  }, [stopRecorder]);

  // ── teardown: no audio, recognizer or mic survives the quiz ──
  useEffect(() => {
    unmounted.current = false;
    const cache = blobCache.current;
    return () => {
      unmounted.current = true;
      wantListening.current = false;
      genRef.current += 1;
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      audioElRef.current?.pause();
      audioElRef.current = null;
      try {
        recRef.current?.abort();
      } catch {
        /* noop */
      }
      recRef.current = null;
      const vad = vadRef.current;
      vadRef.current = null;
      if (vad) {
        vad.proc.onaudioprocess = null;
        vad.proc.disconnect();
        vad.src.disconnect();
        void vad.ctx.close().catch(() => undefined);
      }
      const rec = recorderRef.current;
      if (rec && rec.state !== 'inactive') {
        rec.onstop = null;
        rec.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, []);

  return {
    ttsTier,
    sttTier,
    speaking,
    activePart,
    speakingRate,
    listening,
    hearing,
    interim,
    micError,
    speak,
    prefetch,
    stopSpeaking,
    startListening,
    stopListening,
    clearMicError: () => setMicError(null),
    SLOW_RATE,
  };
}

export type VoiceTestEngine = ReturnType<typeof useVoiceTestEngine>;
