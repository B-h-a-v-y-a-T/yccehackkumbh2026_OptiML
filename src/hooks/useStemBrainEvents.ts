/**
 * useStemBrainEvents: the client side of Person 2's `stem_brain/` contract (Section 2).
 *
 * One handler, `handleStemBrainMessage(payload)`, applies every
 * keyterms_update / ui_morph / mode_update / lecture_notes message. It is fed by:
 *   • Live Mode: `RTVIEvent.ServerMessage` from a `<PipecatClientProvider>` higher in the tree;
 *   • Demo Mode: the mock simulator in `useMockVoiceSession`.
 * Without a provider the RTVI subscriptions are no-ops, so Demo Mode needs no backend.
 *
 * Barge-in `turn_id` rule (Person 2): a keyterms_update or ui_morph whose
 * `turn_id` is strictly lower than the latest one seen is ignored completely;
 * otherwise `latestTurnIdRef` moves to its `turn_id` and the update applies.
 */
import { RTVIEvent } from '@pipecat-ai/client-js';
import { usePipecatClient, useRTVIClientEvent } from '@pipecat-ai/client-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GuardrailDecision, StemCard, StemRoutedMessage, TeachingPersonality } from '../types/rtvi';
import type { WhiteboardAction, WhiteboardTargetZone } from '../types/whiteboard';

export interface GuardrailState {
  turnId: number;
  decision: GuardrailDecision;
  score: number;
  source: string;
  latencyMs: number;
  query: string;
  dismissed: boolean;
}

export interface LectureNotes {
  turnId: number;
  markdown: string;
  receivedAt: number;
}

export interface StemNotice {
  id: number;
  text: string;
  tone: 'info' | 'ok' | 'warn';
}

export interface StemBrainState {
  topic: string;
  keyterms: string[];
  card: StemCard | null;
  /** Bumps on every accepted ui_morph so identical cards still re-animate. */
  cardVersion: number;
  /** True while a visual for the current turn is expected but has not arrived. */
  cardLoading: boolean;
  personality: TeachingPersonality;
  socratic: boolean;
  notes: LectureNotes | null;
  /** Bumps on every lecture_notes so the drawer re-opens. */
  notesVersion: number;
  /** Follow-up the student picked from the current card, if any. */
  suggestedFollowUp: string | null;
  notice: StemNotice | null;
  guardrail: GuardrailState | null;
  /** Spatial whiteboard directive carried by the latest ui_morph. */
  lastUiMorph: { turnId: number; targetZone?: WhiteboardTargetZone; action?: WhiteboardAction } | null;
  /** Bumps on every user barge-in so active whiteboard pen strokes settle cleanly. */
  bargeInNonce: number;
}

export interface StemBrainLogEntry {
  turnId: number;
  text: string;
  /** True when the message was dropped by the turn_id rule. */
  dropped: boolean;
}

export const initialStemBrainState: StemBrainState = {
  topic: 'Waiting for a doubt…',
  keyterms: [],
  card: null,
  cardVersion: 0,
  cardLoading: false,
  personality: 'intuition',
  socratic: false,
  notes: null,
  notesVersion: 0,
  suggestedFollowUp: null,
  notice: null,
  guardrail: null,
  lastUiMorph: null,
  bargeInNonce: 0,
};

const PERSONALITIES: ReadonlySet<string> = new Set<TeachingPersonality>(['intuition', 'analogy', 'exam_shortcut', 'beginner', 'professor']);
const CARD_TYPES: ReadonlySet<string> = new Set(['formula_card', 'code_highlight', 'mini_plot', 'recovery_prompt']);
const GUARDRAIL_DECISIONS: ReadonlySet<string> = new Set(['IN_CONTEXT', 'BORDERLINE', 'OUT_OF_CONTEXT', 'ALLOW_CONTROL']);
const CARD_TIMEOUT_MS = 10_000;

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);

/**
 * Fills the optional / nullable card fields voice_full may send as null or omit
 * (`highlight_term`, `note`, `follow_ups`, axis labels, …) so views never crash.
 */
function normalizeSolvedExample(raw: unknown) {
  if (!isObj(raw)) return null;
  if (typeof raw.problem !== 'string' || !raw.problem.trim()) return null;
  if (typeof raw.answer !== 'string' || !raw.answer.trim()) return null;
  if (!Array.isArray(raw.steps)) return null;
  const steps = raw.steps.map((s) => (typeof s === 'string' || typeof s === 'number' ? String(s).trim() : '')).filter(Boolean);
  if (steps.length === 0) return null;
  const diff = raw.difficulty === 'easy' || raw.difficulty === 'medium' || raw.difficulty === 'hard' ? raw.difficulty : undefined;
  return { problem: raw.problem.trim(), steps, answer: raw.answer.trim(), difficulty: diff };
}

function normalizeCard(c: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {
    ...c,
    concept_breakdown: typeof c.concept_breakdown === 'string' ? c.concept_breakdown.trim() : '',
    solved_example: normalizeSolvedExample(c.solved_example),
    follow_ups: isStrArr(c.follow_ups) ? c.follow_ups : [],
    board_layout: c.board_layout === 'example_only' ? 'example_only' : 'lesson',
    misconception_alert:
      isObj(c.misconception_alert) && typeof c.misconception_alert.claimed === 'string' && typeof c.misconception_alert.correction === 'string'
        ? c.misconception_alert
        : null,
  };
  switch (c.card_type) {
    case 'formula_card':
      out.highlight_term = typeof c.highlight_term === 'string' && c.highlight_term.trim() ? c.highlight_term : null;
      out.note = str(c.note);
      break;
    case 'code_highlight':
      out.language = str(c.language, 'text');
      out.highlight_lines = (c.highlight_lines as unknown[]).filter((n): n is number => typeof n === 'number');
      break;
    case 'mini_plot':
      out.plot_kind = str(c.plot_kind);
      out.x_label = str(c.x_label, 'x');
      out.y_label = str(c.y_label, 'y');
      out.params = isObj(c.params) ? c.params : {};
      out.series = (c.series as unknown[]).filter(
        (s): s is { name: string; points: unknown[] } => isObj(s) && Array.isArray(s.points),
      ).map((s) => ({ name: str(s.name, 'series'), points: s.points.filter((p) => isObj(p) && typeof p.x === 'number' && typeof p.y === 'number') }));
      break;
  }
  return out;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/**
 * Narrows an untrusted wire payload to a stem_brain message, or null.
 * Accepts the object itself or its JSON string. Checks the fields the UI relies on.
 */
export function parseStemBrainMessage(raw: unknown): StemRoutedMessage | null {
  let p: unknown = raw;
  if (typeof p === 'string') {
    try {
      p = JSON.parse(p);
    } catch {
      return null;
    }
  }
  if (!isObj(p) || typeof p.type !== 'string' || typeof p.turn_id !== 'number' || !Number.isFinite(p.turn_id)) return null;

  switch (p.type) {
    case 'keyterms_update':
      return typeof p.topic === 'string' && isStrArr(p.keyterms) ? (p as unknown as StemRoutedMessage) : null;
    case 'ui_morph': {
      const c = p.card;
      if (!isObj(c) || typeof c.card_type !== 'string' || !CARD_TYPES.has(c.card_type) || typeof c.title !== 'string') return null;
      if (c.card_type === 'formula_card' && typeof c.latex !== 'string') return null;
      if (c.card_type === 'code_highlight' && (!isStrArr(c.code) || !Array.isArray(c.highlight_lines))) return null;
      if (c.card_type === 'mini_plot' && !Array.isArray(c.series)) return null;
      return { ...p, card: normalizeCard(c) } as unknown as StemRoutedMessage;
    }
    case 'mode_update':
      return typeof p.personality === 'string' && PERSONALITIES.has(p.personality) && typeof p.socratic === 'boolean'
        ? (p as unknown as StemRoutedMessage)
        : null;
    case 'lecture_notes':
      return typeof p.markdown === 'string' ? (p as unknown as StemRoutedMessage) : null;
    case 'guardrail_update':
      return typeof p.decision === 'string' &&
        GUARDRAIL_DECISIONS.has(p.decision) &&
        typeof p.score === 'number' &&
        typeof p.source === 'string' &&
        typeof p.latency_ms === 'number'
        ? (p as unknown as StemRoutedMessage)
        : null;
    default:
      return null;
  }
}

interface Options {
  /** Mirrors accepted / dropped messages into the telemetry feed. */
  onLog?: (entry: StemBrainLogEntry) => void;
  /**
   * Custom transport for follow-up chips (used by `useVoiceSession`, which talks
   * raw WebRTC/RTVI instead of a PipecatClientProvider). Return true if sent.
   */
  sendFollowUp?: (text: string, turnId: number) => boolean;
}

export interface StemBrainEvents {
  state: StemBrainState;
  /** Monotonic guard; read it, never write it outside this hook. */
  latestTurnIdRef: React.MutableRefObject<number>;
  /** Single entry point for live RTVI server messages and the mock simulator. Returns true if applied. */
  handleStemBrainMessage: (payload: unknown) => boolean;
  /** Student started talking (live `UserStartedSpeaking` or simulated barge-in): stop the spinner, keep the card. */
  onUserStartedSpeaking: () => void;
  /** Student finished a question: a visual is on its way. */
  markCardPending: () => void;
  /** Follow-up chip clicked: send it to the bot if connected, otherwise suggest saying it aloud. */
  chooseFollowUp: (text: string) => void;
  notify: (text: string, tone?: StemNotice['tone']) => void;
  dismissNotice: () => void;
  dismissGuardrail: () => void;
  reset: () => void;
  /** True when a PipecatClientProvider is mounted above this hook. */
  liveAvailable: boolean;
}

export function useStemBrainEvents({ onLog, sendFollowUp }: Options = {}): StemBrainEvents {
  const [state, setState] = useState<StemBrainState>(initialStemBrainState);
  const latestTurnIdRef = useRef<number>(0);
  const onLogRef = useRef(onLog);
  onLogRef.current = onLog;
  const sendFollowUpRef = useRef(sendFollowUp);
  sendFollowUpRef.current = sendFollowUp;
  const noticeSeq = useRef(0);
  const client = usePipecatClient();
  const clientRef = useRef(client);
  clientRef.current = client;

  const log = useCallback((turnId: number, text: string, dropped = false) => {
    onLogRef.current?.({ turnId, text, dropped });
    if (dropped) console.info(`[stem_brain] ${text}`);
  }, []);

  const notify = useCallback((text: string, tone: StemNotice['tone'] = 'info') => {
    setState((s) => ({ ...s, notice: { id: ++noticeSeq.current, text, tone } }));
  }, []);

  const handleStemBrainMessage = useCallback(
    (payload: unknown): boolean => {
      const msg = parseStemBrainMessage(payload);
      if (!msg) return false;

      // ── Barge-in turn_id rule: only keyterms_update and ui_morph are turn-scoped ──
      if (msg.type === 'keyterms_update' || msg.type === 'ui_morph') {
        const latest = latestTurnIdRef.current;
        if (msg.turn_id < latest) {
          const what = msg.type === 'ui_morph' ? `ui_morph:${msg.card.card_type}` : 'keyterms_update';
          log(msg.turn_id, `⊘ dropped stale ${what} (turn ${msg.turn_id} < ${latest})`, true);
          notify(`Ignored stale ${what} from turn ${msg.turn_id} (latest is ${latest})`, 'warn');
          return false;
        }
        latestTurnIdRef.current = msg.turn_id;
      }

      switch (msg.type) {
        case 'keyterms_update':
          setState((s) => ({ ...s, topic: msg.topic, keyterms: msg.keyterms }));
          log(msg.turn_id, `↻ keyterms_update "${msg.topic}" (${msg.keyterms.length} terms)`);
          break;
        case 'ui_morph':
          setState((s) => ({
            ...s,
            card: msg.card,
            cardVersion: s.cardVersion + 1,
            cardLoading: false,
            suggestedFollowUp: null,
            lastUiMorph: { turnId: msg.turn_id, targetZone: msg.target_zone, action: msg.action },
          }));
          log(msg.turn_id, `◆ ui_morph → ${msg.card.card_type}${msg.action ? ` (${msg.action})` : ''}`);
          break;
        case 'mode_update':
          setState((s) => ({ ...s, personality: msg.personality, socratic: msg.socratic }));
          log(msg.turn_id, `◐ mode_update → ${msg.personality}, socratic ${msg.socratic ? 'ON' : 'OFF'}`);
          break;
        case 'lecture_notes':
          setState((s) => ({
            ...s,
            notes: { turnId: msg.turn_id, markdown: msg.markdown, receivedAt: Date.now() },
            notesVersion: s.notesVersion + 1,
          }));
          log(msg.turn_id, `✎ lecture_notes (${msg.markdown.length} chars)`);
          break;
        case 'guardrail_update':
          setState((s) => ({
            ...s,
            cardLoading: msg.decision === 'OUT_OF_CONTEXT' ? false : s.cardLoading,
            guardrail: {
              turnId: msg.turn_id,
              decision: msg.decision,
              score: msg.score,
              source: msg.source,
              latencyMs: msg.latency_ms,
              query: msg.query ?? '',
              dismissed: false,
            },
          }));
          log(
            msg.turn_id,
            msg.decision === 'OUT_OF_CONTEXT'
              ? `⊘ guardrail OUT_OF_CONTEXT (${msg.score.toFixed(2)}, ${msg.latency_ms.toFixed(1)} ms)`
              : `✓ guardrail ${msg.decision} (${msg.score.toFixed(2)}, ${msg.latency_ms.toFixed(1)} ms · ${msg.source})`,
            msg.decision === 'OUT_OF_CONTEXT',
          );
          break;
      }
      return true;
    },
    [log, notify],
  );

  const onUserStartedSpeaking = useCallback(() => {
    setState((s) => ({
      ...s,
      cardLoading: false,
      bargeInNonce: s.bargeInNonce + 1,
    }));
  }, []);

  const markCardPending = useCallback(() => {
    setState((s) => (s.cardLoading ? s : { ...s, cardLoading: true }));
  }, []);

  // Never leave the spinner up if the visual never comes.
  useEffect(() => {
    if (!state.cardLoading) return;
    const id = window.setTimeout(() => setState((s) => ({ ...s, cardLoading: false })), CARD_TIMEOUT_MS);
    return () => window.clearTimeout(id);
  }, [state.cardLoading]);

  const chooseFollowUp = useCallback(
    (text: string) => {
      setState((s) => ({ ...s, suggestedFollowUp: text }));
      const c = clientRef.current;
      if (sendFollowUpRef.current?.(text, latestTurnIdRef.current)) {
        notify(`Asked the tutor: “${text}”`, 'ok');
      } else if (c?.connected) {
        c.sendClientMessage('follow_up', { text, turn_id: latestTurnIdRef.current });
        notify(`Asked the tutor: “${text}”`, 'ok');
      } else {
        console.info('[stem_brain] follow-up suggested:', text);
        notify(`Say it aloud: “${text}”`, 'info');
      }
    },
    [notify],
  );

  const dismissNotice = useCallback(() => setState((s) => ({ ...s, notice: null })), []);
  const dismissGuardrail = useCallback(
    () => setState((s) => (s.guardrail ? { ...s, guardrail: { ...s.guardrail, dismissed: true } } : s)),
    [],
  );

  const reset = useCallback(() => {
    latestTurnIdRef.current = 0;
    setState(initialStemBrainState);
  }, []);

  // ── Live Mode: RTVI subscriptions (no-ops without a PipecatClientProvider) ──
  const onServerMessage = useCallback((data: unknown) => void handleStemBrainMessage(data), [handleStemBrainMessage]);
  useRTVIClientEvent(RTVIEvent.ServerMessage, onServerMessage);
  useRTVIClientEvent(RTVIEvent.UserStartedSpeaking, onUserStartedSpeaking);
  useRTVIClientEvent(RTVIEvent.UserStoppedSpeaking, markCardPending);

  return useMemo(
    () => ({
      state,
      latestTurnIdRef,
      handleStemBrainMessage,
      onUserStartedSpeaking,
      markCardPending,
      chooseFollowUp,
      notify,
      dismissNotice,
      dismissGuardrail,
      reset,
      liveAvailable: Boolean(client) || Boolean(sendFollowUp),
    }),
    [state, handleStemBrainMessage, onUserStartedSpeaking, markCardPending, chooseFollowUp, notify, dismissNotice, dismissGuardrail, reset, client, sendFollowUp],
  );
}
