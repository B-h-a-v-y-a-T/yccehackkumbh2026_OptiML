import { AnimatePresence, motion } from 'framer-motion';
import { AudioWaveform, Layers, Sparkles, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { OrbState } from '../../lib/sessionReducer';
import { VaniVoiceOrb } from '../voice/VaniVoiceOrb';
import { Katex } from '../common/Katex';
import { cn } from '../../lib/cn';
import { SectionHeading } from './SectionHeading';

function Tile({ icon: Icon, title, body, children, className }: { icon: LucideIcon; title: string; body: string; children: ReactNode; className?: string }) {
  return (
    <motion.article
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      className={cn('group relative flex flex-col overflow-hidden rounded-[26px] border border-dusk/15 bg-panel p-6 shadow-card transition duration-500 hover:-translate-y-1 hover:shadow-[0_30px_60px_-30px_rgba(35,49,64,0.45)]', className)}
    >
      <div className="relative min-h-[190px] flex-1">{children}</div>
      <div className="mt-5 flex items-start gap-3">
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-tomato/10 text-tomato"><Icon size={16} /></span>
        <div>
          <h3 className="text-[16px] font-semibold tracking-tight">{title}</h3>
          <p className="mt-1 text-[14px] leading-relaxed text-muted">{body}</p>
        </div>
      </div>
    </motion.article>
  );
}

// ── Tile 1: barge-in orb loop ────────────────────────────────────────────────
function BargeInDemo() {
  const [s, setS] = useState<OrbState>('SPEAKING');
  useEffect(() => {
    const seq: Array<[OrbState, number]> = [['SPEAKING', 2200], ['BARGE_IN', 420], ['LISTENING', 2000]];
    let i = 0;
    let id = 0;
    const next = () => {
      i = (i + 1) % seq.length;
      setS(seq[i][0]);
      id = window.setTimeout(next, seq[i][1]);
    };
    id = window.setTimeout(next, seq[0][1]);
    return () => window.clearTimeout(id);
  }, []);
  const label = { SPEAKING: 'Tutor speaking…', BARGE_IN: 'Student interrupts → 185 ms', LISTENING: 'Listening', IDLE: '' }[s];
  return (
    <div className="flex h-full items-center justify-center gap-8">
      <VaniVoiceOrb state={s} size={168} />
      <div className="hidden w-56 space-y-2 sm:block">
        {(['SPEAKING', 'BARGE_IN', 'LISTENING'] as OrbState[]).map((st) => (
          <div key={st} className={cn('flex items-center gap-2 rounded-lg px-2.5 py-1.5 font-mono text-[11px] transition', s === st ? 'bg-ink/[0.05] text-ink dark:bg-white/5' : 'text-muted/60')}>
            <span className="h-2 w-2 rounded-full" style={{ background: { SPEAKING: '#E04028', BARGE_IN: '#E0336E', LISTENING: '#485E75' }[st as 'SPEAKING'] }} />
            {st}
          </div>
        ))}
        <div className="h-4 pl-2.5 font-mono text-[11px] text-rose">{s === 'BARGE_IN' ? label : ''}</div>
      </div>
    </div>
  );
}

// ── Tile 2: floating keyterm pills ───────────────────────────────────────────
const PILLS = ['Dijkstra', 'Kirchhoff', 'Eigenvalue', 'Big-O', 'Memoization', 'Priority Queue', 'KVL', 'Laplace', 'Recursion'];
function KeytermCloud() {
  return (
    <div className="flex h-full flex-wrap content-center items-center justify-center gap-2.5 px-2">
      {PILLS.map((p, i) => (
        <motion.span
          key={p}
          animate={{ y: [0, i % 2 ? -6 : 6, 0] }}
          transition={{ duration: 3 + (i % 4) * 0.6, repeat: Infinity, ease: 'easeInOut', delay: i * 0.15 }}
          className={cn(
            'rounded-full px-3 py-1.5 font-mono text-[12px] ring-1 ring-inset',
            i < 5 ? 'bg-dusk/10 text-dusk-600 ring-dusk/25 dark:text-dusk-300' : 'bg-ink/[0.03] text-muted ring-ink/10 dark:bg-white/5',
          )}
        >
          {i < 5 && <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-dusk align-middle" />}
          {p}
        </motion.span>
      ))}
      <div className="w-full pt-1 text-center font-mono text-[11px] text-muted">boosted <b className="text-dusk-600 dark:text-dusk-300">12</b> / 50 · hot-swapped per topic</div>
    </div>
  );
}

// ── Tile 3: morphing companion ───────────────────────────────────────────────
const MODES = ['Formula', 'Code', 'Curve'] as const;
function MorphPreview() {
  const [m, setM] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setM((x) => (x + 1) % 3), 2400);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex gap-1 self-start rounded-lg bg-sunken p-1">
        {MODES.map((mode, i) => (
          <button key={mode} onClick={() => setM(i)} className={cn('relative rounded-md px-2.5 py-1 text-[12px]', m === i ? 'text-ink' : 'text-muted')}>
            {m === i && <motion.span layoutId="bento-morph" className="absolute inset-0 rounded-md bg-panel shadow-card" />}
            <span className="relative">{mode}</span>
          </button>
        ))}
      </div>
      <div className="relative flex-1 overflow-hidden rounded-xl border bg-[var(--code-bg)]">
        <AnimatePresence mode="wait">
          <motion.div
            key={m}
            initial={{ opacity: 0, y: 10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.3 }}
            className="absolute inset-0 grid place-items-center p-3"
          >
            {m === 0 && <div className="text-[1.35rem]"><Katex latex={'A\\mathbf{v} = \\htmlClass{vs-hl}{\\lambda}\\mathbf{v}'} /></div>}
            {m === 1 && (
              <pre className="w-full font-mono text-[11px] leading-[1.7]">
                <div className="text-muted">1  def fib(n, memo={'{}'}):</div>
                <div className="relative bg-tomato/10 text-ink"><span className="absolute inset-y-0 left-0 w-[3px] bg-tomato" />2    if n in memo: return memo[n]</div>
                <div className="text-muted">3    memo[n] = fib(n-1) + fib(n-2)</div>
              </pre>
            )}
            {m === 2 && (
              <svg viewBox="0 0 200 90" className="h-full w-full">
                <path d="M10 82 C 60 80, 110 60, 190 10" fill="none" stroke="#E0336E" strokeWidth="2.2" />
                <path d="M10 82 C 70 76, 130 62, 190 48" fill="none" stroke="#485E75" strokeWidth="2.2" />
                <circle cx="150" cy="35" r="4.5" fill="#E04028" />
                <text x="12" y="14" className="fill-current font-mono text-[9px] text-muted">O(n²) vs O(n log n)</text>
              </svg>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

// framer-motion's SVG typings reject numeric pathLength targets here; values are valid at runtime.
const DRAW_IN = { initial: { pathLength: 0 }, whileInView: { pathLength: 1 } };

// ── Tile 4: noisy waveform vs VAD-gated clean signal ─────────────────────────
function NoiseWave() {
  const { noisy, clean } = useMemo(() => {
    const N = 120;
    let n = '';
    let c = '';
    for (let i = 0; i <= N; i++) {
      const x = (i / N) * 400;
      const speech = i > 30 && i < 85 ? Math.sin(i * 0.55) * (16 + 10 * Math.sin(i * 0.12)) : 0;
      const noise = Math.sin(i * 2.3) * 6 + Math.sin(i * 5.1) * 4 + Math.cos(i * 1.7) * 3;
      n += `${i ? 'L' : 'M'}${x.toFixed(1)},${(40 + speech + noise).toFixed(1)}`;
      c += `${i ? 'L' : 'M'}${x.toFixed(1)},${(40 + speech * 0.95).toFixed(1)}`;
    }
    return { noisy: n, clean: c };
  }, []);
  return (
    <div className="flex h-full flex-col justify-center gap-2">
      <div className="flex items-center justify-between font-mono text-[10.5px] text-muted">
        <span>raw mic · auditorium @ 10 dB SNR</span>
        <span className="text-rose">−31 dBFS floor</span>
      </div>
      <svg viewBox="0 0 400 80" className="h-16 w-full">
        <path d={noisy} fill="none" stroke="currentColor" className="text-muted/50" strokeWidth="1.2" />
      </svg>
      <div className="relative h-2 overflow-hidden rounded-full bg-sunken">
        <motion.div
          className="absolute inset-y-0 rounded-full bg-dusk"
          style={{ left: '25%', width: '46%' }}
          animate={{ opacity: [0.55, 1, 0.55] }}
          transition={{ duration: 2.4, repeat: Infinity }}
        />
      </div>
      <svg viewBox="0 0 400 80" className="h-16 w-full">
        <motion.path d={clean} fill="none" stroke="#485E75" strokeWidth="2" {...(DRAW_IN as object)} viewport={{ once: true }} transition={{ duration: 1.6, ease: 'easeInOut' }} />
      </svg>
      <div className="flex items-center justify-between font-mono text-[10.5px] text-muted">
        <span>denoised · VAD gate stable</span>
        <span className="text-dusk-600 dark:text-dusk-300">0 false barge-ins</span>
      </div>
    </div>
  );
}

export function BentoGrid() {
  return (
    <section id="features" className="mx-auto max-w-7xl px-6 py-24 lg:px-10">
      <SectionHeading eyebrow="Built for real classrooms" title={<>Talk like you think. <em className="text-tomato">It keeps up.</em></>} />
      <div className="grid gap-4 md:grid-cols-3">
        <Tile icon={Zap} title="Instant Barge-In (< 300 ms)" body="Cut the tutor off mid-sentence. Audio flushes, the stale turn is discarded, and it's listening again — before you finish your first word." className="md:col-span-2">
          <BargeInDemo />
        </Tile>
        <Tile icon={Sparkles} title="Dynamic 50-Term STEM Booster" body="English technical terms inside Indic speech get hot-swapped ASR boosts per topic, so “Dijkstra” never becomes “dike stra”.">
          <KeytermCloud />
        </Tile>
        <Tile icon={Layers} title="Morphing Visual Companion" body="Each answer pushes a structured card — formula, code or curve — that cross-morphs in sync with the voice.">
          <MorphPreview />
        </Tile>
        <Tile icon={AudioWaveform} title="Noisy-Auditorium Resilience" body="Denoise + a tuned VAD keep turn-taking stable at 10 dB SNR. When unsure, it asks a crisp two-option clarification instead of guessing." className="md:col-span-2">
          <NoiseWave />
        </Tile>
      </div>
    </section>
  );
}
