import { AnimatePresence, motion } from 'framer-motion';
import { useCallback } from 'react';
import type { MutableRefObject } from 'react';
import type { OrbState } from '../../lib/sessionReducer';
import { demoSpeechMetrics } from '../../lib/audio';
import type { VoiceAgentMode } from '../../types/voice';
import { VoiceAgentOrb } from './VoiceAgentOrb';

/** Orb states VaniSTEM renders; PROCESSING = end-of-speech → first tutor audio. */
export type VaniOrbState = OrbState | 'PROCESSING';

export const ORB_COLORS: Record<VaniOrbState, string> = {
  IDLE: '#94A3B8',
  LISTENING: '#485E75',
  PROCESSING: '#485E75',
  SPEAKING: '#E04028',
  BARGE_IN: '#E0336E',
};

const MODE: Record<VaniOrbState, VoiceAgentMode> = {
  IDLE: 'idle',
  LISTENING: 'listening',
  PROCESSING: 'processing',
  SPEAKING: 'speaking',
  BARGE_IN: 'listening',
};

interface Props {
  state: VaniOrbState;
  size: number;
  /** Live 0‥1 level (mock session). Falls back to a natural speech cadence. */
  levelRef?: MutableRefObject<number>;
  /** Real microphone analyser; drives the listening ring when present. */
  micAnalyser?: AnalyserNode | null;
  className?: string;
  /** Force a look; defaults to the app theme. */
  appearance?: 'light' | 'dark';
}

// Light mode ring: slate ink tube, tomato while the tutor is about to speak, rose on barge-in.
const LIGHT_EMOTIONS = {
  calm: { r: 224, g: 64, b: 40 },
  negative: { r: 224, g: 51, b: 110 },
  positive: { r: 72, g: 94, b: 117 },
};

/**
 * VaniSTEM adapter around the ported `VoiceAgentOrb`:
 * listening/idle/processing → `voice-ring` ribbon, speaking → WebGL sphere,
 * barge-in → ring snaps back with a rose "negative" tint plus a cutoff flash.
 */
export function VaniVoiceOrb({ state, size, levelRef, micAnalyser = null, className, appearance }: Props) {
  // Original OptiML look in both themes; set `appearance="light"` to opt into the oat/ink variant.
  const light = appearance === 'light';
  const level = useCallback(() => {
    if (levelRef) return levelRef.current;
    const t = performance.now() / 1000;
    if (state === 'SPEAKING') return demoSpeechMetrics(t, true).level;
    if (state === 'BARGE_IN') return 0.9;
    if (state === 'LISTENING') return demoSpeechMetrics(t * 0.9 + 3, true).level * 0.75;
    return 0;
  }, [levelRef, state]);

  return (
    <div className={className} style={{ position: 'relative', width: size, height: size }}>
      <VoiceAgentOrb
        mode={MODE[state]}
        size={size}
        listeningAnalyser={micAnalyser}
        listeningLevel={micAnalyser ? undefined : level}
        speakingLevel={level}
        emotion={state === 'BARGE_IN' ? 'negative' : light ? 'calm' : null}
        sensitivity={1.35}
        hoverBend
        sphereStyle={{ palette: light ? 'vaniLight' : 'vani' }}
        sphereAppearance={light ? 'light' : 'dark'}
        ringType={light ? 'signal' : 'ring'}
        ringTheme={light ? 'light' : 'dark'}
        ringColor={light ? '#36495E' : undefined}
        emotionColors={light ? LIGHT_EMOTIONS : undefined}
      />
      <AnimatePresence>
        {state === 'BARGE_IN' && (
          <motion.span
            key="barge"
            aria-hidden
            className="pointer-events-none absolute inset-[8%] rounded-full border-[3px] border-[#E0336E]"
            initial={{ scale: 0.85, opacity: 1 }}
            animate={{ scale: 1.5, opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
