/**
 * voice_full → STEMina wire adapter (pure, transport-agnostic).
 *
 * `voice_full/core/events.py` sends a FULL telemetry snapshot on every change
 * (`vad_state`, `partial_transcript`, `final_transcript`, `ttfa_ms`, … are always
 * present). `sessionReducer` instead treats every field it receives as an edge
 * (a new final resets the caption, every `ttfa_ms` is appended to history,
 * every `BARGE_IN` advances the turn). This module diffs consecutive snapshots
 * and emits only what changed, using the field names of `TelemetryMessage`.
 */
import type { TelemetryMessage, VadState } from '../types/rtvi';

/** Exact shape of `voice_full` `telemetry` events (extra keys are ignored). */
export interface VoiceFullTelemetry {
  type: 'telemetry';
  turn_id: number;
  ts_ms?: number;
  session_state?: 'PRIVACY_STANDBY' | 'ACTIVE_SESSION' | string;
  mode?: string;
  vad_state?: VadState | string;
  ttfa_ms?: number | null;
  barge_in_ms?: number | null;
  detected_language?: string | null;
  partial_transcript?: string;
  final_transcript?: string;
  cloud_audio_bytes_sent?: number;
  active_keyterm_count?: number;
  // Voice Lock (additive fields)
  voice_lock_enabled?: boolean;
  voiceprint_enrolled?: boolean;
  speaker_score?: number | null;
  speaker_blocked_count?: number;
  speaker_verified?: boolean;
  speaker_reason?: string;
  // Terminator Mode (additive fields)
  terminator_mode?: boolean;
  terminator_turn_open?: boolean;
  terminator_draft?: string;
  terminator_remaining_s?: number | null;
  terminator_warning?: boolean;
  // Background-noise suppressor (additive fields)
  noise_profile?: string;
  ambient_noise_dbfs?: number | null;
  noise_gate_open?: boolean;
  noise_suppressed_pct?: number;
  wake_event?: string;
  wake_keyword?: string;
  error?: string;
  error_detail?: unknown;
}

export interface TelemetryCursor {
  turn: number;
  vad: string | null;
  language: string | null;
  partial: string;
  final: string;
  ttfa: number | null;
  barge: number | null;
}

export const initialTelemetryCursor: TelemetryCursor = {
  turn: 0,
  vad: null,
  language: null,
  partial: '',
  final: '',
  ttfa: null,
  barge: null,
};

const VADS: ReadonlySet<string> = new Set(['IDLE', 'SPEAKING', 'SILENT', 'BARGE_IN']);

/** Language code as the UI shows it: Sarvam's "hi-IN" code-mix turns become "hi-IN / en-IN". */
export function displayLanguage(lang: string): string {
  if (lang.includes('/')) return lang;
  return lang === 'en-IN' ? 'en-IN' : `${lang} / en-IN`;
}

/**
 * Diff one snapshot against the cursor. Returns the edge-only `TelemetryMessage`
 * (or null when nothing the reducer cares about changed) and the next cursor.
 */
export function adaptTelemetry(
  ev: VoiceFullTelemetry,
  cur: TelemetryCursor,
): { msg: TelemetryMessage | null; next: TelemetryCursor } {
  const turn = Number.isFinite(ev.turn_id) ? ev.turn_id : cur.turn;
  const newTurn = turn !== cur.turn;
  const next: TelemetryCursor = { ...cur, turn };
  const msg: TelemetryMessage = { type: 'telemetry', turn_id: turn };
  let changed = false;

  if (newTurn) {
    // Transcripts are per turn on the server: start fresh.
    next.partial = '';
    next.final = '';
  }

  const vad = typeof ev.vad_state === 'string' && VADS.has(ev.vad_state) ? (ev.vad_state as VadState) : null;
  if (vad && (vad !== cur.vad || (newTurn && vad !== 'IDLE'))) {
    // A repeated BARGE_IN snapshot for the same turn must not advance the turn again.
    if (!(vad === 'BARGE_IN' && cur.vad === 'BARGE_IN' && !newTurn)) {
      msg.vad = vad;
      changed = true;
    }
    next.vad = vad;
  }

  if (ev.detected_language && ev.detected_language !== cur.language) {
    msg.language = displayLanguage(ev.detected_language);
    next.language = ev.detected_language;
    changed = true;
  }

  const partial = ev.partial_transcript ?? '';
  if (partial && partial !== next.partial) {
    msg.partial_transcript = partial;
    changed = true;
  }
  next.partial = partial;

  const final = ev.final_transcript ?? '';
  if (final && final !== next.final) {
    msg.final_transcript = final;
    changed = true;
  }
  if (final) next.final = final;

  if (typeof ev.ttfa_ms === 'number' && ev.ttfa_ms !== cur.ttfa) {
    msg.ttfa_ms = Math.round(ev.ttfa_ms);
    next.ttfa = ev.ttfa_ms;
    changed = true;
  }

  if (typeof ev.barge_in_ms === 'number' && ev.barge_in_ms !== cur.barge) {
    msg.barge_in_ms = Math.round(ev.barge_in_ms);
    next.barge = ev.barge_in_ms;
    changed = true;
  }

  if (newTurn) changed = true;
  return { msg: changed ? msg : null, next };
}

/** Questions sent for the empty-board starter chips when talking to the real tutor. */
export const LIVE_STARTER_QUESTIONS = {
  dsa: 'Dijkstra algorithm Hinglish mein samjhao, code ke saath.',
  circuits: 'Kirchhoff voltage law (KVL) samjhao, formula ke saath.',
  bigO: 'O(n log n) aur O(n squared) ka comparison graph ke saath samjhao.',
} as const;
