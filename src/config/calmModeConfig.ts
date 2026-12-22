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

export type CalmFeatureKey = 'terminator_enabled' | 'sensory_calm_mode' | 'literal_direct_mode' | 'one_step_captions' | 'roadmap_enabled';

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
  one_step_captions: true,
  roadmap_enabled: true,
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
  {
    key: 'one_step_captions',
    label: 'One Step at a Time + Live Captions',
    description: 'Short 1–2 sentence steps with synced captions that stay on screen until you advance',
    phase: 2,
  },
  {
    key: 'roadmap_enabled',
    label: 'Predictable Lesson Roadmap',
    description: '4-step progress bar (Big Idea → Formula → Example → Quick Check) with calm whiteboard heads-ups',
    phase: 3,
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

/** "Take a break Edi" voice pause: always on, independent of Calm Mode. */
export const BREAK_MODE_CONFIG = {
  settingsNote: '“Take a break Edi” voice pause is always active.',
  heading: 'On a Break',
  subtitle: "Your whiteboard and progress are saved. Say 'Hey Edi' or tap Resume whenever you're ready.",
  resumeLabel: 'Resume Session',
  resumeAction: 'resume_from_break',
  triggerAction: 'trigger_break',
} as const;

/** Predictable Lesson Roadmap: the fixed 4 steps (mirrors voice_full/stem_brain/roadmap.py). */
export const ROADMAP_STEPS = [
  { id: 'big_idea', index: 0, label: 'Big Idea', hint: 'Core concept in plain words' },
  { id: 'formula', index: 1, label: 'Formula', hint: 'Key rule or equation on the board' },
  { id: 'example', index: 2, label: 'Example', hint: 'Worked step-by-step walkthrough' },
  { id: 'quick_check', index: 3, label: 'Quick Check', hint: 'One short check question' },
] as const;

/** One Step at a Time: the Next Step button (Phase 3's lesson roadmap advances on it too). */
export const NEXT_STEP_CONFIG = {
  label: 'Next Step →',
  action: 'next_step_request',
} as const;
