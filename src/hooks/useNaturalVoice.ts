import { useCallback, useEffect, useRef, useState } from 'react';
import type { LearningLanguage } from '../lib/learningI18n';

const BASE = (
  ((import.meta.env.VITE_BOT_URL as string | undefined) ?? (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '') as string
).replace(/\/+$/, '');

export interface SpeechSegment {
  text: string;
  pauseAfterMs?: number;
}

function cleanForSpeech(text: string): string {
  return text
    .replace(/\$/g, '')
    .replace(/\\d?frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1 over $2')
    .replace(/\\text\{([^{}]+)\}/g, '$1')
    .replace(/\\([a-zA-Z]+)/g, ' $1 ')
    .replace(/[`*{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickBestBrowserVoice(lang: LearningLanguage): SpeechSynthesisVoice | null {
  if (!('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const exact = voices.filter((v) => v.lang.replace('_', '-').toLowerCase() === lang.toLowerCase());
  const pool = exact.length ? exact : voices.filter((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
  if (!pool.length) return null;
  return (
    pool.find((v) => /natural|neural|online|google/i.test(v.name)) ||
    pool.find((v) => !/david|zira|mark|hazel/i.test(v.name)) ||
    pool[0]
  );
}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/**
 * Plays natural human-like neural speech via `/api/learning/tts` (Edge Neural Indian voices:
 * NeerjaExpressive, Swara, Aarohi, Pallavi) with parallel prefetching across segments so
 * questions and options play seamlessly with crisp, natural pauses.
 */
export function useNaturalVoice() {
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cacheRef = useRef(new Map<string, string>());
  const inflightRef = useRef(new Map<string, Promise<string | null>>());
  const genRef = useRef(0);
  const finishPlaybackRef = useRef<(() => void) | null>(null);

  const stop = useCallback(() => {
    genRef.current += 1;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    finishPlaybackRef.current?.();
    finishPlaybackRef.current = null;
    setLoadingId(null);
    setSpeakingId(null);
  }, []);

  useEffect(() => {
    if ('speechSynthesis' in window) window.speechSynthesis.getVoices();
    return () => stop();
  }, [stop]);

  const fetchClip = useCallback((rawText: string, lang: LearningLanguage, pace: number): Promise<string | null> => {
    const text = cleanForSpeech(rawText);
    if (!text) return Promise.resolve(null);
    const key = `${lang}|${pace}|${text}`;
    const hit = cacheRef.current.get(key);
    if (hit) return Promise.resolve(hit);
    const pending = inflightRef.current.get(key);
    if (pending) return pending;

    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 9000);
    const p = fetch(`${BASE}/api/learning/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, lang, pace }),
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (!res.ok) return null;
        const url = URL.createObjectURL(await res.blob());
        cacheRef.current.set(key, url);
        return url;
      })
      .catch(() => null)
      .finally(() => {
        window.clearTimeout(timer);
        inflightRef.current.delete(key);
      });

    inflightRef.current.set(key, p);
    return p;
  }, []);

  const playBlobUrl = useCallback((url: string): Promise<boolean> => {
    return new Promise((resolve) => {
      const el = audioRef.current ?? new Audio();
      audioRef.current = el;
      const done = (ok: boolean) => {
        el.onended = null;
        el.onerror = null;
        finishPlaybackRef.current = null;
        resolve(ok);
      };
      finishPlaybackRef.current = () => done(false);
      el.onended = () => done(true);
      el.onerror = () => done(false);
      el.src = url;
      el.currentTime = 0;
      void el.play().catch(() => done(false));
    });
  }, []);

  const playBrowser = useCallback((rawText: string, lang: LearningLanguage, pace: number): Promise<void> => {
    return new Promise((resolve) => {
      const text = cleanForSpeech(rawText);
      if (!text || !('speechSynthesis' in window)) return resolve();
      const u = new SpeechSynthesisUtterance(text);
      const voice = pickBestBrowserVoice(lang);
      if (voice) u.voice = voice;
      u.lang = voice?.lang || lang;
      u.rate = pace;
      const done = () => {
        finishPlaybackRef.current = null;
        resolve();
      };
      finishPlaybackRef.current = done;
      u.onend = done;
      u.onerror = done;
      window.speechSynthesis.speak(u);
    });
  }, []);

  const speakSequence = useCallback(
    async (id: string, segments: SpeechSegment[], lang: LearningLanguage = 'en-IN', pace = 1.0) => {
      if (speakingId === id || loadingId === id) {
        stop();
        return;
      }
      stop();
      const myGen = genRef.current;
      const cleanSegments = segments.filter((s) => cleanForSpeech(s.text).length > 0);
      if (!cleanSegments.length) return;

      // Prefetch all segments in parallel so transitions between question & options have zero lag.
      setLoadingId(id);
      const clipPromises = cleanSegments.map((seg) => fetchClip(seg.text, lang, pace));
      const firstUrl = await clipPromises[0];
      if (genRef.current !== myGen) return;
      setLoadingId(null);
      setSpeakingId(id);

      for (let i = 0; i < cleanSegments.length; i++) {
        if (genRef.current !== myGen) return;
        const url = i === 0 ? firstUrl : await clipPromises[i];
        if (genRef.current !== myGen) return;

        if (url) {
          const played = await playBlobUrl(url);
          if (!played && genRef.current !== myGen) return;
        } else {
          await playBrowser(cleanSegments[i].text, lang, pace);
        }
        if (genRef.current !== myGen) return;

        const pauseMs = cleanSegments[i].pauseAfterMs ?? 0;
        if (pauseMs > 0 && i < cleanSegments.length - 1) {
          await sleep(pauseMs);
        }
      }

      if (genRef.current === myGen) {
        setSpeakingId(null);
      }
    },
    [fetchClip, loadingId, playBlobUrl, playBrowser, speakingId, stop],
  );

  const speak = useCallback(
    async (id: string, rawText: string, lang: LearningLanguage = 'en-IN', pace = 1.0) => {
      await speakSequence(id, [{ text: rawText }], lang, pace);
    },
    [speakSequence],
  );

  return { speakingId, loadingId, speak, speakSequence, stop };
}
