import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

type Tone = 'dusk' | 'tomato' | 'rose' | 'neutral';

const tones: Record<Tone, string> = {
  dusk: 'bg-dusk/10 text-dusk-600 ring-dusk/25 dark:text-dusk-300',
  tomato: 'bg-tomato/10 text-tomato-600 ring-tomato/25 dark:text-tomato-400',
  rose: 'bg-rose/10 text-rose ring-rose/25 dark:text-rose-300',
  neutral: 'bg-ink/[0.04] text-ink/70 ring-ink/10 dark:bg-white/5',
};

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset', tones[tone], className)}>
      {children}
    </span>
  );
}
