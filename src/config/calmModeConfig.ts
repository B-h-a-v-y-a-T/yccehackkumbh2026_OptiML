/**
 * Calm Mode (autism accessibility): single source of truth for the feature's name,
 * storage key and preset features. Rename the feature everywhere by editing `LABEL`.
 *
 * Adding a Phase 2 / Phase 3 feature:
 *   1. add its key to `CalmFeatureKey` and a default to `DEFAULT_CALM_PRESET`,
 *   2. append its metadata to `CALM_MODE_FEATURES`,
 *   3. add the same bool field to `AccessibilityConfig` in voice_full/core/accessibility.py.
 * Saved state from older versions is merged over the defaults, so nothing resets.
 */

export type CalmFeatureKey = 'terminator_enabled' | 'sensory_calm_mode' | 'literal_direct_mode';

export type CalmPreset = Record<CalmFeatureKey, boolean>;

export interface CalmModeState {
  master_enabled: boolean;
  preset: CalmPreset;
}

export interface CalmFeatureMeta {
  key: CalmFeatureKey;
  label: string;
  description: string;
  /** Roadmap phase that shipped the feature (Phase 2/3 add entries here). */
  phase: 1 | 2 | 3;
}

export const DEFAULT_CALM_PRESET: CalmPreset = {
  terminator_enabled: true,
  sensory_calm_mode: true,
  literal_direct_mode: true,
};

export const DEFAULT_CALM_MODE_STATE: CalmModeState = {
  master_enabled: false,
  preset: DEFAULT_CALM_PRESET,
};

export const CALM_MODE_FEATURES: readonly CalmFeatureMeta[] = [
  {
    key: 'terminator_enabled',
    label: 'Walkie-Talkie (“done”) Mode',
    description: 'Wait through pauses until you say “done” or click Send',
    phase: 1,
  },
  {
    key: 'sensory_calm_mode',
    label: 'Sensory-Calm UI & Voice',
    description: 'Static status ring, muted colors, no animations, slower tutor voice',
    phase: 1,
  },
  {
    key: 'literal_direct_mode',
    label: 'Literal & Direct Language',
    description: 'Plain, direct explanations with no idioms or vague check-ins',
    phase: 1,
  },
];

const LABEL = 'Calm Mode';

export const CALM_MODE_CONFIG = {
  label: LABEL,
  tooltip: 'Low-stimulation visuals, literal phrasing, and patient pacing',
  storageKey: 'stemina_calm_mode_v1',
  /** RTVI client action the resolved flags are sent with (voice_full/core/accessibility.py). */
  rtviAction: 'set_accessibility_config',
  presetHelpText: `Choose which features turn on when you activate ${LABEL}.`,
  features: CALM_MODE_FEATURES,
} as const;
