import { MotionConfig } from 'framer-motion';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  CALM_MODE_CONFIG,
  CALM_MODE_FEATURES,
  DEFAULT_CALM_MODE_STATE,
  DEFAULT_CALM_PRESET,
} from '../config/calmModeConfig';
import type { CalmFeatureKey, CalmModeState, CalmPreset } from '../config/calmModeConfig';

/** Flags actually in force: `master_enabled && preset[k]`. Sent as-is to the backend. */
export type EffectiveCalmFlags = CalmPreset;

const FEATURE_KEYS = CALM_MODE_FEATURES.map((f) => f.key);

// ── Pure state helpers (no React) ──────────────────────────────────────────

/** Saved JSON merged over the defaults; anything malformed falls back to the default. */
export function parseCalmState(raw: string | null): CalmModeState {
  if (!raw) return DEFAULT_CALM_MODE_STATE;
  try {
    const data = JSON.parse(raw) as Partial<CalmModeState>;
    const preset = { ...DEFAULT_CALM_PRESET };
    const saved = (data?.preset ?? {}) as Partial<Record<CalmFeatureKey, unknown>>;
    for (const k of FEATURE_KEYS) {
      if (typeof saved[k] === 'boolean') preset[k] = saved[k] as boolean;
    }
    const master = typeof data?.master_enabled === 'boolean' ? data.master_enabled : false;
    return { master_enabled: master && FEATURE_KEYS.some((k) => preset[k]), preset };
  } catch {
    return DEFAULT_CALM_MODE_STATE;
  }
}

export function resolveEffective(state: CalmModeState): EffectiveCalmFlags {
  const out = {} as EffectiveCalmFlags;
  for (const k of FEATURE_KEYS) out[k] = state.master_enabled && state.preset[k];
  return out;
}

export function withPresetFeature(state: CalmModeState, key: CalmFeatureKey, on: boolean): CalmModeState {
  const preset = { ...state.preset, [key]: on };
  // Every feature unchecked: the master button must not stay lit with nothing on.
  const anyOn = FEATURE_KEYS.some((k) => preset[k]);
  return { master_enabled: state.master_enabled && anyOn, preset };
}

export function withMasterToggled(state: CalmModeState): CalmModeState {
  if (state.master_enabled) return { ...state, master_enabled: false };
  // Turning on with an empty preset would light the button with nothing active:
  // restore the default preset instead.
  const anyOn = FEATURE_KEYS.some((k) => state.preset[k]);
  return { master_enabled: true, preset: anyOn ? state.preset : { ...DEFAULT_CALM_PRESET } };
}

function readSaved(): CalmModeState {
  try {
    return parseCalmState(window.localStorage.getItem(CALM_MODE_CONFIG.storageKey));
  } catch {
    return DEFAULT_CALM_MODE_STATE;
  }
}

// ── React context ──────────────────────────────────────────────────────────

interface CalmModeCtx {
  state: CalmModeState;
  effective: EffectiveCalmFlags;
  toggleMaster: () => void;
  setPresetFeature: (key: CalmFeatureKey, on: boolean) => void;
}

const Ctx = createContext<CalmModeCtx | null>(null);

/**
 * App-wide Calm Mode state (mounted next to ThemeProvider, so it carries over
 * from the landing page to the voice session and survives reloads).
 */
export function CalmModeProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CalmModeState>(readSaved);

  useEffect(() => {
    try {
      window.localStorage.setItem(CALM_MODE_CONFIG.storageKey, JSON.stringify(state));
    } catch {
      /* storage disabled */
    }
  }, [state]);

  // Stable by value, so consumers (RTVI sender) only react to a real flag change.
  const effectiveKey = JSON.stringify(resolveEffective(state));
  const effective = useMemo<EffectiveCalmFlags>(() => JSON.parse(effectiveKey), [effectiveKey]);
  const sensory_calm_mode = effective.sensory_calm_mode;

  useEffect(() => {
    const root = document.documentElement;
    if (sensory_calm_mode) root.setAttribute('data-sensory-calm', 'true');
    else root.removeAttribute('data-sensory-calm');
  }, [sensory_calm_mode]);

  const toggleMaster = useCallback(() => setState(withMasterToggled), []);
  const setPresetFeature = useCallback(
    (key: CalmFeatureKey, on: boolean) => setState((s) => withPresetFeature(s, key, on)),
    [],
  );

  const value = useMemo(() => ({ state, effective, toggleMaster, setPresetFeature }), [state, effective, toggleMaster, setPresetFeature]);
  return (
    <Ctx.Provider value={value}>
      {/* Sensory-calm: framer-motion skips transform/layout motion app-wide. */}
      <MotionConfig reducedMotion={sensory_calm_mode ? 'always' : 'user'}>{children}</MotionConfig>
    </Ctx.Provider>
  );
}

export function useCalmMode() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useCalmMode must be used inside CalmModeProvider');
  return ctx;
}
