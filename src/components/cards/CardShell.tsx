import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

interface Props {
  icon: LucideIcon;
  kind: string;
  title: string;
  accent?: 'tomato' | 'dusk' | 'rose';
  size?: 'sm' | 'lg';
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}

const accentText = {
  tomato: 'text-tomato',
  dusk: 'text-dusk dark:text-dusk-300',
  rose: 'text-rose',
};

/** Common header + body frame for all four STEM card types. */
export function CardShell({ icon: Icon, kind, title, accent = 'tomato', size = 'lg', right, children, className }: Props) {
  return (
    <div className={cn('flex h-full min-h-0 flex-col', className)}>
      <div className={cn('flex items-center gap-3', size === 'lg' ? 'mb-5' : 'mb-3')}>
        <span className={cn('grid shrink-0 place-items-center rounded-lg bg-ink/[0.04] dark:bg-white/[0.06]', size === 'lg' ? 'h-8 w-8' : 'h-6 w-6', accentText[accent])}>
          <Icon size={size === 'lg' ? 16 : 13} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">{kind}</div>
          <div className={cn('truncate font-medium', size === 'lg' ? 'text-[15px]' : 'text-[13px]')}>{title}</div>
        </div>
        {right}
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
