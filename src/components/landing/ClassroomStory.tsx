import { motion, useScroll, useTransform } from 'framer-motion';
import { useRef } from 'react';
import { Photo } from '../common/Photo';
import { Reveal } from '../common/Reveal';
import { CountUp } from '../common/CountUp';
import { SectionHeading } from './SectionHeading';

const FACTS = [
  { to: 3, suffix: '', label: 'code-mixed language pairs, auto-detected per turn' },
  { to: 10, suffix: ' dB', label: 'SNR auditorium noise — turn-taking stays stable' },
  { to: 24, suffix: '×7', label: 'a patient tutor for the 11 pm hostel-room doubt' },
];

/** Photo collage with scroll parallax: who VaniSTEM is for. */
export function ClassroomStory() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const yBig = useTransform(scrollYProgress, [0, 1], [60, -60]);
  const ySmall = useTransform(scrollYProgress, [0, 1], [120, -120]);
  const yTiny = useTransform(scrollYProgress, [0, 1], [-40, 80]);
  const rot = useTransform(scrollYProgress, [0, 1], [-6, 6]);

  return (
    <section ref={ref} id="classrooms" className="relative overflow-hidden py-24">
      <div className="mx-auto grid max-w-7xl items-center gap-16 px-6 lg:grid-cols-[1fr_1.15fr] lg:px-10">
        <div>
          <SectionHeading
            align="left"
            eyebrow="Made for India's classrooms"
            title={<>Doubts don't wait for <em className="text-tomato">office hours.</em></>}
            sub="Most students think in their mother tongue and study in English. VaniSTEM meets them in between — in a noisy hostel, a packed lab, or a 200-seat auditorium."
            className="mb-10"
          />
          <div className="space-y-5">
            {FACTS.map((f, i) => (
              <Reveal key={f.label} delay={0.1 * i}>
                <div className="flex items-baseline gap-5 border-t border-dusk/15 pt-5">
                  <CountUp to={f.to} suffix={f.suffix} className="w-36 shrink-0 whitespace-nowrap font-serif text-[40px] font-light leading-none text-tomato" />
                  <p className="text-[15px] leading-relaxed text-ink/80">{f.label}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>

        <div className="relative h-[560px]">
          {/* big circular plate photo, like the reference */}
          <motion.div style={{ y: yBig }} className="absolute right-0 top-0 h-[430px] w-[430px] max-w-full">
            <Photo name="groupStudy" width={900} className="h-full w-full rounded-full shadow-[0_40px_80px_-40px_rgba(35,49,64,0.6)] ring-8 ring-oat-200 dark:ring-[#1A1D24]" />
            <motion.div
              style={{ rotate: rot }}
              className="absolute -left-4 top-10 grid h-24 w-24 place-items-center rounded-full bg-tomato text-center text-white shadow-[0_14px_30px_-10px_rgba(224,64,40,0.8)]"
            >
              <div className="leading-tight">
                <div className="font-serif text-[22px]">11 pm</div>
                <div className="text-[10px] opacity-90">hostel doubt</div>
              </div>
            </motion.div>
          </motion.div>

          <motion.div style={{ y: ySmall }} className="absolute bottom-6 left-0 w-[46%]">
            <Photo name="classroomGirls" width={700} className="aspect-[4/5] w-full rounded-[28px] shadow-[0_30px_60px_-30px_rgba(35,49,64,0.6)] ring-8 ring-oat-200 dark:ring-[#1A1D24]" />
            <span className="indic absolute -bottom-4 left-6 rounded-full border border-dusk/15 bg-panel px-3.5 py-2 text-[12.5px] shadow-md">
              मराठी + Eng · <b className="font-mono text-dusk dark:text-dusk-300">mr-IN</b>
            </span>
          </motion.div>

          <motion.div style={{ y: yTiny }} className="absolute bottom-24 right-6 w-[34%]">
            <Photo name="headphones" width={500} className="aspect-square w-full rounded-full shadow-[0_24px_50px_-24px_rgba(35,49,64,0.7)] ring-8 ring-oat-200 dark:ring-[#1A1D24]" />
            <span className="absolute -right-2 top-2 rounded-full bg-dusk px-3 py-1.5 font-mono text-[11px] text-oat shadow-md">TTFA 684 ms</span>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
