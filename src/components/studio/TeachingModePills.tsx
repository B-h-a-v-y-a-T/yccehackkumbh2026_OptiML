import { AnimatePresence, motion } from 'framer-motion';
import { BookOpen, GraduationCap, Lightbulb, MessageCircleQuestion, Shapes, Sprout, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { TeachingPersonality } from '../../types/rtvi';
import { cn } from '../../lib/cn';

export const PERSONALITY_META: Record<TeachingPersonality, { label: string; icon: LucideIcon }> = {
  intuition: { label: 'Intuition', icon: Lightbulb },
  analogy: { label: 'Analogy', icon: Shapes },
  exam_shortcut: { label: 'Exam Shortcut', icon: Zap },
  beginner: { label: 'Beginner', icon: Sprout },
  professor: { label: 'Professor', icon: GraduationCap },
};

/** Live teaching personality + Socratic badge, driven by `mode_update`. */
export function TeachingModePills({ personality, socratic }: { personality: TeachingPersonality; socratic: boolean }) {
  const meta = PERSONALITY_META[personality] ?? { label: personality, icon: BookOpen };
  const Icon = meta.icon;
  return (
    <div className="flex items-center rounded-full border bg-panel p-1 shadow-card" aria-label="Teaching mode">
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={personality}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.22 }}
          className="inline-flex items-center gap-1.5 rounded-full bg-dusk/10 px-2.5 py-1 text-[12px] font-medium text-dusk-600 dark:text-dusk-300"
          title="Teaching personality"
        >
          <Icon size={13} /> {meta.label}
        </motion.span>
      </AnimatePresence>
      <motion.span
        key={String(socratic)}
        initial={{ scale: 0.9, opacity: 0.4 }}
        animate={{ scale: 1, opacity: 1 }}
        className={cn(
          'ml-1 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10.5px] uppercase tracking-[0.1em]',
          socratic ? 'bg-tomato text-white' : 'text-muted',
        )}
        title="Socratic mode: the tutor answers with guiding questions"
      >
        <MessageCircleQuestion size={12} /> Socratic: {socratic ? 'ON' : 'OFF'}
      </motion.span>
    </div>
  );
}
