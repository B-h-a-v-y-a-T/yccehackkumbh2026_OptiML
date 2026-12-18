import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { CaptionState } from '../../lib/sessionReducer';
import { ORB_COLORS, VaniVoiceOrb } from '../voice/VaniVoiceOrb';
import type { VaniOrbState } from '../voice/VaniVoiceOrb';
import { cn } from '../../lib/cn';

interface Props {
  orb: VaniOrbState;
  levelRef: MutableRefObject<number>;
  /** Real mic analyser when the student enabled their microphone. */
  micAnalyser?: AnalyserNode | null;
  caption: CaptionState;
  muted: boolean;
  ended: boolean;
}

const LABEL: Record<VaniOrbState, string> = {
  IDLE: 'Idle',
  LISTENING: 'Listening',
  PROCESSING: 'Thinking',
  SPEAKING: 'Speaking',
  BARGE_IN: 'Barge-in',
};

/** Keep the newest words visible as the caption streams. */
const tail = (t: string, n = 92) => (t.length > n ? '…' + t.slice(t.length - n).replace(/^\S*\s/, '') : t);

/** Audio-reactive orb with a compact two-line live caption. */
/** Orb canvas size: the WebGL/canvas layers need a pixel size, so pick it from the viewport height. */
function useOrbSize() {
  const pick = () => (window.innerHeight < 800 ? 116 : window.innerHeight < 960 ? 148 : 176);
  const [size, setSize] = useState(pick);
  useEffect(() => {
    const on = () => setSize(pick());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return size;
}

export function OrbStage({ orb, levelRef, micAnalyser, caption, muted, ended }: Props) {
  const size = useOrbSize();
  const label = ended ? 'Ended' : muted && orb !== 'SPEAKING' ? 'Mic muted' : LABEL[orb];
  return (
    <div className="flex shrink-0 flex-col items-center gap-2">
      <div className="relative flex items-center justify-center">
        <VaniVoiceOrb state={orb} levelRef={micAnalyser && orb === 'LISTENING' ? undefined : levelRef} micAnalyser={micAnalyser} size={size} />
        <motion.span
          key={label}
          initial={{ opacity: 0, x: -4 }}
          animate={{ opacity: 1, x: 0 }}
          className="absolute left-full ml-5 whitespace-nowrap rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em]"
          style={{ color: ORB_COLORS[orb], background: `${ORB_COLORS[orb]}1A` }}
        >
          {label}
        </motion.span>
      </div>

      <div className="w-full max-w-3xl space-y-0.5 text-center" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.p
            key={caption.student ? (caption.student.interim ? 'i' : 'f') : 'none'}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className={cn('indic truncate text-[14px]', caption.student?.interim ? 'italic text-muted' : 'text-ink/70')}
          >
            <span className="mr-2 font-mono text-[10px] not-italic uppercase tracking-[0.14em] text-muted">You</span>
            {(caption.student && tail(caption.student.text)) || <span className="text-muted/60">…</span>}
          </motion.p>
        </AnimatePresence>
        <p className="indic truncate text-[16.5px] font-medium">
          <span className="mr-2 font-mono text-[10px] font-normal uppercase tracking-[0.14em] text-tomato-600 dark:text-tomato-400">Tutor</span>
          {(caption.tutor && tail(caption.tutor.text)) || <span className="font-normal text-muted/60">…</span>}
          {caption.tutor?.streaming && <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse bg-tomato" />}
        </p>
      </div>
    </div>
  );
}
