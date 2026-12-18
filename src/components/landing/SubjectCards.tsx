import { motion } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
import { Photo } from '../common/Photo';
import type { PhotoKey } from '../../data/images';
import { Reveal } from '../common/Reveal';
import { SectionHeading } from './SectionHeading';

const SUBJECTS: Array<{ photo: PhotoKey; subject: string; lang: string; quote: string; terms: string[] }> = [
  { photo: 'headphones', subject: 'Data Structures & Algorithms', lang: 'हिन्दी + Eng', quote: '“Memoization से fibonacci इतना fast कैसे हो गया?”', terms: ['Memoization', 'Big-O', 'Dijkstra'] },
  { photo: 'breadboard', subject: 'Circuits & Electronics', lang: 'मराठी + Eng', quote: '“हा node वर KCL कसा लावायचा?”', terms: ['KCL', 'Kirchhoff', 'Ohm\'s Law'] },
  { photo: 'chalkboard', subject: 'Linear Algebra & Calculus', lang: 'தமிழ் + Eng', quote: '“Eigenvalue-ஐ graph-ல காட்டுங்க”', terms: ['Eigenvalue', 'Matrix', 'Laplace'] },
];

export function SubjectCards({ onLaunch }: { onLaunch: () => void }) {
  return (
    <section id="subjects" className="mx-auto max-w-7xl px-6 py-24 lg:px-10">
      <SectionHeading eyebrow="Every STEM subject" title={<>One tutor. <em className="text-tomato">Your language.</em></>} sub="Pick a subject, start talking. The keyterm booster and visual cards adapt to the topic on the fly." />
      <div className="grid gap-6 md:grid-cols-3">
        {SUBJECTS.map((s, i) => (
          <Reveal key={s.subject} delay={i * 0.1}>
            <motion.button
              onClick={onLaunch}
              whileHover="hover"
              initial="rest"
              animate="rest"
              className="group block w-full overflow-hidden rounded-[28px] border border-dusk/15 bg-panel text-left shadow-card"
            >
              <div className="relative h-60 overflow-hidden">
                <motion.div variants={{ rest: { scale: 1 }, hover: { scale: 1.07 } }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }} className="h-full w-full">
                  <Photo name={s.photo} width={800} tint className="h-full w-full" />
                </motion.div>
                <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-[#233140]/70 via-transparent to-transparent" />
                <span className="indic absolute left-4 top-4 rounded-full bg-oat/95 px-3 py-1 text-[12px] text-dusk shadow">{s.lang}</span>
                <motion.span
                  variants={{ rest: { rotate: 0, scale: 1 }, hover: { rotate: 45, scale: 1.1 } }}
                  className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full bg-tomato text-white shadow-md"
                >
                  <ArrowUpRight size={17} />
                </motion.span>
                <p className="indic absolute inset-x-5 bottom-4 text-[16px] leading-snug text-oat">{s.quote}</p>
              </div>
              <div className="p-6">
                <h3 className="font-serif text-[22px] leading-tight text-dusk dark:text-oat">{s.subject}</h3>
                <div className="mt-4 flex flex-wrap gap-2">
                  {s.terms.map((t) => (
                    <span key={t} className="rounded-full border border-tomato/30 bg-tomato/[0.07] px-2.5 py-1 font-mono text-[11.5px] text-tomato-600 dark:text-tomato-400">{t}</span>
                  ))}
                </div>
              </div>
            </motion.button>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
