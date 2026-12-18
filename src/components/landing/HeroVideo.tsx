import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Katex } from '../common/Katex';

/**
 * Hero film: real footage of Indian students (Pexels, free licence, no attribution needed)
 * with STEMina's conversation composited *into* each shot — student lines beside the mouth,
 * the tutor's replies coming off the laptop side. Swap `src`/`poster` for files in /public before launch.
 */
const px = (id: number, file: string) => `https://videos.pexels.com/video-files/${id}/${file}`;
const poster = (id: number, file: string) => `https://images.pexels.com/videos/${id}/${file}?auto=compress&w=1600`;

export type SceneKind = 'clueless' | 'struggle' | 'ask' | 'answer' | 'solved';

interface Scene {
  kind: SceneKind;
  src: string;
  poster: string;
  /** Seconds into the file to start from. */
  from: number;
  /** ms on screen. */
  hold: number;
  /** Crop anchor (0‥1). fx = 1 keeps the right edge (where the subject and text live) and crops behind the headline. */
  fx: number;
  fy: number;
  /** Flip horizontally so the student sits right of the headline. */
  mirror?: boolean;
  /** Extra darkening for bright frames, 0‥1. */
  shade: number;
  caption: string;
}

export const SCENES: Scene[] = [
  {
    kind: 'clueless',
    src: px(16072503, '16072503-hd_1280_720_30fps.mp4'),
    poster: poster(16072503, 'expression-indian-indian-boy-thinking-thinking-16072503.jpeg'),
    from: 0.5,
    hold: 4800,
    fx: 1,
    fy: 0.3,
    shade: 0.42,
    caption: '11:40 pm. KVL. Third hour on the same loop.',
  },
  {
    kind: 'struggle',
    src: px(10220589, '10220589-hd_1280_720_24fps.mp4'),
    poster: poster(10220589, 'adult-attractive-beautiful-bedroom-10220589.jpeg'),
    from: 1,
    hold: 4800,
    fx: 1,
    fy: 0.4,
    shade: 0.34,
    caption: 'English tutorials. Hindi doubts. Zero replies.',
  },
  {
    kind: 'ask',
    src: px(9198275, '9198275-hd_1280_720_25fps.mp4'),
    poster: poster(9198275, 'pexels-photo-9198275.jpeg'),
    from: 0.5,
    hold: 5600,
    fx: 1,
    fy: 0.4,
    mirror: true,
    shade: 0.18,
    caption: 'So she just asks — out loud, in Hinglish.',
  },
  {
    kind: 'answer',
    src: px(9198274, '9198274-hd_1280_720_25fps.mp4'),
    poster: poster(9198274, 'pexels-photo-9198274.jpeg'),
    from: 0.5,
    hold: 7000,
    fx: 1,
    fy: 0.35,
    shade: 0.16,
    caption: 'First word in 640 ms. She interrupts. It adapts.',
  },
  {
    kind: 'solved',
    src: px(9198446, '9198446-hd_1280_720_25fps.mp4'),
    poster: poster(9198446, 'pexels-photo-9198446.jpeg'),
    from: 0.5,
    hold: 5200,
    fx: 1,
    fy: 0.35,
    shade: 0.16,
    caption: 'Doubt solved. In the language she thinks in.',
  },
];

const isTrouble = (k: SceneKind) => k === 'clueless' || k === 'struggle';
const EASE = [0.22, 1, 0.36, 1] as const;
const FADE = 1800;

/** Size of the hero, so each clip's "plate" (the exact on-screen video rect) can be computed. */
function useBox(ref: React.RefObject<HTMLElement>) {
  const [box, setBox] = useState({ w: 1440, h: 900 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return box;
}

/** object-fit: cover for a 16:9 clip, done by hand so text can be pinned to points in the frame. */
function plateRect(w: number, h: number, fx: number, fy: number) {
  const s = Math.max(w / 1280, h / 720);
  const pw = 1280 * s;
  const ph = 720 * s;
  return { left: (w - pw) * fx, top: (h - ph) * fy, width: pw, height: ph };
}

export function HeroVideo({ index, onIndex }: { index: number; onIndex: (i: number) => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const box = useBox(rootRef);
  const refs = useRef<Array<HTMLVideoElement | null>>([]);
  const [ready, setReady] = useState<boolean[]>(() => SCENES.map(() => false));
  const [textOn, setTextOn] = useState(true);
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    const v = refs.current[index];
    if (v) {
      try {
        v.currentTime = SCENES[index].from;
      } catch {
        /* not seekable yet */
      }
      if (!reduced) void v.play().catch(() => {});
    }
    const next = refs.current[(index + 1) % SCENES.length];
    if (next) {
      next.preload = 'auto';
      next.load?.();
    }
    setTextOn(true);
    const hideText = window.setTimeout(() => setTextOn(false), SCENES[index].hold - 900);
    const pauseOthers = window.setTimeout(() => refs.current.forEach((el, k) => k !== index && el?.pause()), FADE + 200);
    if (reduced) return () => window.clearTimeout(pauseOthers);
    const adv = window.setTimeout(() => onIndex((index + 1) % SCENES.length), SCENES[index].hold);
    return () => {
      window.clearTimeout(hideText);
      window.clearTimeout(pauseOthers);
      window.clearTimeout(adv);
    };
  }, [index, reduced, onIndex]);

  return (
    <div ref={rootRef} aria-hidden className="absolute inset-0 overflow-hidden bg-[#141a21]">
      <div className="absolute inset-0 isolate">
        {SCENES.map((s, k) => {
          const on = k === index;
          const plate = plateRect(box.w, box.h, s.fx, s.fy);
          const push: CSSProperties = {
            transform: on ? 'scale(1.08)' : 'scale(1)',
            transition: on ? `transform ${s.hold + FADE}ms linear` : `transform 0ms linear ${FADE + 100}ms`,
          };
          const flip: CSSProperties = s.mirror ? { transform: 'scaleX(-1)' } : {};
          return (
            <div
              key={s.src}
              className="absolute inset-0"
              style={{ opacity: on ? 1 : 0, zIndex: on ? 2 : 1, transition: `opacity ${FADE}ms cubic-bezier(0.45, 0, 0.25, 1)` }}
            >
              {/* the plate: exact on-screen rect of the clip; footage, grade and text all live in it and share the push-in */}
              <div className="absolute" style={{ ...plate, ...push, containerType: 'inline-size' }}>
                <img src={s.poster} alt="" loading={k < 2 ? 'eager' : 'lazy'} className="absolute inset-0 h-full w-full object-cover" style={flip} />
                <video
                  ref={(el) => {
                    refs.current[k] = el;
                  }}
                  src={s.src}
                  muted
                  playsInline
                  loop
                  preload={k < 2 ? 'auto' : 'none'}
                  onPlaying={() => setReady((r) => (r[k] ? r : r.map((x, j) => (j === k ? true : x))))}
                  onLoadedMetadata={(e) => {
                    if (k === 0) {
                      e.currentTarget.currentTime = s.from;
                      if (!reduced) void e.currentTarget.play().catch(() => {});
                    }
                  }}
                  className="absolute inset-0 h-full w-full object-cover transition-opacity duration-700"
                  style={{ ...flip, opacity: ready[k] ? 1 : 0 }}
                />
                {/* grade: problem beats cooler/darker, solution beats warmer */}
                <div className="absolute inset-0" style={{ background: isTrouble(s.kind) ? `rgba(16,26,38,${s.shade})` : `rgba(26,18,14,${s.shade})` }} />
                <div className="absolute inset-0 hidden lg:block">
                  <AnimatePresence>
                    {on && textOn && (
                      <motion.div
                        key={`t-${index}`}
                        className="absolute inset-0"
                        initial={{ opacity: 1 }}
                        exit={{ opacity: 0, filter: 'blur(8px)' }}
                        transition={{ duration: 0.8, ease: EASE }}
                      >
                        <SceneText kind={s.kind} />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* headline side only — the rest of the frame stays full-bleed */}
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(14,19,26,0.9)_0%,rgba(14,19,26,0.72)_26%,rgba(14,19,26,0.28)_46%,transparent_60%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(130%_100%_at_60%_45%,transparent_60%,rgba(8,12,18,0.55))]" />
      <div className="absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-[rgba(12,17,24,0.7)] to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-[rgba(12,17,24,0.75)] to-transparent" />
      <div className="film-grain absolute -inset-[50%]" />
    </div>
  );
}

/* ───────────── in-shot typography ─────────────
 * Student  → warm-white serif, quoted, sits beside the mouth.
 * Thought  → dim serif italic, floats by the head.
 * Tutor    → peach sans with a tomato hairline, comes off the laptop side.
 * Positions are fractions of the clip frame (x, y), so they track the footage at any screen size.
 */

const STUDENT_SHADOW = '0 0 22px rgba(255,232,206,0.2), 0 2px 14px rgba(0,0,0,0.6), 0 1px 3px rgba(0,0,0,0.5)';
const TUTOR_SHADOW = '0 0 18px rgba(224,64,40,0.35), 0 2px 12px rgba(0,0,0,0.6)';

function At({ x, y, align = 'left', w, children }: { x: number; y: number; align?: 'left' | 'right'; w: number; children: ReactNode }) {
  return (
    <div
      className="absolute"
      style={{
        top: `${y * 100}%`,
        width: `${w * 100}%`,
        ...(align === 'left' ? { left: `${x * 100}%` } : { right: `${(1 - x) * 100}%`, textAlign: 'right' }),
      }}
    >
      {children}
    </div>
  );
}

function Words({ text, delay = 0, step = 0.07, marks = [], markColor = '#E04028' }: { text: string; delay?: number; step?: number; marks?: string[]; markColor?: string }) {
  const marked = (w: string) => marks.some((m) => m.split(' ').some((p) => w.replace(/[^\w]/g, '').toLowerCase() === p.toLowerCase()));
  return (
    <>
      {text.split(' ').map((w, i) => (
        <motion.span
          key={`${w}-${i}`}
          className="relative mr-[0.26em] inline-block"
          initial={{ opacity: 0, y: '0.3em', filter: 'blur(8px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 0.7, delay: delay + i * step, ease: EASE }}
        >
          {w}
          {marked(w) && (
            <motion.span
              aria-hidden
              className="absolute inset-x-0 -bottom-[0.06em] h-[2px] origin-left rounded-full"
              style={{ background: markColor }}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 0.6, delay: delay + i * step + 0.35, ease: EASE }}
            />
          )}
        </motion.span>
      ))}
    </>
  );
}

function Label({ children, color = 'rgba(255,255,255,0.85)', delay = 0, dot = '#ffffff' }: { children: ReactNode; color?: string; delay?: number; dot?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, delay, ease: EASE }}
      className="mb-[0.9cqw] inline-flex items-center gap-[0.6cqw] font-mono text-[clamp(9px,0.72cqw,12px)] font-medium uppercase tracking-[0.26em]"
      style={{ color, textShadow: '0 1px 8px rgba(0,0,0,0.7)' }}
    >
      <span className="relative flex h-1.5 w-1.5">
        <span className="absolute inset-0 animate-ping rounded-full opacity-70" style={{ background: dot }} />
        <span className="relative h-1.5 w-1.5 rounded-full" style={{ background: dot }} />
      </span>
      {children}
    </motion.div>
  );
}

/** Student speech: serif, warm white, quoted. */
function Student({ text, delay = 0, marks, size = 1.75 }: { text: string; delay?: number; marks?: string[]; size?: number }) {
  return (
    <p
      className="indic font-serif font-light leading-[1.22] text-[#F6EFE4]"
      style={{ fontSize: `clamp(18px, ${size}cqw, 40px)`, textShadow: STUDENT_SHADOW }}
    >
      <Words text={`“${text}”`} delay={delay} step={0.09} marks={marks} />
    </p>
  );
}

/** Tutor voice: peach sans, tomato hairline, a distinct "machine" register. */
function Tutor({ text, delay = 0, lang = 'हिन्दी + Eng', children }: { text: string; delay?: number; lang?: string; children?: ReactNode }) {
  return (
    <div className="relative pl-[1.1cqw]">
      <motion.span
        aria-hidden
        className="absolute bottom-[0.2em] left-0 top-[0.2em] w-[2px] origin-top rounded-full bg-tomato"
        initial={{ scaleY: 0 }}
        animate={{ scaleY: 1 }}
        transition={{ duration: 0.7, delay, ease: EASE }}
      />
      <Label color="#FF9A85" dot="#E04028" delay={delay}>
        STEMina · {lang}
      </Label>
      {children}
      <p
        className="indic font-sans font-medium leading-[1.4] tracking-[-0.005em] text-[#FFD6C9]"
        style={{ fontSize: `clamp(14px, 1.12cqw, 24px)`, textShadow: TUTOR_SHADOW }}
      >
        <Words text={text} delay={delay + 0.25} step={0.05} />
      </p>
    </div>
  );
}

function VoiceTrace({ color = '#B3C3D6', delay = 0 }: { color?: string; delay?: number }) {
  const ref = useRef<SVGPathElement>(null);
  useEffect(() => {
    let raf = 0;
    const W = 300;
    const tick = (t: number) => {
      const s = t / 1000;
      let d = '';
      for (let x = 0; x <= W; x += 4) {
        // louder near the mouth (left), trailing off to the right
        const env = Math.pow(1 - x / W, 0.6) * Math.sin(Math.min(1, x / 30) * Math.PI * 0.5);
        const amp = env * (7 + 5 * Math.sin(s * 2.1) + 4 * Math.sin(s * 5.3 + x * 0.05));
        const y = 16 + Math.sin(x * 0.11 - s * 7) * amp * 0.6 + Math.sin(x * 0.27 - s * 4) * amp * 0.4;
        d += `${x === 0 ? 'M' : 'L'}${x},${y.toFixed(1)}`;
      }
      ref.current?.setAttribute('d', d);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <motion.svg viewBox="0 0 300 32" className="block w-full" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 1, delay }} style={{ filter: `drop-shadow(0 0 6px ${color}99)` }}>
      <path ref={ref} fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
    </motion.svg>
  );
}

// framer-motion's types reject numeric pathLength in initial/animate; spread a cast object instead.
const DRAW = { initial: { pathLength: 0 }, animate: { pathLength: 1 } } as object;

function SceneText({ kind }: { kind: SceneKind }) {
  switch (kind) {
    case 'clueless':
      // head at ~(0.47, 0.25) — the thought floats in the empty wall beside him
      return (
        <At x={0.6} y={0.16} w={0.3}>
          <Label color="rgba(255,255,255,0.75)" dot="rgba(255,255,255,0.7)" delay={0.2}>11:40 pm · thinking</Label>
          <p className="indic font-serif font-light italic leading-[1.25] text-white/85" style={{ fontSize: 'clamp(18px,1.7cqw,38px)', textShadow: STUDENT_SHADOW }}>
            <Words text="KVL mein sign convention kaise decide karte hain…?" delay={0.5} step={0.12} />
          </p>
        </At>
      );
    case 'struggle':
      // she's at ~(0.79, 0.27) with the laptop on her lap — the dead ends stack just below the screen
      return (
        <At x={0.97} y={0.56} align="right" w={0.3}>
          <Label color="rgba(255,255,255,0.75)" dot="rgba(255,255,255,0.7)" delay={0.2}>on her screen</Label>
          {['48-min lecture — in English', 'NCERT, page 117 of 142', 'Doubt forum · 0 replies'].map((l, i) => (
            <motion.div
              key={l}
              className="relative ml-auto w-fit font-serif font-light text-white/80"
              style={{ fontSize: 'clamp(15px,1.35cqw,30px)', textShadow: STUDENT_SHADOW }}
              initial={{ opacity: 0, x: -14, filter: 'blur(6px)' }}
              animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
              transition={{ duration: 0.8, delay: 0.5 + i * 0.5, ease: EASE }}
            >
              {l}
              <motion.span
                aria-hidden
                className="absolute inset-x-0 top-1/2 h-px origin-right bg-white/75"
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.5, delay: 1.1 + i * 0.5, ease: EASE }}
              />
            </motion.div>
          ))}
        </At>
      );
    case 'ask':
      // mirrored clip: mouth at ~(0.58, 0.40) → voice trace leaves the mouth, words sit right beside it
      return (
        <>
          <At x={0.615} y={0.395} w={0.2}>
            <VoiceTrace delay={0.3} />
          </At>
          <At x={0.64} y={0.2} w={0.32}>
            <Label color="#C9D6E6" dot="#8CA2BB" delay={0.2}>Listening · hi + en</Label>
            <Student
              text="Bhaiya, KVL mein sign convention kaise lete hain? Loop direction se farak padta hai?"
              delay={0.6}
              marks={['KVL', 'sign convention', 'loop direction']}
            />
          </At>
        </>
      );
    case 'answer':
      return <AnswerText />;
    case 'solved':
      return (
        <>
          <At x={0.7} y={0.24} w={0.28}>
            <Student text="Arre, itna simple tha!" delay={1.6} size={1.6} />
          </At>
          <At x={0.7} y={0.52} w={0.26}>
            <div className="relative pl-[1.1cqw]">
              <span aria-hidden className="absolute bottom-[0.2em] left-0 top-[0.2em] w-[2px] rounded-full bg-tomato" />
              <Label color="#FF9A85" dot="#E04028" delay={0.2}>STEMina · session summary</Label>
              <div className="flex items-center gap-[0.9cqw]">
                <svg viewBox="0 0 44 44" className="h-[2.6cqw] w-[2.6cqw] shrink-0" style={{ filter: 'drop-shadow(0 0 10px rgba(224,64,40,0.6))' }}>
                  <motion.circle cx="22" cy="22" r="20" fill="none" stroke="#E04028" strokeWidth="2.5" {...DRAW} transition={{ duration: 0.9, delay: 0.3, ease: EASE }} />
                  <motion.path d="M13 22.5l6 6 12-13" fill="none" stroke="#FFD6C9" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" {...DRAW} transition={{ duration: 0.6, delay: 1, ease: EASE }} />
                </svg>
                <p className="font-sans font-semibold tracking-[-0.01em] text-[#FFD6C9]" style={{ fontSize: 'clamp(18px,1.9cqw,40px)', textShadow: TUTOR_SHADOW }}>
                  <Words text="Doubt solved" delay={0.6} step={0.12} />
                </p>
              </div>
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 1.3, duration: 0.8 }}
                className="mt-[0.4cqw] font-mono text-[clamp(9px,0.72cqw,12px)] uppercase tracking-[0.22em] text-[#FF9A85]"
              >
                41 s · Hinglish · 1 interruption
              </motion.p>
            </div>
          </At>
        </>
      );
  }
}

/** Tutor answers from the laptop side; she cuts in beside her mouth; the tutor adapts. */
function AnswerText() {
  const [phase, setPhase] = useState<'speak' | 'barge' | 'adapt'>('speak');
  useEffect(() => {
    const a = window.setTimeout(() => setPhase('barge'), 2900);
    const b = window.setTimeout(() => setPhase('adapt'), 3900);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, []);
  return (
    <>
      {/* her interruption — mouth at ~(0.60, 0.41) */}
      <AnimatePresence>
        {phase !== 'speak' && (
          <motion.div key="barge" initial={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <At x={0.69} y={0.27} w={0.28}>
              <Label color="#F6A8C2" dot="#E0336E">Barge-in · 182 ms</Label>
              <Student text="Ruko — ek example do." delay={0.1} size={1.6} />
            </At>
          </motion.div>
        )}
      </AnimatePresence>
      {/* the tutor */}
      <At x={0.72} y={0.5} w={0.26}>
        <AnimatePresence mode="wait">
          <motion.div
            key={phase === 'speak' ? 'a' : 'b'}
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, filter: 'blur(8px)' }}
            transition={{ duration: 0.45 }}
          >
            <Tutor
              delay={phase === 'speak' ? 0.4 : 0.9}
              text={
                phase === 'speak'
                  ? 'Loop ke around saare voltage changes ka sum zero hota hai — direction aap choose karo…'
                  : 'Haan: 12 V battery, do resistors pe 8 V aur 4 V drop. Total zero. Bas!'
              }
            >
              <motion.div
                initial={{ opacity: 0, filter: 'blur(10px)' }}
                animate={{ opacity: 1, filter: 'blur(0px)' }}
                transition={{ duration: 0.8, delay: phase === 'speak' ? 0.3 : 0.8 }}
                className="mb-[0.5cqw] text-white"
                style={{ fontSize: 'clamp(20px,2cqw,44px)', filter: 'drop-shadow(0 0 16px rgba(224,64,40,0.5)) drop-shadow(0 2px 10px rgba(0,0,0,0.5))' }}
              >
                <Katex latex={phase === 'speak' ? '\\sum_{\\text{loop}} V_i = 0' : '12 - 8 - 4 = 0'} />
              </motion.div>
            </Tutor>
            {phase === 'speak' && (
              <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9 }} className="mt-[0.5cqw] pl-[1.1cqw] font-mono text-[clamp(9px,0.7cqw,12px)] uppercase tracking-[0.22em] text-emerald-300/90">
                first audio · 640 ms
              </motion.p>
            )}
          </motion.div>
        </AnimatePresence>
      </At>
    </>
  );
}

/** Story caption + segmented progress. */
export function HeroVideoCaption({ index }: { index: number }) {
  const s = SCENES[index];
  return (
    <div className="ml-auto w-full max-w-[26rem]">
      <div className="mb-3 flex gap-1.5">
        {SCENES.map((c, k) => (
          <span key={c.src} className="relative h-[3px] flex-1 overflow-hidden rounded-full bg-white/20">
            {k < index && <span className="absolute inset-0 bg-white/70" />}
            {k === index && (
              <motion.span
                key={`p-${index}`}
                className={`absolute inset-y-0 left-0 ${isTrouble(c.kind) ? 'bg-white/80' : 'bg-tomato'}`}
                initial={{ width: '0%' }}
                animate={{ width: '100%' }}
                transition={{ duration: c.hold / 1000, ease: 'linear' }}
              />
            )}
          </span>
        ))}
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={index} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.4 }}>
          <div className={`mb-1.5 font-mono text-[10.5px] uppercase tracking-[0.22em] ${isTrouble(s.kind) ? 'text-white/55' : 'text-tomato-400'}`}>
            {isTrouble(s.kind) ? 'Without STEMina' : 'With STEMina'}
          </div>
          <p className="font-serif text-[21px] leading-snug text-white/95">{s.caption}</p>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
