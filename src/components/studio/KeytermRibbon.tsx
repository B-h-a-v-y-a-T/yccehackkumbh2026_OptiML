import { AnimatePresence, motion } from 'framer-motion';
import { Sparkles } from 'lucide-react';
import { cn } from '../../lib/cn';

interface Props {
  topic: string;
  keyterms: string[];
  enabled: boolean;
}

export function KeytermRibbon({ topic, keyterms, enabled }: Props) {
  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-b px-5">
      <div className="flex shrink-0 items-center gap-2">
        <Sparkles size={14} className={enabled ? 'text-dusk' : 'text-muted'} />
        <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted">Boosted</span>
        <AnimatePresence mode="wait">
          <motion.span
            key={topic}
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 6 }}
            className="hidden max-w-[220px] truncate text-[12.5px] font-medium xl:inline"
          >
            {topic}
          </motion.span>
        </AnimatePresence>
      </div>
      <div className="no-scrollbar mask-fade-x relative flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-1">
        <AnimatePresence mode="popLayout" initial={false}>
          {keyterms.length === 0 && (
            <motion.span key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="pl-3 text-[12.5px] text-muted">
              Keyterms appear here as soon as a topic is detected…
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
                'shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 font-mono text-[11.5px] ring-1 ring-inset first:ml-3',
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
