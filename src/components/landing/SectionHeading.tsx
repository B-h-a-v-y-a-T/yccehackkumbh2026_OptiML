import type { ReactNode } from 'react';
import { Reveal } from '../common/Reveal';
import { cn } from '../../lib/cn';

export function SectionHeading({ eyebrow, title, sub, align = 'center', className }: { eyebrow: string; title: ReactNode; sub?: ReactNode; align?: 'center' | 'left'; className?: string }) {
  return (
    <Reveal className={cn('mb-12', align === 'center' ? 'mx-auto max-w-2xl text-center' : 'max-w-xl', className)}>
      <div className={cn('flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.28em] text-tomato', align === 'center' && 'justify-center')}>
        <span className="h-px w-6 bg-tomato" /> {eyebrow}
      </div>
      <h2 className="mt-4 font-serif text-[clamp(2rem,4vw,3.3rem)] font-light leading-[1.06] tracking-[-0.02em] text-dusk dark:text-oat">{title}</h2>
      {sub && <p className="mt-4 text-[16px] leading-relaxed text-muted">{sub}</p>}
    </Reveal>
  );
}
