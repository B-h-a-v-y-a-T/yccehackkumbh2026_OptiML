/**
 * VaniSTEM server → client message contract.
 *
 * These are the exact messages the real backend (Pipecat / RTVI over WebRTC)
 * is expected to push to the client. The mock session in
 * `src/hooks/useMockVoiceSession.ts` emits the very same shapes, so swapping
 * the mock for a real transport only means feeding these messages into
 * `sessionReducer` from a data-channel / RTVI server-message callback.
 */

// ─── Shared primitives ───────────────────────────────────────────────────────

/** Voice-activity state of the *student's* microphone as seen by the server VAD. */
export type VadState = 'IDLE' | 'SPEAKING' | 'SILENT' | 'BARGE_IN';

/** Code-mixed BCP-47 pair, e.g. "hi-IN / en-IN". Free-form string on the wire. */
export type LanguageTag = string;

// ─── Morphing STEM companion cards ──────────────────────────────────────────

export interface FormulaCard {
  type: 'formula_card';
  title: string;
  /**
   * KaTeX source. Wrap the term to spotlight in `\htmlClass{vs-hl}{...}`;
   * the client renders it with a glowing highlight.
   */
  latex: string;
  /** Optional secondary equation rendered smaller beneath the main one. */
  sub_latex?: string;
  /** One-line, spoken-style intuition (may be code-mixed). */
  intuition: string;
  /** Short label for the spotlighted term, e.g. "Σ V_k". */
  target_term?: string;
}

export interface CodeHighlightCard {
  type: 'code_highlight';
  title: string;
  /** Display language of the snippet, e.g. "python". */
  language: string;
  /** 8–10 lines of source. Newline separated. */
  code: string;
  /** 1-based line numbers to spotlight. */
  highlight_lines: number[];
  /** Spoken-style note describing the highlighted lines. */
  caption: string;
}

export interface MiniPlotSeries {
  /** Key into each row of `data`. */
  key: string;
  label: string;
  /** Optional colour hint; the client falls back to its palette. */
  color?: string;
}

export interface MiniPlotCard {
  type: 'mini_plot';
  title: string;
  x_label: string;
  y_label: string;
  /** Row-oriented data. Each row must contain `x` plus one value per series key. */
  data: Array<{ x: number } & Record<string, number>>;
  series: MiniPlotSeries[];
  /** Optional highlighted marker. */
  marker?: { x: number; series_key: string; label: string };
  caption: string;
}

export interface RecoveryOption {
  id: string;
  /** Primary label, e.g. "Voltage Law (KVL)". */
  label: string;
  /** Short spoken alias the student can say instead of clicking. */
  say: string;
}

export interface RecoveryPromptCard {
  type: 'recovery_prompt';
  title: string;
  /** What the ASR heard, with uncertain spans wrapped in [brackets]. */
  heard: string;
  /** The disambiguation question, spoken by the tutor. */
  question: string;
  options: RecoveryOption[];
}

export type StemCard = FormulaCard | CodeHighlightCard | MiniPlotCard | RecoveryPromptCard;
export type StemCardType = StemCard['type'];

// ─── Custom VaniSTEM server messages (the contract) ─────────────────────────

export interface TelemetryMessage {
  type: 'telemetry';
  turn_id: number;
  vad?: VadState;
  ttfa_ms?: number;
  barge_in_ms?: number;
  language?: LanguageTag;
  partial_transcript?: string;
  final_transcript?: string;
}

export interface KeytermsUpdateMessage {
  type: 'keyterms_update';
  turn_id: number;
  topic: string;
  keyterms: string[];
}

export interface UiMorphMessage {
  type: 'ui_morph';
  turn_id: number;
  card: StemCard;
}

export type VaniServerMessage = TelemetryMessage | KeytermsUpdateMessage | UiMorphMessage;

// ─── Standard RTVI bot lifecycle events ─────────────────────────────────────
// Pipecat's RTVI processor already emits these; they drive the orb's SPEAKING
// state and the tutor caption. `turn_id` is attached so stale audio/text from
// an interrupted turn can be discarded client-side.

export interface BotStartedSpeakingEvent {
  type: 'bot-started-speaking';
  turn_id: number;
}

export interface BotStoppedSpeakingEvent {
  type: 'bot-stopped-speaking';
  turn_id: number;
}

export interface BotTtsTextEvent {
  type: 'bot-tts-text';
  turn_id: number;
  /** Incremental chunk of the tutor's spoken text. */
  text: string;
}

export type RtviBotEvent = BotStartedSpeakingEvent | BotStoppedSpeakingEvent | BotTtsTextEvent;

/** Everything the transport may deliver to the client. */
export type ServerMessage = VaniServerMessage | RtviBotEvent;

/** Hard pass/fail thresholds shown in the Judge HUD. */
export const THRESHOLDS = {
  ttfaMs: 900,
  bargeInMs: 300,
  keytermBudget: 50,
} as const;
