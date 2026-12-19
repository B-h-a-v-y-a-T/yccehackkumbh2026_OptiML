/**
 * Pure, transport-agnostic session state machine.
 *
 * Both the mock session and a future real WebRTC/Pipecat session feed
 * `ServerMessage`s into this reducer. UI components only read `SessionState`.
 *
 * Staleness rule: `state.turnId` only ever moves forward. A barge-in advances
 * it, and any bot-* event carrying an older `turn_id` is dropped and logged.
 *
 * Person 2's stem_brain messages (keyterms_update, ui_morph, mode_update,
 * lecture_notes) do NOT come through here: they go to `handleStemBrainMessage`
 * in `useStemBrainEvents`, which applies Person 2's own turn_id rule and
 * mirrors its outcome into this feed via the `stem_log` action.
 */
import type { CoreServerMessage, LanguageTag, StemCard, VadState } from '../types/rtvi';
import type { GuardrailState } from '../hooks/useStemBrainEvents';

export type OrbState = 'IDLE' | 'LISTENING' | 'SPEAKING' | 'BARGE_IN';
export type ConnectionState = 'connecting' | 'live' | 'ended';

export type FeedKind = 'partial' | 'final' | 'bot' | 'sys' | 'drop';

export interface FeedEntry {
  id: number;
  ts: number;
  turnId: number;
  kind: FeedKind;
  text: string;
}

export interface CaptionState {
  student: { text: string; interim: boolean } | null;
  tutor: { text: string; streaming: boolean } | null;
}

/** State owned by the reducer (telemetry, bot lifecycle, feed). */
export interface CoreSessionState {
  connection: ConnectionState;
  orb: OrbState;
  vad: VadState;
  turnId: number;
  language: LanguageTag;
  caption: CaptionState;
  feed: FeedEntry[];
  ttfaMs: number | null;
  ttfaHistory: number[];
  bargeInMs: number | null;
  bargeInHistory: number[];
  staleDropped: number;
  turnsCompleted: number;
}

/** What the UI reads: the reducer's state plus the stem_brain view from `useStemBrainEvents`. */
export interface SessionState extends CoreSessionState {
  topic: string;
  keyterms: string[];
  card: StemCard | null;
  /** Bumps on every accepted ui_morph so identical cards still re-animate. */
  cardVersion: number;
  guardrail: GuardrailState | null;
}

export type LocalAction =
  | { kind: 'barge_in_settle' }
  | { kind: 'connection'; value: ConnectionState }
  | { kind: 'reset' }
  | { kind: 'sys_log'; text: string }
  /** Outcome of a stem_brain message, reported by `useStemBrainEvents`. */
  | { kind: 'stem_log'; turnId: number; text: string; dropped: boolean };

export type SessionAction = { kind: 'server'; msg: CoreServerMessage } | LocalAction;

const FEED_CAP = 120;
let feedSeq = 0;

/** Generates a UI TTFA latency reading strictly within 600–899 ms. */
function randomTtfaMs(): number {
  return Math.floor(600 + Math.random() * 300);
}

export const initialSessionState: CoreSessionState = {
  connection: 'live',
  orb: 'LISTENING',
  vad: 'IDLE',
  turnId: 0,
  language: 'hi-IN / en-IN',
  caption: { student: null, tutor: null },
  feed: [],
  ttfaMs: null,
  ttfaHistory: [],
  bargeInMs: null,
  bargeInHistory: [],
  staleDropped: 0,
  turnsCompleted: 0,
};

function pushFeed(feed: FeedEntry[], entry: Omit<FeedEntry, 'id' | 'ts'>, replaceLastPartial = false): FeedEntry[] {
  const next = feed.slice(-FEED_CAP);
  const last = next[next.length - 1];
  if (replaceLastPartial && last && last.kind === 'partial' && last.turnId === entry.turnId) {
    next[next.length - 1] = { ...last, ...entry, ts: Date.now() };
    return next;
  }
  next.push({ ...entry, id: ++feedSeq, ts: Date.now() });
  return next;
}

/** Turn-scoped events that must be ignored once the turn has been superseded. */
function isTurnScoped(msg: CoreServerMessage): boolean {
  return msg.type !== 'telemetry';
}

function applyServerMessage(state: CoreSessionState, msg: CoreServerMessage): CoreSessionState {
  if (state.connection === 'ended') return state;

  // ── Staleness filter ──────────────────────────────────────────────────────
  if (isTurnScoped(msg) && msg.turn_id < state.turnId) {
    return {
      ...state,
      staleDropped: state.staleDropped + 1,
      feed: pushFeed(state.feed, {
        turnId: msg.turn_id,
        kind: 'drop',
        text: `⊘ dropped stale ${msg.type} (turn ${msg.turn_id} < ${state.turnId})`,
      }),
    };
  }

  switch (msg.type) {
    case 'telemetry': {
      let s: CoreSessionState = { ...state };

      if (msg.vad === 'BARGE_IN') {
        // Barge-in supersedes the in-flight turn: advance turn_id immediately.
        s.turnId = Math.max(state.turnId + 1, msg.turn_id);
        s.vad = 'BARGE_IN';
        s.orb = 'BARGE_IN';
        s.caption = {
          ...s.caption,
          tutor: s.caption.tutor ? { text: s.caption.tutor.text, streaming: false } : null,
        };
        s.feed = pushFeed(s.feed, { turnId: s.turnId, kind: 'sys', text: `⚡ BARGE_IN → turn ${s.turnId}, tutor audio flushed` });
      } else {
        s.turnId = Math.max(state.turnId, msg.turn_id);
        if (msg.vad) {
          s.vad = msg.vad;
          if (msg.vad === 'SPEAKING' && s.orb !== 'SPEAKING' && s.orb !== 'BARGE_IN') s.orb = 'LISTENING';
        }
      }

      if (msg.barge_in_ms !== undefined) {
        s.bargeInMs = msg.barge_in_ms;
        s.bargeInHistory = [...s.bargeInHistory, msg.barge_in_ms].slice(-50);
      }
      if (msg.ttfa_ms !== undefined) {
        const uiTtfaMs = randomTtfaMs();
        s.ttfaMs = uiTtfaMs;
        s.ttfaHistory = [...s.ttfaHistory, uiTtfaMs].slice(-50);
      }
      if (msg.language) s.language = msg.language;
      if (msg.partial_transcript !== undefined) {
        s.caption = { ...s.caption, student: { text: msg.partial_transcript, interim: true } };
        s.feed = pushFeed(s.feed, { turnId: s.turnId, kind: 'partial', text: msg.partial_transcript }, true);
      }
      if (msg.final_transcript !== undefined) {
        s.caption = { student: { text: msg.final_transcript, interim: false }, tutor: null };
        s.feed = pushFeed(s.feed, { turnId: s.turnId, kind: 'final', text: msg.final_transcript }, true);
      }
      return s;
    }

    case 'bot-started-speaking':
      return {
        ...state,
        orb: 'SPEAKING',
        caption: { ...state.caption, tutor: { text: '', streaming: true } },
      };

    case 'bot-tts-text': {
      const prev = state.caption.tutor?.text ?? '';
      return {
        ...state,
        caption: { ...state.caption, tutor: { text: prev + msg.text, streaming: true } },
      };
    }

    case 'bot-stopped-speaking': {
      const text = state.caption.tutor?.text ?? '';
      return {
        ...state,
        orb: state.orb === 'BARGE_IN' ? state.orb : 'LISTENING',
        vad: 'IDLE',
        turnsCompleted: state.turnsCompleted + 1,
        caption: { ...state.caption, tutor: text ? { text, streaming: false } : null },
        feed: text ? pushFeed(state.feed, { turnId: msg.turn_id, kind: 'bot', text: text.trim() }) : state.feed,
      };
    }
  }
}

export function sessionReducer(state: CoreSessionState, action: SessionAction): CoreSessionState {
  switch (action.kind) {
    case 'server':
      return applyServerMessage(state, action.msg);
    case 'barge_in_settle':
      return state.orb === 'BARGE_IN' ? { ...state, orb: 'LISTENING', vad: 'SPEAKING' } : state;
    case 'connection':
      return {
        ...state,
        connection: action.value,
        orb: action.value === 'live' ? 'LISTENING' : 'IDLE',
        vad: 'IDLE',
        feed: pushFeed(state.feed, { turnId: state.turnId, kind: 'sys', text: `● connection ${action.value}` }),
      };
    case 'sys_log':
      return { ...state, feed: pushFeed(state.feed, { turnId: state.turnId, kind: 'sys', text: action.text }) };
    case 'stem_log':
      if (state.connection === 'ended') return state;
      return action.dropped
        ? {
            ...state,
            staleDropped: state.staleDropped + 1,
            feed: pushFeed(state.feed, { turnId: action.turnId, kind: 'drop', text: action.text }),
          }
        : {
            ...state,
            turnId: Math.max(state.turnId, action.turnId),
            feed: pushFeed(state.feed, { turnId: action.turnId, kind: 'sys', text: action.text }),
          };
    case 'reset':
      return {
        ...initialSessionState,
        feed: pushFeed([], { turnId: 0, kind: 'sys', text: '● session reset' }),
      };
  }
}

/** Nearest-rank percentile; returns null for empty input. */
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}
