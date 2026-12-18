import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, PlayCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { HeroVideo, HeroVideoCaption } from './HeroVideo';

const METRICS = [
  { k: 'p50 TTFA', v: '< 900 ms' },
  { k: 'Barge-In', v: '< 300 ms' },
  { k: 'STEM Keyterms', v: '50' },
];

const LANG_WORDS = ['your language.', 'हिन्दी.', 'मराठी.', 'தமிழ்.'];

interface Props {
  onStart: () => void;
  onDemo: () => void;
}

const rise = (delay: number) => ({
  initial: { opacity: 0, y: 18 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.8, delay, ease: [0.22, 1, 0.36, 1] as const },
});

function CyclingWord() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setI((x) => (x + 1) % LANG_WORDS.length), 2400);
    return () => window.clearInterval(id);
  }, []);
  return (
    <span className="relative block h-[1.32em] overflow-hidden">
      <AnimatePresence initial={false}>
        <motion.span
          key={LANG_WORDS[i]}
          className={i === 0 ? 'absolute inset-x-0 top-[0.1em] leading-[1.1]' : 'indic absolute inset-x-0 top-[0.04em] !leading-[1.25]'}
          initial={{ y: '100%', opacity: 0 }}
          animate={{ y: '0%', opacity: 1 }}
          exit={{ y: '-100%', opacity: 0 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        >
          {LANG_WORDS[i]}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

const TAG_A = 'Ask all day. ';
const TAG_B = 'Learn all night.';

/** Types the tagline once (the second sentence in tomato), then leaves a blinking caret. */
function TypedTagline() {
  const full = TAG_A + TAG_B;
  const [n, setN] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setN(full.length);
      return;
    }
    let i = 0;
    let id = 0;
    const tick = () => {
      i += 1;
      setN(i);
      if (i < full.length) {
        // a beat after each full stop, slight human jitter otherwise
        const ch = full[i - 1];
        id = window.setTimeout(tick, ch === '.' ? 420 : 55 + Math.random() * 45);
      }
    };
    id = window.setTimeout(tick, 650);
    return () => window.clearTimeout(id);
  }, [full]);

  const a = full.slice(0, Math.min(n, TAG_A.length));
  const b = n > TAG_A.length ? full.slice(TAG_A.length, n) : '';
  const done = n >= full.length;
  return (
    <p className="relative font-serif text-[clamp(17px,min(1.6vw,2.6vh),24px)] italic leading-none text-oat" aria-label={full}>
      {/* invisible full text reserves the width so nothing shifts while typing */}
      <span aria-hidden className="invisible">{full}</span>
      <span aria-hidden className="absolute inset-0 whitespace-pre">
        {a}
        <span className="text-tomato-400">{b}</span>
        <span
          className={`ml-[2px] inline-block h-[0.95em] w-[2px] translate-y-[0.12em] bg-tomato-400 ${done ? 'animate-[caret_1.05s_steps(1)_infinite]' : ''}`}
        />
      </span>
    </p>
  );
}

export function Hero({ onStart, onDemo }: Props) {
  const [clip, setClip] = useState(0);
  return (
    // Pulled up under the sticky navbar so the footage fills the whole first screen.
    <section id="top" className="dark relative isolate -mt-[72px] flex h-[100svh] min-h-[620px] flex-col overflow-hidden text-oat">
      <HeroVideo index={clip} onIndex={setClip} />

      <div className="relative z-10 flex min-h-0 w-full flex-1 flex-col justify-center px-6 pb-[clamp(0.5rem,2vh,1.5rem)] pt-[clamp(84px,12vh,120px)] sm:px-10 lg:px-14 xl:px-16">
        <motion.div {...rise(0)} className="flex items-center gap-4">
          <span className="h-px w-10 bg-tomato" />
          <TypedTagline />
        </motion.div>

        <h1 className="mt-[clamp(0.9rem,2.6vh,1.75rem)] max-w-5xl font-serif text-[clamp(2.5rem,min(5.9vw,8.4vh),6.25rem)] font-light leading-[1.02] tracking-[-0.025em]">
          <motion.span {...rise(0.08)} className="block text-oat">Ask STEM doubts in</motion.span>
          <motion.span {...rise(0.16)} className="block text-oat"><CyclingWord /></motion.span>
          <motion.span {...rise(0.24)} className="block whitespace-nowrap italic text-tomato-400">Interrupt mid‑sentence.</motion.span>
        </h1>

        <motion.p {...rise(0.32)} className="mt-[clamp(0.9rem,2.6vh,1.75rem)] max-w-[40rem] text-[clamp(16px,min(1.35vw,2.3vh),21px)] leading-relaxed text-oat/80">
          A full-duplex voice tutor that listens while it speaks. Mix Hindi, Marathi or Tamil with English the way you
          actually talk — formulas, code and curves morph on screen in sync with every answer.
        </motion.p>

        <motion.div {...rise(0.4)} className="mt-[clamp(1.1rem,3.6vh,2.5rem)] flex flex-wrap items-center gap-6">
          <motion.button
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.97 }}
            onClick={onStart}
            className="group relative inline-flex items-center gap-2.5 overflow-hidden rounded-full bg-tomato px-8 py-4 text-[16.5px] font-medium text-white shadow-[0_14px_30px_-12px_rgba(224,64,40,0.8)]"
          >
            <span aria-hidden className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition duration-700 group-hover:translate-x-full" />
            Start Voice Session <ArrowRight size={18} className="transition group-hover:translate-x-0.5" />
          </motion.button>
          <button onClick={onDemo} className="group inline-flex items-center gap-2 text-[16.5px] text-oat transition hover:text-tomato-400">
            <PlayCircle size={20} className="text-tomato-400" />
            <span className="border-b border-oat/30 pb-0.5 group-hover:border-tomato-400">Watch Interactive Demo</span>
          </button>
        </motion.div>

        <div className="mt-[clamp(1rem,3.6vh,2.75rem)] flex flex-wrap gap-3">
          {METRICS.map((m, i) => (
            <motion.span
              key={m.k}
              {...rise(0.48 + i * 0.07)}
              className="inline-flex items-center gap-2.5 rounded-full border border-white/15 bg-white/[0.07] px-5 py-2.5 text-[14.5px] backdrop-blur-md"
            >
              <span className="text-oat/70">{m.k}</span>
              <b className="font-semibold text-oat">{m.v}</b>
            </motion.span>
          ))}
        </div>

        <motion.p {...rise(0.72)} className="mt-3 inline-flex items-center gap-2 text-[13px] text-oat/60">
          <span className="h-1.5 w-1.5 rounded-full bg-tomato-400" aria-hidden />
          New: adaptive test → weak topics re-explained in simple words by the voice tutor
        </motion.p>
      </div>

      {/* story caption + scroll cue */}
      <div className="relative z-10 flex w-full shrink-0 items-end justify-between gap-6 px-6 pb-[clamp(1.25rem,4vh,2.5rem)] sm:px-10 lg:px-14 xl:px-16">
        <motion.a
          href="#how"
          {...rise(0.7)}
          className="hidden items-center gap-3 text-[11px] uppercase tracking-[0.24em] text-oat/60 transition hover:text-oat sm:flex"
        >
          <span className="relative block h-9 w-5 rounded-full border border-oat/40">
            <motion.span className="absolute left-1/2 top-1.5 h-1.5 w-1 -translate-x-1/2 rounded-full bg-oat" animate={{ y: [0, 12, 0], opacity: [1, 0.2, 1] }} transition={{ duration: 1.8, repeat: Infinity }} />
          </span>
          Scroll
        </motion.a>
        <HeroVideoCaption index={clip} />
      </div>
    </section>
  );
}
