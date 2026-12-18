import { motion, useScroll, useSpring } from 'framer-motion';
import { useState } from 'react';
import type { PreviewTab } from '../../data/stemContent';
import { Navbar } from './Navbar';
import { Hero } from './Hero';
import { Marquee } from './Marquee';
import { PreviewCard } from './PreviewCard';
import { HowItWorks } from './HowItWorks';
import { ClassroomStory } from './ClassroomStory';
import { SubjectCards } from './SubjectCards';
import { BentoGrid } from './BentoGrid';
import { BenchmarkStrip } from './BenchmarkStrip';
import { SectionHeading } from './SectionHeading';
import { Reveal } from '../common/Reveal';

interface Props {
  onLaunch: (opts?: { demo?: boolean }) => void;
}

export function LandingPage({ onLaunch }: Props) {
  const [tab, setTab] = useState<PreviewTab['id']>('dsa');
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 30 });
  const launch = () => onLaunch();

  return (
    <div className="min-h-screen overflow-x-clip">
      <motion.div aria-hidden className="fixed inset-x-0 top-0 z-50 h-[3px] origin-left bg-tomato" style={{ scaleX: progress }} />
      <Navbar activeLang={tab} onLang={setTab} onLaunch={launch} />
      <main>
        <Hero onStart={launch} onDemo={() => onLaunch({ demo: true })} />
        <Marquee />
        <HowItWorks />

        <section id="preview" className="mx-auto max-w-6xl px-6 py-16 lg:px-10">
          <SectionHeading eyebrow="Interactive preview" title={<>Same doubt. <em className="text-tomato">Three languages.</em></>} sub="Switch tabs to hear how VaniSTEM answers — and watch the matching card morph alongside." />
          <Reveal><PreviewCard active={tab} onChange={setTab} /></Reveal>
        </section>

        <ClassroomStory />
        <SubjectCards onLaunch={launch} />
        <BentoGrid />
        <BenchmarkStrip onLaunch={launch} />
      </main>
    </div>
  );
}
