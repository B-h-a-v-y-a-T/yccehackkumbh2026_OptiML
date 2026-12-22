import { Check } from 'lucide-react';
import { cn } from '../../lib/cn';

interface Step {
  id: string;
  index: number;
  label: string;
  hint: string;
}

interface Props {
  topicLabel: string | null;
  steps: readonly Step[];
  currentIndex: number;
  completed: boolean;
}

/**
 * Predictable Lesson Roadmap: a calm, static 4-step bar above the whiteboard.
 * Done steps get a check, the current step is outlined, upcoming steps stay muted.
 * No motion at all, so it fits Sensory-Calm without extra rules.
 */
export function LessonRoadmapStrip({ topicLabel, steps, currentIndex, completed }: Props) {
  const current = steps[currentIndex];
  return (
    <nav
      aria-label={`Lesson roadmap${topicLabel ? ` for ${topicLabel}` : ''}`}
      className="mb-1.5 flex shrink-0 items-center gap-2 overflow-x-auto px-1 no-scrollbar"
    >
      {topicLabel && (
        <span className="shrink-0 truncate font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted">
          {topicLabel}
        </span>
      )}
      <ol className="flex min-w-0 flex-1 items-center gap-1.5">
        {steps.map((s) => {
          const done = completed || s.index < currentIndex;
          const isCurrent = !completed && s.index === currentIndex;
          return (
            <li
              key={s.id}
              aria-current={isCurrent ? 'step' : undefined}
              title={s.hint}
              className={cn(
                'flex min-w-0 flex-1 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px]',
                isCurrent && 'border-dusk bg-dusk/10 font-semibold text-ink dark:border-dusk-400',
                done && 'border-transparent bg-sunken text-ink',
                !isCurrent && !done && 'bg-panel text-muted',
              )}
            >
              <span
                className={cn(
                  'grid h-4 w-4 shrink-0 place-items-center rounded-full text-[10px] font-semibold',
                  done ? 'bg-dusk text-white' : isCurrent ? 'border border-dusk text-dusk-600 dark:text-dusk-300' : 'border border-line',
                )}
                aria-hidden
              >
                {done ? <Check size={10} strokeWidth={3} /> : s.index + 1}
              </span>
              <span className="truncate">{s.label}</span>
            </li>
          );
        })}
      </ol>
      <span className="sr-only" aria-live="polite">
        {completed ? 'All 4 steps done' : current ? `Step ${currentIndex + 1} of ${steps.length}: ${current.label}` : ''}
      </span>
    </nav>
  );
}
