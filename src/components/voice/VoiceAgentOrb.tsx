// Ported from B-h-a-v-y-a-T/yccehackkumbh2026_OptiML (main, commit 2e094c6).
import { useEffect, useState } from 'react';
import type { OrbTheme, VoiceOrbEmotion, VoiceOrbProps, VoiceOrbType, VoiceRingType } from 'voice-ring';
import type { SpeakingSphereStyle, VoiceAgentMode } from '../../types/voice';
import { ListeningRing } from './ListeningRing';
import { SpeakingSphere } from './SpeakingSphere';

export interface VoiceAgentOrbProps {
  /** Current voice agent state: 'listening' shows VoiceRing; 'speaking' shows SpeakingSphere */
  mode: VoiceAgentMode;
  /** Square canvas size in CSS px */
  size?: number;
  /** Microphone MediaStream for Listening state */
  listeningStream?: MediaStream | null;
  /** Optional AnalyserNode for Listening state */
  listeningAnalyser?: AnalyserNode | null;
  /** Optional 0..1 level or getter for Listening state */
  listeningLevel?: number | (() => number);
  /** Optional AnalyserNode for Speaking state (e.g. from TTS <audio> element or WebRTC) */
  speakingAnalyser?: AnalyserNode | null;
  /** Optional 0..1 level or getter for Speaking state */
  speakingLevel?: number | (() => number);
  /** Listening ring type ('ring' spectrum or 'mono' dual loop) */
  ringType?: VoiceRingType | VoiceOrbType;
  /** Shared emotion accent across both animations */
  emotion?: VoiceOrbEmotion | null;
  /** Input sensitivity multiplier */
  sensitivity?: number;
  /** Noise gate threshold for ListeningRing */
  threshold?: number;
  /** Enable pointer hover membrane bend on ListeningRing while idle/processing */
  hoverBend?: boolean | number;
  /** Customize SpeakingSphere shader appearance */
  sphereStyle?: Partial<SpeakingSphereStyle>;
  /** Pause both animations */
  paused?: boolean;
  /** Ring theme / ink tint / emotion colours, and sphere appearance (VaniSTEM additions). */
  ringTheme?: OrbTheme;
  ringColor?: string;
  emotionColors?: VoiceOrbProps['emotionColors'];
  sphereAppearance?: 'dark' | 'light';
  /** Live smoothed level callback (0..1) */
  onLevel?: (level: number) => void;
}

/**
 * Unified Voice Agent orb that transitions smoothly between:
 * - Listening / Idle / Processing -> `VoiceRing` (libraries.dev/voice-ring)
 * - Speaking -> `SpeakingSphere` (Three.js GLSL 3D voice sphere)
 */
export function VoiceAgentOrb({
  mode,
  size = 290,
  listeningStream = null,
  listeningAnalyser = null,
  listeningLevel,
  speakingAnalyser = null,
  speakingLevel,
  ringType = 'ring',
  emotion = null,
  sensitivity = 1.2,
  threshold = 0.015,
  hoverBend = true,
  sphereStyle,
  paused = false,
  onLevel,
  ringTheme = 'auto',
  ringColor,
  emotionColors,
  sphereAppearance = 'dark',
}: VoiceAgentOrbProps) {
  const isSpeaking = mode === 'speaking';

  // Delay pausing the hidden layer until its fade-out completes so transitions feel seamless
  const [ringPaused, setRingPaused] = useState(isSpeaking);
  const [spherePaused, setSpherePaused] = useState(!isSpeaking);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setRingPaused(isSpeaking);
      setSpherePaused(!isSpeaking);
    }, 460);
    if (!isSpeaking) setRingPaused(false);
    if (isSpeaking) setSpherePaused(false);
    return () => window.clearTimeout(timer);
  }, [isSpeaking]);

  return (
    <div
      className="va-orb-stack"
      style={{
        width: size,
        height: size,
        position: 'relative',
      }}
    >
      <div
        className="va-orb-layer"
        data-active={!isSpeaking}
        style={{
          opacity: isSpeaking ? 0 : 1,
          transform: isSpeaking ? 'scale(1.08)' : 'scale(1)',
          filter: isSpeaking ? 'blur(8px)' : 'blur(0px)',
          pointerEvents: isSpeaking ? 'none' : 'auto',
        }}
      >
        <ListeningRing
          size={size}
          state={isSpeaking ? 'idle' : mode}
          type={ringType}
          stream={listeningStream}
          analyser={listeningAnalyser}
          level={listeningLevel}
          emotion={emotion}
          sensitivity={sensitivity}
          threshold={threshold}
          hoverBend={hoverBend}
          paused={paused || ringPaused}
          onLevel={!isSpeaking ? onLevel : undefined}
          theme={ringTheme}
          color={ringColor}
          emotionColors={emotionColors}
        />
      </div>

      <div
        className="va-orb-layer"
        data-active={isSpeaking}
        style={{
          opacity: isSpeaking ? 1 : 0,
          transform: isSpeaking ? 'scale(1)' : 'scale(0.84)',
          filter: isSpeaking ? 'blur(0px)' : 'blur(10px)',
          pointerEvents: isSpeaking ? 'auto' : 'none',
        }}
      >
        <SpeakingSphere
          size={size}
          active={isSpeaking}
          analyser={speakingAnalyser}
          level={speakingLevel}
          sensitivity={sensitivity}
          emotion={emotion}
          sphereStyle={sphereStyle}
          paused={paused || spherePaused}
          onLevel={isSpeaking ? onLevel : undefined}
          appearance={sphereAppearance}
        />
      </div>
    </div>
  );
}
