import { Mic, Waves } from 'lucide-react';
import { motion } from 'framer-motion';
import type { RecoveryPromptCard } from '../../types/rtvi';
import { CardShell } from './CardShell';
import { cn } from '../../lib/cn';

/** Renders "[uncertain]" spans as dashed amber highlights. */
function Heard({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]]+\])/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('[') ? (
          <span key={i} className="mx-0.5 rounded bg-tomato/10 px-1 text-tomato-600 underline decoration-tomato/60 decoration-dashed underline-offset-4 dark:text-tomato-400">
            {p.slice(1, -1)}
          </span>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

interface Props {
  card: RecoveryPromptCard;
  size?: 'sm' | 'lg';
  onChoose?: (optionId: string) => void;
}

export function RecoveryPromptView({ card, size = 'lg', onChoose }: Props) {
  const lg = size === 'lg';
  return (
    <CardShell icon={Waves} kind="recovery_prompt" title={card.title} size={size} accent="rose">
      <div className="flex h-full flex-col justify-center gap-5">
        <div className="rounded-xl border border-dashed bg-sunken/60 px-4 py-3">
          <div className="mb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">ASR heard · low confidence</div>
          <div className={cn('indic', lg ? 'text-[16px]' : 'text-[12.5px]')}><Heard text={card.heard} /></div>
        </div>
        <p className={cn('indic text-center font-medium text-balance', lg ? 'text-[clamp(1.1rem,1.8vw,1.5rem)]' : 'text-[13px]')}>{card.question}</p>
        <div className={cn('grid gap-3', lg ? 'grid-cols-2' : 'grid-cols-2')}>
          {card.options.map((o, i) => (
            <motion.button
              key={o.id}
              type="button"
              onClick={() => onChoose?.(o.id)}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 + i * 0.08 }}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              className={cn(
                'group rounded-xl border bg-panel text-left shadow-card transition hover:border-dusk/50 hover:shadow-[0_0_0_3px_rgba(72,94,117,0.12)]',
                lg ? 'px-4 py-3.5' : 'px-3 py-2',
              )}
            >
              <div className="flex items-center gap-2">
                <span className="grid h-5 w-5 place-items-center rounded-md bg-dusk/10 font-mono text-[11px] text-dusk-600 dark:text-dusk-300">{i + 1}</span>
                <span className={cn('font-medium', lg ? 'text-[15px]' : 'text-[12px]')}>{o.label}</span>
              </div>
              {lg && (
                <div className="mt-1.5 flex items-center gap-1.5 pl-7 text-[12px] text-muted">
                  <Mic size={11} /> say {o.say}
                </div>
              )}
            </motion.button>
          ))}
        </div>
      </div>
    </CardShell>
  );
}
