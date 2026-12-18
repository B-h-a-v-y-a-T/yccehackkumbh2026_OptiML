import { cn } from '../../lib/cn';

/** Serif wordmark with a tomato dot. Line-height leaves room below the letters so it never looks clipped. */
export function BrandMark({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-baseline pb-[0.12em] font-serif text-[30px] font-normal leading-[1.15] tracking-[-0.02em] text-ink',
        className,
      )}
    >
      {compact ? 'S' : 'STEMina'}
      <span className="ml-[3px] inline-block h-[8px] w-[8px] rounded-full bg-tomato" />
    </span>
  );
}
