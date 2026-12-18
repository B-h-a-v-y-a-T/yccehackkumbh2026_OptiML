import { motion, useScroll, useTransform } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { Katex } from '../common/Katex';
import { SectionHeading } from './SectionHeading';
import { Reveal } from '../common/Reveal';
import { cn } from '../../lib/cn';

function SpeakVisual() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4">
      <div className="flex h-14 items-center gap-[4px]">
        {Array.from({ length: 26 }).map((_, i) => (
          <motion.span
            key={i}
            className="w-[4px] rounded-full bg-dusk"
            animate={{ height: [6, 10 + ((i * 13) % 40), 6] }}
            transition={{ duration: 0.8 + (i % 4) * 0.15, repeat: Infinity, delay: i * 0.04, ease: 'easeInOut' }}
          />
        ))}
      </div>
      <span className="indic rounded-full bg-panel px-3 py-1 text-[12px] shadow-sm">“Dijkstra समझाओ…” · हिन्दी + Eng</span>
    </div>
  );
}

const SENT = ['Dijkstra', 'में', 'priority queue', 'क्यों', 'use', 'करते', 'हैं?'];
const HOT = new Set(['Dijkstra', 'priority queue']);
function UnderstandVisual() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setN((x) => (x + 1) % (SENT.length + 4)), 380);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className="flex h-full flex-wrap content-center items-center justify-center gap-1.5 px-3">
      {SENT.map((w, i) => {
        const shown = i < n;
        const hot = HOT.has(w);
        return (
          <motion.span
            key={w}
            animate={{ opacity: shown ? 1 : 0.15, y: shown ? 0 : 6, scale: shown && hot ? [1, 1.12, 1] : 1 }}
            transition={{ duration: 0.3 }}
            className={cn('indic rounded-full px-2.5 py-1 text-[13.5px]', hot ? 'bg-tomato font-mono text-[12.5px] text-white' : 'text-ink')}
          >
            {w}
          </motion.span>
        );
      })}
      <div className="w-full pt-2 text-center font-mono text-[10.5px] text-muted">keyterms boosted → 2 / 50</div>
    </div>
  );
}

const MORPHS = ['A\\mathbf{v} = \\htmlClass{vs-hl}{\\lambda}\\mathbf{v}', '\\htmlClass{vs-hl}{\\sum V_k} = 0', 'T(n) = \\htmlClass{vs-hl}{O(n \\log n)}'];
function SeeVisual() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setI((x) => (x + 1) % MORPHS.length), 2200);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className="relative grid h-full place-items-center">
      <motion.div
        key={i}
        initial={{ opacity: 0, y: 12, filter: 'blur(6px)' }}
        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
        transition={{ duration: 0.5 }}
        className="rounded-xl border border-dusk/15 bg-panel px-5 py-3 text-[1.25rem] shadow-sm"
      >
        <Katex latex={MORPHS[i]} />
      </motion.div>
    </div>
  );
}

const STEPS = [
  { n: '01', title: 'Speak naturally', body: 'Ask out loud in Hinglish, Marathi-English or Tamil-English. No wake word, no push-to-talk — and you can cut in any time.', Visual: SpeakVisual },
  { n: '02', title: 'It catches the jargon', body: 'Topic detection hot-swaps up to 50 boosted English keyterms, so technical words survive inside Indic speech.', Visual: UnderstandVisual },
  { n: '03', title: 'Hear it. See it.', body: 'First audio in under 900 ms, while a formula, code or curve card morphs on screen in sync with the explanation.', Visual: SeeVisual },
];

export function HowItWorks() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 80%', 'end 60%'] });
  const scaleX = useTransform(scrollYProgress, [0, 1], [0, 1]);

  return (
    <section id="how" className="mx-auto max-w-7xl px-6 py-24 lg:px-10">
      <SectionHeading eyebrow="How it works" title={<>Three beats. <em className="text-tomato">Under a second.</em></>} />
      <div ref={ref} className="relative">
        {/* progress line connecting the steps */}
        <div className="absolute left-[16%] right-[16%] top-[34px] hidden h-px bg-dusk/15 md:block">
          <motion.div className="h-full origin-left bg-tomato" style={{ scaleX }} />
        </div>
        <div className="grid gap-6 md:grid-cols-3">
          {STEPS.map(({ n, title, body, Visual }, i) => (
            <Reveal key={n} delay={i * 0.12}>
              <div className="flex flex-col items-center text-center">
                <div className="relative z-10 grid h-[68px] w-[68px] place-items-center rounded-full border border-dusk/20 bg-canvas font-serif text-[26px] font-light text-tomato">
                  {n}
                </div>
                <div className="mt-6 h-[190px] w-full overflow-hidden rounded-[22px] border border-dusk/10 bg-oat-200/70 dark:bg-white/[0.03]">
                  <Visual />
                </div>
                <h3 className="mt-6 font-serif text-[24px] text-dusk dark:text-oat">{title}</h3>
                <p className="mt-2 max-w-sm text-[14.5px] leading-relaxed text-muted">{body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
