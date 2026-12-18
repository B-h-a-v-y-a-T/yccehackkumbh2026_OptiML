import type { VoiceOrbEmotion, VoiceOrbState, VoiceRingType } from 'voice-ring';

export type VoiceAgentMode = VoiceOrbState; // 'idle' | 'listening' | 'processing' | 'speaking'

/** `vani` = VaniSTEM brand (Tomato Red / Slate Blue / Oat White); others are the original presets. */
export type SpeakingPaletteId = 'vani' | 'vaniLight' | 'aurora' | 'cobalt' | 'coral' | 'emerald';

export interface AudioMetrics {
  /** Overall normalized amplitude 0..1 */
  level: number;
  /** Low-frequency energy 0..1 (warmth / fundamental) */
  low: number;
  /** Mid-frequency energy 0..1 (vocal formants) */
  mid: number;
  /** High-frequency energy 0..1 (sibilance / air) */
  high: number;
}

export interface SpeakingSphereStyle {
  palette: SpeakingPaletteId;
  /** Surface wave deformation multiplier (0..2) */
  turbulence: number;
  /** Outer glass Fresnel & iridescence intensity (0..2) */
  glassRim: number;
  /** Inner fluid energy core brightness (0..2) */
  coreGlow: number;
  /** Particle aura density multiplier (0..1) */
  particles: number;
  /** Animation speed multiplier (0.2..2) */
  speed: number;
}

export interface ListeningRingConfig {
  ringType: VoiceRingType;
  emotion: VoiceOrbEmotion | null;
  sensitivity: number;
  hoverBend: boolean;
}
