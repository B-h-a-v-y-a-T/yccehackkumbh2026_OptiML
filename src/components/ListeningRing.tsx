import { VoiceRing, type VoiceOrbEmotion, type VoiceOrbState, type VoiceRingType } from 'voice-ring';

export interface ListeningRingProps {
  size?: number;
  state?: VoiceOrbState;
  type?: VoiceRingType;
  stream?: MediaStream | null;
  analyser?: AnalyserNode | null;
  level?: number | (() => number);
  emotion?: VoiceOrbEmotion | null;
  sensitivity?: number;
  threshold?: number;
  hoverBend?: boolean | number;
  direction?: number | (() => number);
  paused?: boolean;
  onLevel?: (level: number) => void;
  className?: string;
}

/**
 * Listening / Idle / Processing animation powered by `voice-ring`
 * (https://libraries.dev/voice-ring).
 */
export function ListeningRing({
  size = 280,
  state = 'listening',
  type = 'ring',
  stream = null,
  analyser = null,
  level,
  emotion = null,
  sensitivity = 1.2,
  threshold = 0.015,
  hoverBend = true,
  direction,
  paused = false,
  onLevel,
  className,
}: ListeningRingProps) {
  return (
    <div
      className={className}
      style={{
        width: size,
        height: size,
        display: 'grid',
        placeItems: 'center',
      }}
    >
      <VoiceRing
        type={type}
        size={size}
        state={state}
        stream={stream}
        analyser={analyser}
        level={level}
        emotion={emotion}
        sensitivity={sensitivity}
        threshold={threshold}
        hoverBend={hoverBend}
        direction={direction}
        paused={paused}
        onLevel={onLevel}
        theme="dark"
      />
    </div>
  );
}
