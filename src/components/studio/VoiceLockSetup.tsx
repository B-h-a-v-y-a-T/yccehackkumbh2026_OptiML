import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Fingerprint, Globe, Lock, Mic, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { VoiceLockInfo } from '../../hooks/useMockVoiceSession';
import { CONSENT_NOTICE, ENROLL_PROMPTS } from '../../data/voiceConsent';
import type { ConsentLang } from '../../data/voiceConsent';
import { captureClip } from '../../lib/voiceprint';
import { cn } from '../../lib/cn';

interface Props {
  open: boolean;
  voiceLock: VoiceLockInfo;
  micId?: string;
  onClose: () => void;
}

const CLIP_SECONDS = 3.2;
const TEST_SECONDS = 2;

type ClipState = { status: 'idle' | 'countdown' | 'recording' | 'ready'; count?: number; progress?: number };

/**
 * First-launch Voice Lock setup (skippable). Path A: consent → two ~3 s clips →
 * voiceprint in server RAM → optional 2 s mic test. Path B: skip → All Voices.
 */
export function VoiceLockSetup({ open, voiceLock, micId, onClose }: Props) {
  const [lang, setLang] = useState<ConsentLang>('en');
  const [consent, setConsent] = useState(false); // must start unchecked
  const [clips, setClips] = useState<Array<string | null>>([null, null]);
  const [clipState, setClipState] = useState<ClipState[]>([{ status: 'idle' }, { status: 'idle' }]);
  const [level, setLevel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ selfSimilarity: number; warning?: string } | null>(null);
  const [testOut, setTestOut] = useState<{ score: number; threshold: number; matched: boolean } | null>(null);
  const [testing, setTesting] = useState(false);
  const aliveRef = useRef(true);
  const { pauseCallMic } = voiceLock;

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // While the setup is open, the call mic is paused so sample sentences never reach the tutor.
  useEffect(() => {
    if (!open) return;
    pauseCallMic(true);
    return () => pauseCallMic(false);
  }, [open, pauseCallMic]);

  // Re-opening: show the "active" step if a voiceprint already exists, else start fresh.
  useEffect(() => {
    if (!open) return;
    setError(null);
    setTestOut(null);
    if (!voiceLock.enrolled) {
      setDone(null);
      setClips([null, null]);
      setClipState([{ status: 'idle' }, { status: 'idle' }]);
    } else if (!done && voiceLock.selfSimilarity !== null) {
      setDone({ selfSimilarity: voiceLock.selfSimilarity });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const notice = CONSENT_NOTICE[lang];
  const unavailable = voiceLock.available === false;
  const recording = clipState.some((c) => c.status === 'countdown' || c.status === 'recording') || testing;

  const setClip = (i: number, st: ClipState) => setClipState((cs) => cs.map((c, j) => (j === i ? st : c)));

  const record = async (i: number) => {
    setError(null);
    try {
      for (const n of [3, 2, 1]) {
        setClip(i, { status: 'countdown', count: n });
        await new Promise((r) => window.setTimeout(r, 600));
      }
      const t0 = performance.now();
      setClip(i, { status: 'recording', progress: 0 });
      const tick = window.setInterval(() => setClip(i, { status: 'recording', progress: Math.min(1, (performance.now() - t0) / (CLIP_SECONDS * 1000)) }), 80);
      let b64: string;
      try {
        b64 = await captureClip(CLIP_SECONDS, setLevel, micId);
      } finally {
        window.clearInterval(tick);
      }
      if (!aliveRef.current) return;
      setClips((cs) => cs.map((c, j) => (j === i ? b64 : c)));
      setClip(i, { status: 'ready' });
    } catch (e) {
      setClip(i, { status: 'idle' });
      setError(`Microphone error: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const enroll = async () => {
    if (!consent || clips.some((c) => !c)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await voiceLock.enroll(consent, clips as string[]);
      setClips([null, null]); // drop browser-side audio as well
      setClipState([{ status: 'idle' }, { status: 'idle' }]);
      setDone(res);
      setTestOut(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setTesting(true);
    setTestOut(null);
    setError(null);
    try {
      const clip = await captureClip(TEST_SECONDS, setLevel, micId);
      const r = await voiceLock.test(clip);
      if (aliveRef.current) setTestOut(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setTesting(false);
    }
  };

  const skip = () => {
    setClips([null, null]);
    voiceLock.setLocked(false);
    onClose();
  };

  const btn = 'inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="vl-setup"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-50 grid place-items-center bg-canvas/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vl-title"
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="relative max-h-[92vh] w-[min(640px,100%)] overflow-y-auto rounded-2xl border bg-panel p-6 shadow-2xl"
          >
            <button onClick={voiceLock.enrolled ? onClose : skip} aria-label="Close" className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full text-muted hover:bg-ink/5 hover:text-ink">
              <X size={15} />
            </button>

            <div className="flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-dusk/10 text-dusk dark:text-dusk-300">
                <Fingerprint size={19} />
              </div>
              <div>
                <h2 id="vl-title" className="text-[17px] font-semibold">Lock the tutor to your voice</h2>
                <p className="mt-0.5 text-[13px] text-muted">
                  Optional. In a noisy room the tutor will answer only you. You can switch to <b>All Voices</b> anytime, e.g. when handing the mic to a judge.
                </p>
              </div>
            </div>

            {unavailable && (
              <div className="mt-4 rounded-lg bg-rose/10 px-3 py-2 text-[13px] text-rose">
                Voice Lock model is not installed on the backend (run <code className="font-mono">python setup_models.py</code>). The tutor will answer all voices.
              </div>
            )}

            {!done ? (
              <>
                {/* ── Consent notice ── */}
                <div className="mt-5 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted">
                    <ShieldCheck size={13} className="text-dusk" /> {notice.title}
                  </span>
                  <div role="radiogroup" aria-label="Notice language" className="flex items-center rounded-full border p-0.5 text-[12px]">
                    {(Object.keys(CONSENT_NOTICE) as ConsentLang[]).map((l) => (
                      <button
                        key={l}
                        role="radio"
                        aria-checked={lang === l}
                        onClick={() => setLang(l)}
                        className={cn('indic rounded-full px-2.5 py-1 transition', lang === l ? 'bg-ink text-canvas' : 'text-muted hover:text-ink')}
                      >
                        {CONSENT_NOTICE[l].label}
                      </button>
                    ))}
                  </div>
                </div>
                <dl className="indic mt-2 space-y-1.5 rounded-xl border bg-canvas/60 px-4 py-3 text-[13px] leading-relaxed">
                  {notice.points.map((p) => (
                    <div key={p.k}>
                      <dt className="inline font-semibold">{p.k}: </dt>
                      <dd className="inline text-muted">{p.v}</dd>
                    </div>
                  ))}
                </dl>
                <label className="indic mt-3 flex cursor-pointer items-start gap-2.5 text-[13px]">
                  <input
                    type="checkbox"
                    checked={consent}
                    disabled={unavailable}
                    onChange={(e) => setConsent(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#485E75]"
                  />
                  <span>{notice.consent}</span>
                </label>

                {/* ── Two samples ── */}
                <div className="mt-4 space-y-2">
                  <div className="h-1.5 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10" aria-hidden>
                    <motion.div className="h-full rounded-full bg-emerald-500" animate={{ width: `${Math.round(level * 100)}%` }} transition={{ duration: 0.06 }} />
                  </div>
                  {ENROLL_PROMPTS.map((p, i) => {
                    const st = clipState[i];
                    return (
                      <div key={p.label} className="flex items-center gap-3 rounded-xl border px-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted">{p.label}</div>
                          <div className="text-[13.5px]">“{p.text}”</div>
                          {st.status === 'recording' && (
                            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10">
                              <div className="h-full bg-rose transition-[width] duration-75" style={{ width: `${(st.progress ?? 0) * 100}%` }} />
                            </div>
                          )}
                        </div>
                        <span className="w-16 text-right font-mono text-[12px] text-muted">
                          {st.status === 'countdown' ? `in ${st.count}…` : st.status === 'recording' ? <span className="text-rose">● rec</span> : st.status === 'ready' ? <span className="text-emerald-500">✔ ready</span> : ''}
                        </span>
                        <button
                          onClick={() => void record(i)}
                          disabled={!consent || unavailable || recording || busy}
                          className={cn(btn, 'border px-3 py-1.5 text-[12px] hover:border-dusk/40')}
                        >
                          <Mic size={13} /> {st.status === 'ready' ? 'Redo' : 'Record 3 s'}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {error && <p className="mt-3 text-[13px] text-rose">{error}</p>}

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
                  <button onClick={skip} className={cn(btn, 'border hover:border-dusk/40')}>
                    <Globe size={14} /> Skip — Use All Voices Mode
                  </button>
                  <button onClick={() => void enroll()} disabled={!consent || unavailable || recording || busy || clips.some((c) => !c)} className={cn(btn, 'bg-ink text-canvas')}>
                    <Fingerprint size={14} /> {busy ? 'Creating voiceprint…' : 'Create voiceprint'}
                  </button>
                </div>
              </>
            ) : (
              <>
                {/* ── Enrolled ── */}
                <div className="mt-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
                  <div className="flex items-center gap-2 font-medium text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 size={16} /> Voiceprint Active (RAM Only)
                  </div>
                  <p className="mt-1 text-[13px] text-muted">
                    Sample consistency <b className="font-mono text-ink">{done.selfSimilarity.toFixed(2)}</b>. Raw audio is already discarded; the voiceprint is erased when you delete it, end the call or close the tab.
                  </p>
                  {done.warning && <p className="mt-1 text-[13px] text-rose">{done.warning}</p>}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button onClick={() => void test()} disabled={testing} className={cn(btn, 'border hover:border-dusk/40')}>
                    <Mic size={14} /> {testing ? 'Speak now…' : `Test Mic (${TEST_SECONDS}s)`}
                  </button>
                  {testing && (
                    <div className="h-1.5 w-28 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10">
                      <motion.div className="h-full bg-emerald-500" animate={{ width: `${Math.round(level * 100)}%` }} transition={{ duration: 0.06 }} />
                    </div>
                  )}
                  {testOut && (
                    <span className="text-[13px]">
                      match <b className={cn('font-mono', testOut.matched ? 'text-emerald-500' : 'text-rose')}>{testOut.score.toFixed(2)}</b>
                      <span className="text-muted"> / threshold {testOut.threshold.toFixed(2)} → </span>
                      {testOut.matched ? 'recognised ✔' : 'not recognised ✖'}
                    </span>
                  )}
                </div>
                {error && <p className="mt-3 text-[13px] text-rose">{error}</p>}

                <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
                  <button onClick={() => setDone(null)} className={cn(btn, 'text-muted hover:text-ink')}>
                    <RotateCcw size={14} /> Re-record
                  </button>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => { voiceLock.setLocked(false); onClose(); }} className={cn(btn, 'border hover:border-dusk/40')}>
                      <Globe size={14} /> Use All Voices for now
                    </button>
                    <button onClick={() => { voiceLock.setLocked(true); onClose(); }} className={cn(btn, 'bg-ink text-canvas')}>
                      <Lock size={14} /> Start Tutoring (My Voice Only)
                    </button>
                  </div>
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
