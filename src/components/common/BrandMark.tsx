import { cn } from '../../lib/cn';

/** Lowercase serif wordmark with a tomato dot, in the reference's style. */
export function BrandMark({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn('inline-flex items-baseline font-serif text-[24px] font-normal leading-none tracking-[-0.02em] text-ink', className)}>
      {compact ? 'v' : 'vanistem'}
      <span className="ml-[2px] inline-block h-[7px] w-[7px] rounded-full bg-tomato" />
    </span>
  );
}
