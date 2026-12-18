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
 *   2. Sarvam via `POST /api/voice-test/stt` (record, then upload) when the browser has none.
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
const RECORD_MAX_MS = 6000;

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

export function useVoiceTestEngine({ style, onTranscript }: Options) {
  const [ttsTier, setTtsTier] = useState<TtsTier>('speechSynthesis' in window ? 'browser' : 'none');
  const [sttTier, setSttTier] = useState<SttTier>(recognitionCtor() ? 'browser' : 'none');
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
  const sttTierRef = useRef<SttTier>(recognitionCtor() ? 'browser' : 'none');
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
        if (!recognitionCtor()) {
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
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') rec.stop();
    recorderRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  /** Give up on browser recognition: switch to Sarvam STT if the backend has it, else explain. */
  const browserRecognitionUnusable = useCallback((why: string) => {
    wantListening.current = false;
    setListening(false);
    setHearing(false);
    setInterim('');
    if (backendSttRef.current) {
      sttTierRef.current = 'sarvam';
      setSttTier('sarvam');
      setMicError(`${why} Switched to server speech recognition: tap the mic, speak, then tap again.`);
    } else {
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
        recRef.current = null;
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
          if (wantListening.current && !recRef.current && !unmounted.current) startBrowserRecognition(lang);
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

  const startSarvamRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (!wantListening.current || unmounted.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
        wantListening.current = false;
        setListening(false);
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        if (!blob.size || unmounted.current) return;
        setInterim('…');
        try {
          const r = await fetch(`${VOICE_API}/stt`, { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob });
          const data = r.ok ? ((await r.json()) as { transcript?: string }) : null;
          setInterim('');
          if (data?.transcript) deliver(data.transcript, true);
        } catch {
          setInterim('');
          setMicError('Could not transcribe that: tap an option instead.');
        }
      };
      recorderRef.current = rec;
      rec.start();
      window.setTimeout(() => recorderRef.current === rec && stopRecorder(), RECORD_MAX_MS);
    } catch {
      wantListening.current = false;
      setListening(false);
      setMicError('Microphone blocked: tap an option instead, or allow the mic.');
    }
  }, [deliver, stopRecorder]);

  const startListening = useCallback((): boolean => {
    // already running (a dead recognizer that is still "wanted" is restarted below)
    if (wantListening.current && (recRef.current || recorderRef.current)) return true;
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
      // record-then-upload cannot hear us over our own speech: stop talking first
      stopSpeaking();
      void startSarvamRecording();
    })();
    return true;
  }, [ensureMic, startBrowserRecognition, startSarvamRecording, stopSpeaking]);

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
    // Sarvam tier: stopping the recorder uploads what was said
    if (recorderRef.current) stopRecorder();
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
