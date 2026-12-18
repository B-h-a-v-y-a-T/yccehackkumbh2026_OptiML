import { motion, useMotionValueEvent, useScroll, useSpring, useTransform } from 'framer-motion';
import type { MotionValue } from 'framer-motion';
import { Mic } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { Katex } from '../common/Katex';
import { SectionHeading } from './SectionHeading';
import { cn } from '../../lib/cn';

const EASE = [0.22, 1, 0.36, 1] as const;

// ─── Card visuals ────────────────────────────────────────────────────────────

function SpeakVisual({ active }: { active: boolean }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4">
      <div className="flex items-center gap-4">
        {/* mic with ripples */}
        <div className="relative grid h-12 w-12 place-items-center">
          {[0, 1, 2].map((k) => (
            <motion.span
              key={k}
              className="absolute inset-0 rounded-full border border-tomato/50"
              animate={active ? { scale: [1, 2.1], opacity: [0.6, 0] } : { scale: 1, opacity: 0 }}
              transition={{ duration: 2, repeat: Infinity, delay: k * 0.66, ease: 'easeOut' }}
            />
          ))}
          <span className="relative grid h-12 w-12 place-items-center rounded-full bg-tomato text-white shadow-[0_8px_22px_-8px_rgba(224,64,40,0.9)]">
            <Mic size={20} />
          </span>
        </div>
        <div className="flex h-14 items-center gap-[4px]">
          {Array.from({ length: 22 }).map((_, i) => (
            <motion.span
              key={i}
              className="w-[4px] rounded-full bg-dusk"
              animate={active ? { height: [6, 10 + ((i * 13) % 40), 6] } : { height: 6 }}
              transition={{ duration: 0.8 + (i % 4) * 0.15, repeat: Infinity, delay: i * 0.04, ease: 'easeInOut' }}
            />
          ))}
        </div>
      </div>
      <motion.span
        initial={{ opacity: 0, y: 8 }}
        animate={active ? { opacity: 1, y: 0 } : {}}
        transition={{ duration: 0.6, delay: 0.3, ease: EASE }}
        className="indic rounded-full bg-panel px-3 py-1 text-[12px] shadow-sm"
      >
        “Dijkstra समझाओ…” · हिन्दी + Eng
      </motion.span>
    </div>
  );
}

const SENT = ['Dijkstra', 'में', 'priority queue', 'क्यों', 'use', 'करते', 'हैं?'];
const HOT = new Set(['Dijkstra', 'priority queue']);
function UnderstandVisual({ active }: { active: boolean }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setN((x) => (x + 1) % (SENT.length + 4)), 380);
    return () => window.clearInterval(id);
  }, [active]);
  const boosted = SENT.slice(0, n).filter((w) => HOT.has(w)).length;
  return (
    <div className="relative flex h-full flex-wrap content-center items-center justify-center gap-1.5 overflow-hidden px-3">
      {/* scanning beam */}
      {active && (
        <motion.span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-24 bg-gradient-to-r from-transparent via-tomato/[0.12] to-transparent"
          animate={{ left: ['-25%', '110%'] }}
          transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
        />
      )}
      {SENT.map((w, i) => {
        const shown = i < n;
        const hot = HOT.has(w);
        return (
          <motion.span
            key={w}
            animate={{ opacity: shown ? 1 : 0.15, y: shown ? 0 : 6, scale: shown && hot ? [1, 1.15, 1] : 1 }}
            transition={{ duration: 0.35 }}
            className={cn(
              'indic relative rounded-full px-2.5 py-1 text-[13.5px]',
              hot ? 'bg-tomato font-mono text-[12.5px] text-white' : 'text-ink',
              hot && shown && 'shadow-[0_0_0_4px_rgba(224,64,40,0.15),0_8px_18px_-8px_rgba(224,64,40,0.9)]',
            )}
          >
            {w}
          </motion.span>
        );
      })}
      <div className="w-full pt-2 text-center font-mono text-[10.5px] text-muted">
        keyterms boosted →{' '}
        <motion.span key={boosted} initial={{ y: -6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="inline-block font-semibold text-tomato">
          {boosted}
        </motion.span>{' '}
        / 50
      </div>
    </div>
  );
}

const MORPHS = ['A\\mathbf{v} = \\htmlClass{vs-hl}{\\lambda}\\mathbf{v}', '\\htmlClass{vs-hl}{\\sum V_k} = 0', 'T(n) = \\htmlClass{vs-hl}{O(n \\log n)}'];
const LABELS = ['formula_card', 'formula_card', 'mini_plot'];
function SeeVisual({ active }: { active: boolean }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setI((x) => (x + 1) % MORPHS.length), 2200);
    return () => window.clearInterval(id);
  }, [active]);
  return (
    <div className="relative grid h-full place-items-center overflow-hidden">
      {/* orbiting sparks */}
      {active &&
        [0, 1, 2].map((k) => (
          <motion.span
            key={k}
            aria-hidden
            className="absolute left-1/2 top-1/2 h-0 w-0"
            animate={{ rotate: 360 }}
            transition={{ duration: 6 + k * 2, repeat: Infinity, ease: 'linear', delay: -k * 1.5 }}
          >
            <span className="absolute h-1.5 w-1.5 rounded-full bg-tomato/70 shadow-[0_0_10px_rgba(224,64,40,0.8)]" style={{ left: 88 + k * 14, top: -3 }} />
          </motion.span>
        ))}
      <motion.div
        key={i}
        initial={{ opacity: 0, y: 14, scale: 0.94, filter: 'blur(8px)' }}
        animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
        transition={{ duration: 0.55, ease: EASE }}
        className="relative rounded-xl border border-dusk/15 bg-panel px-5 pb-3 pt-2 text-[1.25rem] shadow-[0_18px_40px_-20px_rgba(72,94,117,0.55)]"
      >
        <div className="mb-0.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted">{LABELS[i]}</div>
        <Katex latex={MORPHS[i]} />
        {/* first-audio timer */}
        <motion.div
          className="absolute -bottom-px left-3 right-3 h-[2px] origin-left rounded-full bg-tomato"
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 2.1, ease: 'linear' }}
        />
      </motion.div>
    </div>
  );
}

// ─── Scroll-driven bold text ────────────────────────────────────────────────

/** Each word inks in from faint and blurred to full as it scrolls through the viewport. */
function ScrollWords({ text, className, from = 0.18 }: { text: string; className?: string; from?: number }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 92%', 'start 52%'] });
  const words = text.split(' ');
  return (
    <p ref={ref} className={className}>
      {words.map((w, i) => (
        <Word key={`${w}-${i}`} progress={scrollYProgress} range={[i / words.length, (i + 1) / words.length]} from={from}>
          {w}
        </Word>
      ))}
    </p>
  );
}

function Word({ children, progress, range, from }: { children: string; progress: MotionValue<number>; range: [number, number]; from: number }) {
  // Weight stays fixed (bold-ish) so lines never re-wrap mid-scroll; ink, blur and lift animate.
  const opacity = useTransform(progress, range, [from, 1]);
  const blur = useTransform(progress, range, ['blur(3px)', 'blur(0px)']);
  const y = useTransform(progress, range, [6, 0]);
  return (
    <motion.span className="mr-[0.27em] inline-block" style={{ opacity, filter: blur, y }}>
      {children}
    </motion.span>
  );
}

/** Title that rises word-by-word with a blur, in a heavier weight. */
function RiseTitle({ text, delay = 0 }: { text: string; delay?: number }) {
  return (
    <h3 className="mt-6 font-serif text-[clamp(24px,2.1vw,30px)] font-semibold tracking-[-0.01em] text-dusk dark:text-oat">
      {text.split(' ').map((w, i) => (
        <motion.span
          key={`${w}-${i}`}
          className="mr-[0.24em] inline-block"
          initial={{ opacity: 0, y: '0.5em', filter: 'blur(6px)' }}
          whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          viewport={{ once: true, margin: '-60px' }}
          transition={{ duration: 0.6, delay: delay + i * 0.08, ease: EASE }}
        >
          {w}
        </motion.span>
      ))}
    </h3>
  );
}

// ─── Step card with tilt ────────────────────────────────────────────────────

function TiltCard({ active, children }: { active: boolean; children: React.ReactNode }) {
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const onMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setTilt({ x: ((e.clientY - r.top) / r.height - 0.5) * -8, y: ((e.clientX - r.left) / r.width - 0.5) * 10 });
  };
  return (
    <div className="mt-6 w-full [perspective:900px]">
      <motion.div
        onMouseMove={onMove}
        onMouseLeave={() => setTilt({ x: 0, y: 0 })}
        animate={{ rotateX: tilt.x, rotateY: tilt.y }}
        transition={{ type: 'spring', stiffness: 220, damping: 18 }}
        className={cn(
          'relative h-[200px] w-full overflow-hidden rounded-[22px] border bg-oat-200/70 transition-[border-color,box-shadow] duration-700 dark:bg-white/[0.03]',
          active
            ? 'border-tomato/30 shadow-[0_28px_60px_-34px_rgba(224,64,40,0.55)]'
            : 'border-dusk/10 shadow-none',
        )}
      >
        {/* light sweep when the step activates */}
        {active && (
          <motion.span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/50 to-transparent dark:via-white/10"
            initial={{ left: '-60%' }}
            animate={{ left: '130%' }}
            transition={{ duration: 1.1, ease: 'easeInOut' }}
          />
        )}
        {children}
      </motion.div>
    </div>
  );
}

const STEPS = [
  { n: '01', title: 'Speak naturally', body: 'Ask out loud in Hinglish, Marathi-English or Tamil-English. No wake word, no push-to-talk — and you can cut in any time.', Visual: SpeakVisual },
  { n: '02', title: 'It catches the jargon', body: 'Topic detection hot-swaps up to 50 boosted English keyterms, so technical words survive inside Indic speech.', Visual: UnderstandVisual },
  { n: '03', title: 'Hear it. See it.', body: 'First audio in under 900 ms, while a formula, code or curve card morphs on screen in sync with the explanation.', Visual: SeeVisual },
];

/** Thresholds along the bar where each numbered node lights up. */
const NODE_AT = [0.02, 0.5, 0.98];

export function HowItWorks() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 85%', 'end 70%'] });
  const fill = useSpring(scrollYProgress, { stiffness: 120, damping: 24, mass: 0.4 });
  const headLeft = useTransform(fill, (v) => `${Math.min(1, Math.max(0, v)) * 100}%`);
  const [reached, setReached] = useState(0);
  useMotionValueEvent(fill, 'change', (v) => setReached(NODE_AT.filter((t) => v >= t).length));

  return (
    <section id="how" className="mx-auto max-w-7xl px-6 py-24 lg:px-10">
      <SectionHeading eyebrow="How it works" title={<>Three beats. <em className="text-tomato">Under a second.</em></>} />
      <div ref={ref} className="relative">
        {/* the bar: faint track, scroll-driven fill, glowing head and a looping pulse */}
        <div className="absolute left-[16.66%] right-[16.66%] top-[33px] hidden h-[3px] overflow-visible rounded-full bg-dusk/10 md:block">
          <motion.div className="absolute inset-y-0 left-0 origin-left rounded-full bg-gradient-to-r from-tomato via-tomato to-[#FF8A73]" style={{ scaleX: fill, width: '100%' }} />
          <motion.span
            aria-hidden
            className="absolute inset-y-0 w-20 rounded-full bg-gradient-to-r from-transparent via-white/90 to-transparent mix-blend-overlay"
            animate={{ left: ['-10%', '100%'] }}
            transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut', repeatDelay: 0.6 }}
          />
          <motion.span
            aria-hidden
            className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-tomato shadow-[0_0_0_5px_rgba(224,64,40,0.18),0_0_22px_rgba(224,64,40,0.9)]"
            style={{ left: headLeft }}
          />
        </div>

        <div className="grid gap-10 md:grid-cols-3 md:gap-6">
          {STEPS.map(({ n, title, body, Visual }, i) => {
            const active = reached > i;
            return (
              <motion.div
                key={n}
                className="flex flex-col items-center text-center"
                initial={{ opacity: 0, y: 40, rotateX: 12 }}
                whileInView={{ opacity: 1, y: 0, rotateX: 0 }}
                viewport={{ once: true, margin: '-80px' }}
                transition={{ duration: 0.9, delay: i * 0.14, ease: EASE }}
                style={{ transformPerspective: 900 }}
              >
                {/* numbered node */}
                <div className="relative z-10 grid h-[68px] w-[68px] place-items-center">
                  {active && (
                    <motion.span
                      className="absolute inset-0 rounded-full border-2 border-tomato/40"
                      initial={{ scale: 1, opacity: 0.8 }}
                      animate={{ scale: [1, 1.5], opacity: [0.7, 0] }}
                      transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
                    />
                  )}
                  <motion.span
                    className={cn(
                      'relative grid h-[68px] w-[68px] place-items-center rounded-full border font-serif text-[26px] transition-[background-color,color,border-color,box-shadow] duration-500',
                      active
                        ? 'border-tomato bg-tomato text-white shadow-[0_12px_28px_-12px_rgba(224,64,40,0.85)]'
                        : 'border-dusk/20 bg-canvas text-tomato',
                    )}
                    animate={{ scale: active ? [1, 1.12, 1] : 1 }}
                    transition={{ duration: 0.5, ease: EASE }}
                  >
                    {n}
                  </motion.span>
                </div>

                <TiltCard active={active}>
                  <Visual active={active} />
                </TiltCard>

                <RiseTitle text={title} delay={0.1} />
                <ScrollWords text={body} className="mt-2 max-w-sm text-[15px] font-medium leading-relaxed text-ink/90 dark:text-oat/90" />
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
