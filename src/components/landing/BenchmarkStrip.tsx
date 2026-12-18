import { motion } from 'framer-motion';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { BENCHMARKS, EVAL_SOURCE } from '../../data/benchmarks';
import { BrandMark } from '../common/BrandMark';
import { CountUp } from '../common/CountUp';
import { Photo } from '../common/Photo';
import { Reveal } from '../common/Reveal';
import { SectionHeading } from './SectionHeading';

/** "684 ms" → { to: 684, decimals: 0, suffix: ' ms' } */
function parseMetric(v: string) {
  const m = v.match(/^([\d.]+)(.*)$/);
  if (!m) return null;
  return { to: parseFloat(m[1]), decimals: m[1].includes('.') ? m[1].split('.')[1].length : 0, suffix: m[2] };
}

function Metric({ value, className }: { value: string; className: string }) {
  const p = parseMetric(value);
  return p ? <CountUp to={p.to} decimals={p.decimals} suffix={p.suffix} className={className} /> : <span className={className}>{value}</span>;
}

export function BenchmarkStrip({ onLaunch }: { onLaunch: () => void }) {
  return (
    <>
      <section id="benchmarks" className="mx-auto max-w-7xl px-6 py-24 lg:px-10">
        <SectionHeading eyebrow="Benchmarks" title={<>Measured, <em className="text-tomato">not promised.</em></>} sub={EVAL_SOURCE} />
        <div className="grid gap-5 md:grid-cols-3">
          {BENCHMARKS.map((b, i) => (
            <Reveal key={b.id} delay={i * 0.1}>
              <div className="group h-full rounded-[26px] border border-dusk/15 bg-panel p-7 shadow-card transition hover:-translate-y-1 hover:shadow-[0_30px_60px_-30px_rgba(35,49,64,0.45)]">
                <div className="flex items-center justify-between">
                  <span className="text-[14px] font-medium text-dusk dark:text-oat">{b.label}</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-dusk/10 px-2.5 py-1 font-mono text-[11px] text-dusk dark:text-dusk-300">
                    <CheckCircle2 size={11} /> {b.target}
                  </span>
                </div>
                <div className="mt-6 flex items-end gap-6">
                  <div>
                    <div className="font-mono text-[10.5px] uppercase tracking-wider text-muted">{b.primary.label}</div>
                    <Metric value={b.primary.value} className="font-serif text-[54px] font-light leading-none tracking-tight text-tomato" />
                  </div>
                  {b.secondary && (
                    <div className="pb-1.5">
                      <div className="font-mono text-[10.5px] uppercase tracking-wider text-muted">{b.secondary.label}</div>
                      <Metric value={b.secondary.value} className="font-mono text-[20px] text-ink/70" />
                    </div>
                  )}
                </div>
                <div className="mt-6 h-1.5 overflow-hidden rounded-full bg-oat-400/60 dark:bg-white/10">
                  <motion.div
                    className="h-full rounded-full bg-gradient-to-r from-dusk to-tomato"
                    initial={{ width: 0 }}
                    whileInView={{ width: `${Math.round(b.fill * 100)}%` }}
                    viewport={{ once: true }}
                    transition={{ duration: 1.4, delay: 0.2 + i * 0.12, ease: [0.22, 1, 0.36, 1] }}
                  />
                </div>
                <p className="mt-4 text-[13px] text-muted">{b.note}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* final CTA: slate block + circular photo */}
      <section className="px-4 pb-16 sm:px-6 lg:px-10">
        <Reveal>
          <div className="relative mx-auto max-w-7xl overflow-hidden rounded-[36px] bg-dusk px-8 py-16 text-oat sm:px-14 lg:py-20">
            <div aria-hidden className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-tomato/25 blur-3xl" />
            <div className="relative grid items-center gap-12 lg:grid-cols-[1.2fr_1fr]">
              <div>
                <div className="flex items-center gap-3 text-[11px] uppercase tracking-[0.28em] text-oat/70">
                  <span className="h-px w-6 bg-tomato" /> Free live demo · runs in your browser
                </div>
                <h2 className="mt-5 font-serif text-[clamp(2.3rem,4.8vw,4rem)] font-light leading-[1.04] tracking-[-0.02em]">
                  Your doubt, your language, <em className="text-tomato-400">right now.</em>
                </h2>
                <p className="mt-5 max-w-lg text-[16px] leading-relaxed text-oat/75">
                  Open the live studio — no sign-up. Try a Hinglish DSA doubt, interrupt the tutor mid-sentence, and watch the telemetry.
                </p>
                <motion.button
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.97 }}
                  onClick={onLaunch}
                  className="group mt-9 inline-flex items-center gap-2.5 rounded-full bg-tomato px-7 py-3.5 text-[15px] font-medium text-white shadow-[0_14px_30px_-10px_rgba(224,64,40,0.9)]"
                >
                  Launch Tutor <ArrowRight size={16} className="transition group-hover:translate-x-1" />
                </motion.button>
              </div>
              <div className="relative mx-auto aspect-square w-full max-w-[380px]">
                <motion.div className="absolute inset-0 rounded-full border border-dashed border-oat/25" animate={{ rotate: 360 }} transition={{ duration: 60, repeat: Infinity, ease: 'linear' }} />
                <Photo name="classroom" width={800} className="absolute inset-[7%] rounded-full ring-4 ring-oat/15" />
                <motion.span
                  animate={{ y: [0, -8, 0] }}
                  transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
                  className="indic absolute -left-2 bottom-10 rounded-full bg-oat px-4 py-2 text-[13px] text-dusk shadow-lg"
                >
                  “Ek baar aur samjhao?” 🙋
                </motion.span>
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      <footer className="border-t border-dusk/15">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-7 text-[13px] text-muted lg:px-10">
          <span className="flex items-baseline gap-3">
            <BrandMark />
            <span className="font-serif text-[15px] italic text-ink/80 dark:text-oat/80">
              Ask all day. <span className="text-tomato">Learn all night.</span>
            </span>
          </span>
          <span className="indic">हिन्दी · मराठी · தமிழ் — with English, the way India studies.</span>
          <span className="font-mono text-[11px]">UI demo build · photos via Unsplash</span>
        </div>
      </footer>
    </>
  );
}
