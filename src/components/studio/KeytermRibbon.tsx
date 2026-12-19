import { AnimatePresence, motion } from 'framer-motion';
import { Sparkles } from 'lucide-react';
import { cn } from '../../lib/cn';

interface Props {
  topic: string;
  keyterms: string[];
  enabled: boolean;
  /** `bar`: full-width strip with a bottom rule. `inline`: compact, for the Studio header. */
  variant?: 'bar' | 'inline';
  className?: string;
}

const WAITING = 'Waiting for a doubt…';

/** Active STEM keyterms from `keyterms_update`: a topic badge plus animated term pills. */
export function KeytermRibbon({ topic, keyterms, enabled, variant = 'bar', className }: Props) {
  const inline = variant === 'inline';
  const hasTopic = topic && topic !== WAITING;
  return (
    <div className={cn('flex min-w-0 items-center gap-2.5 overflow-hidden', inline ? 'h-9' : 'h-12 shrink-0 border-b px-5', className)}>
      <Sparkles size={14} className={cn('shrink-0', enabled ? 'text-dusk' : 'text-muted')} />
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={topic}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.22 }}
          title={topic}
          className={cn(
            'min-w-0 shrink truncate rounded-full px-2.5 py-1 text-[12px] font-medium',
            inline ? 'max-w-[190px]' : 'max-w-[240px]',
            hasTopic ? 'bg-dusk text-white shadow-[0_6px_16px_-8px_rgba(72,94,117,0.8)]' : 'bg-ink/[0.04] text-muted dark:bg-white/5',
          )}
        >
          {hasTopic ? topic : 'No topic yet'}
        </motion.span>
      </AnimatePresence>
      <div className="no-scrollbar mask-fade-x relative flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-1">
        <AnimatePresence mode="popLayout" initial={false}>
          {keyterms.length === 0 && (
            <motion.span key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="whitespace-nowrap pl-1 text-[12px] text-muted">
              Keyterms appear as soon as a topic is detected…
            </motion.span>
          )}
          {keyterms.map((k, i) => (
            <motion.span
              key={`${topic}-${k}`}
              layout
              initial={{ opacity: 0, y: 10, scale: 0.9 }}
              animate={{ opacity: enabled ? 1 : 0.4, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.9, transition: { duration: 0.15 } }}
              transition={{ delay: i * 0.035, type: 'spring', stiffness: 380, damping: 28 }}
              className={cn(
                'shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 font-mono text-[11.5px] ring-1 ring-inset',
                enabled ? 'bg-dusk/10 text-dusk-600 ring-dusk/25 dark:text-dusk-300' : 'bg-ink/5 text-muted ring-ink/10 line-through decoration-ink/30',
              )}
            >
              {k}
            </motion.span>
          ))}
        </AnimatePresence>
      </div>
      {!enabled && <span className="shrink-0 rounded-full bg-tomato/10 px-2 py-0.5 font-mono text-[10.5px] text-tomato-600 dark:text-tomato-400">boost OFF</span>}
    </div>
  );
}
