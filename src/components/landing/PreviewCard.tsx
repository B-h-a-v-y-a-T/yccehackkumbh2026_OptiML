import { AnimatePresence, motion } from 'framer-motion';
import { Volume2 } from 'lucide-react';
import { PREVIEW_TABS } from '../../data/stemContent';
import type { PreviewTab } from '../../data/stemContent';
import { CardView } from '../cards/CardView';
import { cn } from '../../lib/cn';

interface Props {
  active: PreviewTab['id'];
  onChange: (id: PreviewTab['id']) => void;
}

export function PreviewCard({ active, onChange }: Props) {
  const tab = PREVIEW_TABS.find((t) => t.id === active)!;
  return (
    <div className="relative rounded-[22px] border bg-panel p-2 shadow-[0_30px_80px_-40px_rgba(20,22,26,0.35)] dark:shadow-[0_30px_80px_-30px_rgba(0,0,0,0.8)]">
      {/* tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-2 pt-1">
        <div className="flex gap-1 rounded-xl bg-sunken p-1" role="tablist">
          {PREVIEW_TABS.map((t) => {
            const on = t.id === active;
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={on}
                onClick={() => onChange(t.id)}
                className={cn('relative rounded-lg px-3 py-1.5 text-[13px] transition', on ? 'text-ink' : 'text-muted hover:text-ink')}
              >
                {on && <motion.span layoutId="preview-tab" className="absolute inset-0 rounded-lg bg-panel shadow-card ring-1 ring-black/5 dark:ring-white/10" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
                <span className="relative font-medium">{t.label}</span>
                <span className="relative ml-1.5 text-[11.5px] text-muted">({t.langLabel})</span>
              </button>
            );
          })}
        </div>
        <span className="hidden items-center gap-2 pr-1 font-mono text-[11px] text-muted sm:flex">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-dusk" /> preview · {tab.langCode}
        </span>
      </div>

      <div className="grid gap-2 md:grid-cols-[0.9fr_1.1fr]">
        {/* spoken bubbles */}
        <div className="relative min-h-[300px] overflow-hidden rounded-2xl bg-sunken/70 p-5">
          <AnimatePresence mode="wait">
            <motion.div
              key={tab.id}
              initial={{ opacity: 0, y: 12, filter: 'blur(4px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: -10, filter: 'blur(4px)' }}
              transition={{ duration: 0.35 }}
              className="flex h-full flex-col gap-4"
            >
              <div className="self-end max-w-[88%]">
                <div className="mb-1 text-right font-mono text-[10px] uppercase tracking-[0.14em] text-muted">Student · spoken</div>
                <div className="indic rounded-2xl rounded-br-md bg-panel px-4 py-2.5 text-[14.5px] shadow-card ring-1 ring-black/[0.03] dark:ring-white/5">{tab.student}</div>
              </div>
              <div className="max-w-[94%]">
                <div className="mb-1 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-tomato-600 dark:text-tomato-400">
                  <Volume2 size={11} /> VaniSTEM · speaking
                </div>
                <div className="indic rounded-2xl rounded-tl-md border border-tomato/25 bg-tomato/[0.07] px-4 py-3 text-[15px] leading-relaxed">
                  {tab.tutor}
                </div>
                <div className="mt-3 flex h-6 items-end gap-[3px] pl-1" aria-hidden>
                  {Array.from({ length: 28 }).map((_, i) => (
                    <motion.span
                      key={i}
                      className="w-[3px] rounded-full bg-tomato/70"
                      animate={{ height: [4, 6 + ((i * 7) % 18), 4] }}
                      transition={{ duration: 0.9 + (i % 5) * 0.12, repeat: Infinity, delay: i * 0.03 }}
                    />
                  ))}
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* synced visual card */}
        <div className="relative h-[300px] overflow-hidden rounded-2xl border bg-panel p-4">
          <AnimatePresence mode="wait">
            <motion.div
              key={tab.id}
              className="h-full"
              initial={{ opacity: 0, scale: 0.97, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98, y: -6 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            >
              <CardView card={tab.card} size="sm" />
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
