// Ported from B-h-a-v-y-a-T/yccehackkumbh2026_OptiML (main, commit 2e094c6). Change: theme follows the app (`auto`).
import { VoiceOrb, VoiceRing, type OrbTheme, type VoiceOrbProps, type VoiceOrbType, type VoiceOrbEmotion, type VoiceOrbState, type VoiceRingType } from 'voice-ring';

export interface ListeningRingProps {
  size?: number;
  state?: VoiceOrbState;
  /** `ring`/`mono` = VoiceRing; any other voice-ring orb type renders `VoiceOrb` (VaniSTEM light mode). */
  type?: VoiceRingType | VoiceOrbType;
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
  /** `auto` reads the app's `.dark` class. */
  theme?: OrbTheme;
  /** Ink tint (`mono` ring) and emotion colour overrides. */
  color?: string;
  emotionColors?: VoiceOrbProps['emotionColors'];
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
  theme = 'auto',
  color,
  emotionColors,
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
      {type === 'ring' || type === 'mono' ? (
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
        theme={theme}
        color={color}
        emotionColors={emotionColors}
      />
      ) : (
        <VoiceOrb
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
          theme={theme}
          color={color}
          emotionColors={emotionColors}
          saturation={1.6}
          neutral={0.55}
        />
      )}
    </div>
  );
}
