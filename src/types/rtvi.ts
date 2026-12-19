import type { WhiteboardAction, WhiteboardTargetZone } from './whiteboard';

/**
 * STEMina server → client message contract.
 *
 * These are the exact messages the real backend (Pipecat / RTVI over WebRTC)
 * is expected to push to the client. The mock session in
 * `src/hooks/useMockVoiceSession.ts` emits the very same shapes, so swapping
 * the mock for a real transport only means feeding these messages into
 * `sessionReducer` from a data-channel / RTVI server-message callback.
 *
 * Person 2's `stem_brain/` messages (keyterms_update, ui_morph, mode_update,
 * lecture_notes) are routed through `handleStemBrainMessage` in
 * `src/hooks/useStemBrainEvents.ts` instead, by both the live RTVI listener
 * and the mock.
 */

// ─── Shared primitives ───────────────────────────────────────────────────────

/** Voice-activity state of the *student's* microphone as seen by the server VAD. */
export type VadState = 'IDLE' | 'SPEAKING' | 'SILENT' | 'BARGE_IN';

/** Code-mixed BCP-47 pair, e.g. "hi-IN / en-IN". Free-form string on the wire. */
export type LanguageTag = string;

// ─── Person 2 `stem_brain/` contract — Section 2 (verbatim payloads) ─────────

/** Shared on every `ui_morph.card`: the student's stated misconception and its fix. */
export interface MisconceptionAlert {
  claimed: string;
  correction: string;
}

/** Classroom whiteboard worked example accompanying the visual card. */
export interface SolvedExample {
  problem: string;
  steps: string[];
  answer: string;
  difficulty?: 'easy' | 'medium' | 'hard';
}

export interface FormulaCard {
  card_type: 'formula_card';
  title: string;
  /** KaTeX source. */
  latex: string;
  /** Term to spotlight inside `latex` (LaTeX or plain text). voice_full sends null when there is none. */
  highlight_term: string | null;
  note: string;
  concept_breakdown?: string;
  solved_example?: SolvedExample | null;
  follow_ups?: string[];
  misconception_alert?: { claimed: string; correction: string } | null;
  board_layout?: 'lesson' | 'example_only';
}

export interface CodeHighlightCard {
  card_type: 'code_highlight';
  title: string;
  /** e.g. "python". */
  language: string;
  /** One entry per source line. */
  code: string[];
  /** 1-based line numbers to spotlight. */
  highlight_lines: number[];
  concept_breakdown?: string;
  solved_example?: SolvedExample | null;
  follow_ups?: string[];
  misconception_alert?: { claimed: string; correction: string } | null;
  board_layout?: 'lesson' | 'example_only';
}

export interface MiniPlotPoint {
  x: number;
  y: number;
}

export interface MiniPlotSeries {
  name: string;
  points: { x: number; y: number }[];
}

export interface MiniPlotCard {
  card_type: 'mini_plot';
  title: string;
  /** e.g. "complexity". */
  plot_kind: string;
  series: { name: string; points: { x: number; y: number }[] }[];
  x_label: string;
  y_label: string;
  /** Free-form metadata shown as subtle tags, e.g. `{ max_n: 16 }`. */
  params?: Record<string, unknown>;
  concept_breakdown?: string;
  solved_example?: SolvedExample | null;
  follow_ups?: string[];
  misconception_alert?: { claimed: string; correction: string } | null;
  board_layout?: 'lesson' | 'example_only';
}

/** The three card shapes Person 2's `ui_morph` can carry. */
export type StemBrainCard = FormulaCard | CodeHighlightCard | MiniPlotCard;

export type TeachingPersonality = 'intuition' | 'analogy' | 'exam_shortcut' | 'beginner' | 'professor';

export interface KeytermsUpdateMessage {
  type: 'keyterms_update';
  turn_id: number;
  topic: string;
  keyterms: string[];
}

export interface StemBrainUiMorphMessage {
  type: 'ui_morph';
  turn_id: number;
  card: FormulaCard | CodeHighlightCard | MiniPlotCard;
  target_zone?: WhiteboardTargetZone;
  action?: WhiteboardAction;
}

export interface ModeUpdateMessage {
  type: 'mode_update';
  turn_id: number;
  personality: 'intuition' | 'analogy' | 'exam_shortcut' | 'beginner' | 'professor';
  socratic: boolean;
}

export interface LectureNotesMessage {
  type: 'lecture_notes';
  turn_id: number;
  markdown: string;
}

export type GuardrailDecision = 'IN_CONTEXT' | 'BORDERLINE' | 'OUT_OF_CONTEXT' | 'ALLOW_CONTROL';

export interface GuardrailUpdateMessage {
  type: 'guardrail_update';
  turn_id: number;
  decision: GuardrailDecision;
  score: number;
  source: string;
  latency_ms: number;
  query: string;
}

/** Everything Person 2's `stem_brain/` pushes to the client over RTVI `server-message`. */
export type StemBrainServerMessage =
  | KeytermsUpdateMessage
  | StemBrainUiMorphMessage
  | ModeUpdateMessage
  | LectureNotesMessage
  | GuardrailUpdateMessage;
export type StemBrainMessageType = StemBrainServerMessage['type'];

// ─── UI-only card (demo noisy-room recovery; not part of Person 2's contract) ─

export interface RecoveryOption {
  id: string;
  /** Primary label, e.g. "Voltage Law (KVL)". */
  label: string;
  /** Short spoken alias the student can say instead of clicking. */
  say: string;
}

export interface RecoveryPromptCard {
  card_type: 'recovery_prompt';
  title: string;
  /** What the ASR heard, with uncertain spans wrapped in [brackets]. */
  heard: string;
  /** The disambiguation question, spoken by the tutor. */
  question: string;
  options: RecoveryOption[];
  follow_ups?: string[];
  misconception_alert?: MisconceptionAlert | null;
}

/** Anything the companion board can show. */
export type StemCard = StemBrainCard | RecoveryPromptCard;
export type StemCardType = StemCard['card_type'];

/** Superset `ui_morph` used by the local mock (adds the recovery prompt and optional spatial directives). */
export interface UiMorphMessage {
  type: 'ui_morph';
  turn_id: number;
  card: StemCard;
  target_zone?: WhiteboardTargetZone;
  action?: WhiteboardAction;
}

// ─── Person 1 telemetry (unchanged) ─────────────────────────────────────────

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

/** Messages routed through `handleStemBrainMessage` (Person 2 + the mock's recovery card). */
export type StemRoutedMessage = KeytermsUpdateMessage | UiMorphMessage | ModeUpdateMessage | LectureNotesMessage | GuardrailUpdateMessage;

export type VaniServerMessage = TelemetryMessage | StemRoutedMessage;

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

/** Messages handled by the session reducer (telemetry + bot lifecycle). */
export type CoreServerMessage = TelemetryMessage | RtviBotEvent;

/** Everything the transport may deliver to the client. */
export type ServerMessage = VaniServerMessage | RtviBotEvent;

const STEM_TYPES: ReadonlySet<string> = new Set<StemBrainMessageType>([
  'keyterms_update',
  'ui_morph',
  'mode_update',
  'lecture_notes',
  'guardrail_update',
]);

export function isStemRouted(msg: ServerMessage): msg is StemRoutedMessage {
  return STEM_TYPES.has(msg.type);
}

/** Hard pass/fail thresholds shown in the Judge HUD. */
export const THRESHOLDS = {
  ttfaMs: 900,
  bargeInMs: 300,
  keytermBudget: 50,
} as const;
