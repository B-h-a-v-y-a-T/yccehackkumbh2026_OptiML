/**
 * useMockVoiceSession — the single seam between UI and transport.
 *
 * Everything "live" in the Studio (orb, captions, morphing cards, keyterms,
 * latency numbers, barge-in) is driven from here. Internally it plays scripted
 * timelines that emit the exact `ServerMessage` shapes from `types/rtvi.ts`.
 * Telemetry + bot events go to the pure `sessionReducer`; Person 2's
 * stem_brain messages go to `handleStemBrainMessage` (useStemBrainEvents) —
 * the very same function the live RTVI listener calls, turn_id guard included.
 *
 * To go live: write `useVoiceSession` with the same return type
 * (`VoiceSession`), connect a Pipecat/RTVI client, call
 * `dispatch({ kind: 'server', msg })` from its server-message + bot-event
 * callbacks, and drive `levelRef` from a WebAudio analyser. No UI changes.
 */
import type { RemediationPayload } from '../types/learning';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { initialSessionState, sessionReducer } from '../lib/sessionReducer';
import type { SessionState } from '../lib/sessionReducer';
import { isStemRouted } from '../types/rtvi';
import type { ServerMessage } from '../types/rtvi';
import { BIG_O_CARD, LECTURE_NOTES_MD, MODE_CYCLE, SCRIPTS, STALE_TEST_CARD } from '../data/stemContent';
import type { TurnScript } from '../data/stemContent';
import { useStemBrainEvents } from './useStemBrainEvents';
import type { StemBrainEvents } from './useStemBrainEvents';
import type { WhiteboardCommand } from '../components/whiteboard/ChoreographedWhiteboard';

export interface MicDevice {
  id: string;
  label: string;
}

export type StarterId = 'dsa' | 'circuits' | 'bigO';

/** Voice Lock (local speaker verification) state + actions for the live session. */
export interface VoiceLockInfo {
  /** Server has the speaker model (null = not checked yet / backend unreachable). */
  available: boolean | null;
  /** A voiceprint exists in server RAM for this tab (token held in memory only). */
  enrolled: boolean;
  /** My Voice Only (true) vs All Voices (false), as the student chose it. */
  locked: boolean;
  /** What the server last reported it is enforcing. */
  serverLocked: boolean;
  selfSimilarity: number | null;
  /** Latest cosine match score of a spoken turn. */
  score: number | null;
  verified: boolean | null;
  blocked: number;
  enroll: (consent: boolean, clips: string[]) => Promise<{ selfSimilarity: number; warning?: string }>;
  test: (clip: string) => Promise<{ score: number; threshold: number; matched: boolean }>;
  setLocked: (on: boolean) => void;
  remove: () => Promise<void>;
  /** Mute the call mic while recording samples, so they don't reach the tutor. */
  pauseCallMic: (paused: boolean) => void;
}

/** Terminator Mode ("Done") state + actions (live `voice_full` transport). */
export interface TerminatorModeInfo {
  enabled: boolean;
  turnOpen: boolean;
  draft: string;
  partial: string;
  vadSpeaking: boolean;
  remainingS: number | null;
  warning: boolean;
  setEnabled: (on: boolean) => void;
  commit: () => void;
  cancel: () => void;
}

/** Extra state + actions only the live `voice_full` transport has. */
/** "Take a break Edi": server-driven break state (voice_full `session_break_state`). */
export interface BreakModeInfo {
  onBreak: boolean;
  /** Sends `resume_from_break`; false when not connected. */
  resume: () => boolean;
  /** Sends `trigger_break` (UI way to take a break); false when not connected. */
  trigger: () => boolean;
}

/** Latest tutor caption (voice_full `tutor_caption`); kept until the next turn streams. */
export interface StepCaption {
  turnId: number;
  text: string;
  isFinal: boolean;
  interrupted: boolean;
}

export interface StepCaptionsInfo {
  current: StepCaption | null;
  /** Sends `next_step_request`; false when not connected. */
  nextStep: () => boolean;
}

/** Predictable Lesson Roadmap state (voice_full `roadmap_update`). */
export interface RoadmapState {
  turnId: number;
  enabled: boolean;
  topic: string | null;
  topicLabel: string | null;
  currentIndex: number;
  completed: boolean;
  steps: { id: string; index: number; label: string; hint: string }[];
}

export interface LiveVoiceInfo {
  /** Privacy gate state from voice_full telemetry. */
  sessionState: 'PRIVACY_STANDBY' | 'ACTIVE_SESSION' | 'DISCONNECTED';
  /** voice_full MODE: "cloud" (Sarvam) or "offline" (on-device). */
  backendMode: string;
  cloudBytesSent: number;
  activeKeytermCount: number;
  /** Background-noise suppressor (Person 4): live room profile + floor. */
  noiseProfile?: string | null;
  ambientNoiseDbfs?: number | null;
  noiseSuppressedPct?: number | null;
  error: string | null;
  botUrl: string;
  wake: () => void;
  sleep: () => void;
  exportNotes: () => void;
  /** Takes effect on the next connection (voice_full `set_mode`). */
  setBackendMode: (mode: 'cloud' | 'offline') => void;
  /**
   * Test Mode -> "Explain in simple words": hand the learning_db remediation payload to the
   * voice tutor (voice_full `apply_remediation`). Returns false while the data channel is not open.
   */
  applyRemediation: (payload: RemediationPayload, speakFirst: boolean) => boolean;
  /** Leave remediation mode (voice_full `clear_remediation`). */
  clearRemediation: () => void;
  /**
   * Auto-stop: while any reason is set (e.g. "app_tab" when the student leaves the Studio tab;
   * "hidden" browser tabs are handled inside the hook) the tutor is put to sleep, its audio is
   * silenced and the mic is off. Clearing the last reason re-opens the mic in privacy standby,
   * so the student says "Edi" to continue.
   */
  setSuspended: (reason: string, on: boolean) => void;
  voiceLock: VoiceLockInfo;
  terminatorMode: TerminatorModeInfo;
  breakMode: BreakModeInfo;
  stepCaptions: StepCaptionsInfo;
  roadmap: RoadmapState | null;
}

export interface VoiceSession {
  state: SessionState;
  /** Person 2 stem_brain view + actions (mode, notes, follow-ups, notices). */
  stem: StemBrainEvents;
  /** 0‥1 audio level, updated every frame without re-rendering. */
  levelRef: MutableRefObject<number>;
  muted: boolean;
  keytermsEnabled: boolean;
  noiseFloorDb: number;
  micDevices: MicDevice[];
  selectedMicId: string;
  controls: {
    toggleMute: () => void;
    endCall: () => void;
    reconnect: () => void;
    setKeytermsEnabled: (on: boolean) => void;
    selectMic: (id: string) => void;
    chooseRecoveryOption: (optionId: string) => void;
    runStarter: (id: StarterId) => void;
  };
  simulator: {
    /** Phase 1 -> 2 -> 3 Newton's 2nd Law chalkboard choreography. */
    choreographLesson: () => void;
    /** Toggle Duster & visually rub ONLY the right-side solved steps. */
    rubRightSteps: () => void;
    /** Solve "What if friction is 6 N?" inside the rubbed-out right space. */
    solveDoubtInRubbed: () => void;
    /** Full-board duster sweep animation to clear everything. */
    wipeFullBoard: () => void;
    /** keyterms_update + code_highlight (python, follow_ups). */
    hinglishDsaTurn: () => void;
    bargeIn: () => void;
    /** keyterms_update + formula_card (KVL, misconception_alert + follow_ups). */
    marathiCircuitsTurn: () => void;
    /** keyterms_update + mini_plot (O(n log n) vs O(n^2)). */
    bigOPlotTurn: () => void;
    /** mode_update, cycling personality / socratic. */
    modeUpdate: () => void;
    /** lecture_notes → opens the notes drawer. */
    lectureNotes: () => void;
    /** ui_morph with turn_id 1 after a higher turn: must be ignored. */
    staleTurnTest: () => void;
    noisyRecovery: () => void;
    /** Triggers OUT_OF_CONTEXT guardrail block without wiping the active whiteboard card. */
    outOfContextQuestion: () => void;
    reset: () => void;
    playDemo: () => void;
  };
  /** Present only for the live voice_full transport (`useVoiceSession`). */
  live?: LiveVoiceInfo;
  /** Declarative whiteboard trigger (duster rub / full wipe). */
  boardCommand?: WhiteboardCommand | null;
}

const MIC_DEVICES: MicDevice[] = [
  { id: 'default', label: 'Default — MacBook Pro Microphone' },
  { id: 'rode', label: 'RØDE NT-USB Mini' },
  { id: 'aud', label: 'Auditorium Lapel (USB Audio)' },
];

const QUIET_FLOOR = -52;
const NOISY_FLOOR = -31;

const jitter = (base: number, spread: number) => Math.round(base + (Math.random() * 2 - 1) * spread);

export function useMockVoiceSession(): VoiceSession {
  const [core, dispatch] = useReducer(sessionReducer, initialSessionState, (s) => sessionReducer(s, { kind: 'reset' }));
  const stem = useStemBrainEvents({ onLog: (e) => dispatch({ kind: 'stem_log', ...e }) });
  const { handleStemBrainMessage, onUserStartedSpeaking, markCardPending, reset: resetStem, latestTurnIdRef } = stem;
  const state = useMemo<SessionState>(
    () => ({
      ...core,
      topic: stem.state.topic,
      keyterms: stem.state.keyterms,
      card: stem.state.card,
      cardVersion: stem.state.cardVersion,
      guardrail: stem.state.guardrail,
    }),
    [core, stem.state.topic, stem.state.keyterms, stem.state.card, stem.state.cardVersion, stem.state.guardrail],
  );
  const modeIdx = useRef(0);
  const [muted, setMuted] = useState(false);
  const [keytermsEnabled, setKeytermsEnabledState] = useState(true);
  const [noiseFloorDb, setNoiseFloorDb] = useState(QUIET_FLOOR);
  const [selectedMicId, setSelectedMicId] = useState(MIC_DEVICES[0].id);
  const [boardCommand, setBoardCommand] = useState<WhiteboardCommand | null>(null);
  const cmdSeq = useRef(0);

  const levelRef = useRef(0);
  const stateRef = useRef(state);
  stateRef.current = state;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const keytermsRef = useRef(keytermsEnabled);
  keytermsRef.current = keytermsEnabled;
  const noiseRef = useRef(noiseFloorDb);
  noiseRef.current = noiseFloorDb;

  /** Mock "server" turn counter — mirrors what a backend would own. */
  const serverTurn = useRef(0);
  /** Pending timeline steps keyed by turn so a barge-in can cancel them. */
  const timers = useRef(new Map<number, Set<number>>());
  /** Timers that must survive cancellation (late network deliveries, demo script). */
  const looseTimers = useRef(new Set<number>());

  // ── transport helpers ─────────────────────────────────────────────────────
  const emit = useCallback(
    (msg: ServerMessage) => {
      if (isStemRouted(msg)) {
        // Same entry point (and turn_id guard) as the live RTVI listener.
        handleStemBrainMessage(msg);
        return;
      }
      if (msg.type === 'telemetry') {
        if (msg.vad === 'BARGE_IN' || msg.vad === 'SPEAKING') onUserStartedSpeaking();
        if (msg.final_transcript !== undefined) markCardPending();
      }
      dispatch({ kind: 'server', msg });
    },
    [handleStemBrainMessage, markCardPending, onUserStartedSpeaking],
  );

  const at = useCallback((turn: number, delay: number, fn: () => void) => {
    const id = window.setTimeout(() => {
      timers.current.get(turn)?.delete(id);
      fn();
    }, delay);
    if (!timers.current.has(turn)) timers.current.set(turn, new Set());
    timers.current.get(turn)!.add(id);
  }, []);

  const later = useCallback((delay: number, fn: () => void) => {
    const id = window.setTimeout(() => {
      looseTimers.current.delete(id);
      fn();
    }, delay);
    looseTimers.current.add(id);
  }, []);

  const cancelTurn = useCallback((turn: number) => {
    timers.current.get(turn)?.forEach((id) => window.clearTimeout(id));
    timers.current.delete(turn);
  }, []);

  const cancelAll = useCallback(() => {
    timers.current.forEach((set) => set.forEach((id) => window.clearTimeout(id)));
    timers.current.clear();
    looseTimers.current.forEach((id) => window.clearTimeout(id));
    looseTimers.current.clear();
  }, []);

  useEffect(() => cancelAll, [cancelAll]);

  // ── scripted turn timeline ────────────────────────────────────────────────
  /**
   * Plays one student→tutor exchange as a sequence of contract messages.
   * `userAlreadySpeaking` skips the initial VAD SPEAKING edge (barge-in case).
   */
  const playTurn = useCallback(
    (script: TurnScript, turn: number, opts: { startDelay?: number; userAlreadySpeaking?: boolean } = {}) => {
      const boosted = keytermsRef.current;
      const partials = boosted || !script.partialsRaw ? script.partials : script.partialsRaw;
      const final = boosted || !script.finalRaw ? script.final : script.finalRaw;
      const t0 = opts.startDelay ?? 0;
      const step = 270;

      if (!opts.userAlreadySpeaking) {
        at(turn, t0, () => emit({ type: 'telemetry', turn_id: turn, vad: 'SPEAKING', language: script.language }));
      } else {
        at(turn, t0, () => emit({ type: 'telemetry', turn_id: turn, language: script.language }));
      }

      partials.forEach((p, i) => {
        at(turn, t0 + 120 + i * step, () => emit({ type: 'telemetry', turn_id: turn, partial_transcript: p }));
      });

      // Topic detected from the first partial → hot-swap the keyterm booster.
      at(turn, t0 + 120 + step, () =>
        emit({ type: 'keyterms_update', turn_id: turn, topic: script.topic, keyterms: script.keyterms }),
      );

      const tEnd = t0 + 120 + partials.length * step + 80;
      at(turn, tEnd, () => {
        emit({ type: 'telemetry', turn_id: turn, vad: 'SILENT', final_transcript: final });
        const sourceMap: Record<string, string> = {
          algorithms: 'ExamBench • Dijkstra & Shortest Path',
          circuits: 'NCERT Class 12 Physics • Ch. 3 Current Electricity',
          big_o: 'ExamBench CS • Complexity & Sorting',
        };
        emit({
          type: 'guardrail_update',
          turn_id: turn,
          decision: 'IN_CONTEXT',
          score: 0.84,
          source: sourceMap[script.topic] ?? 'NCERT • STEM Syllabus',
          latency_ms: 14.2,
          query: final,
        });
      });

      const ttfa = jitter(script.ttfaMs, 35);
      const tBot = tEnd + ttfa;
      at(turn, tBot, () => {
        emit({ type: 'telemetry', turn_id: turn, ttfa_ms: ttfa });
        emit({ type: 'bot-started-speaking', turn_id: turn });
      });
      at(turn, tBot + 140, () => emit({ type: 'ui_morph', turn_id: turn, card: script.card }));

      const chunkGap = 380;
      script.tutorChunks.forEach((c, i) => {
        at(turn, tBot + 60 + i * chunkGap, () => emit({ type: 'bot-tts-text', turn_id: turn, text: c }));
      });
      const tStop = tBot + 60 + script.tutorChunks.length * chunkGap + 250;
      at(turn, tStop, () => emit({ type: 'bot-stopped-speaking', turn_id: turn }));

      return tStop;
    },
    [at, emit],
  );

  const ensureLive = useCallback(() => {
    if (mutedRef.current) setMuted(false);
    if (stateRef.current.connection !== 'live') {
      dispatch({ kind: 'connection', value: 'live' });
    }
  }, []);

  /** Barge into the in-flight tutor turn and continue with `next`. */
  const bargeInto = useCallback(
    (next: TurnScript) => {
      const oldTurn = serverTurn.current;
      cancelTurn(oldTurn);
      const newTurn = ++serverTurn.current;
      const cutoff = jitter(188, 22);

      // Student voice onset detected → server flushes TTS and reports cutoff.
      emit({ type: 'telemetry', turn_id: newTurn, vad: 'BARGE_IN', barge_in_ms: cutoff });

      // Late packets from the interrupted turn still arrive over the network.
      // The reducer drops the stale bot text; the stale ui_morph lands after the
      // new turn's keyterms_update (~770 ms), so Person 2's turn_id rule drops it.
      later(110, () => emit({ type: 'bot-tts-text', turn_id: oldTurn, text: ' …aur phir relaxation step' }));
      later(950, () => emit({ type: 'ui_morph', turn_id: oldTurn, card: SCRIPTS.dsa.card }));

      playTurn(next, newTurn, { startDelay: 380, userAlreadySpeaking: true });
    },
    [cancelTurn, emit, later, playTurn],
  );

  /** Start a fresh turn; if the tutor is mid-sentence this *is* a barge-in. */
  const startTurn = useCallback(
    (script: TurnScript, opts: { noisy?: boolean } = {}) => {
      ensureLive();
      setNoiseFloorDb(opts.noisy ? NOISY_FLOOR : QUIET_FLOOR);
      if (stateRef.current.orb === 'SPEAKING') {
        bargeInto(script);
        return;
      }
      cancelTurn(serverTurn.current);
      const turn = ++serverTurn.current;
      playTurn(script, turn);
    },
    [bargeInto, cancelTurn, ensureLive, playTurn],
  );

  // Orb snaps from the rose BARGE_IN flash straight back to LISTENING.
  useEffect(() => {
    if (state.orb !== 'BARGE_IN') return;
    const id = window.setTimeout(() => dispatch({ kind: 'barge_in_settle' }), 420);
    return () => window.clearTimeout(id);
  }, [state.orb, state.turnId]);

  // ── simulated audio level (replace with WebAudio analyser) ────────────────
  useEffect(() => {
    let raf = 0;
    const tick = (t: number) => {
      const s = stateRef.current;
      const noisy = noiseRef.current > -40;
      let target = 0;
      if (s.connection !== 'live') target = 0;
      else if (s.orb === 'BARGE_IN') target = 1;
      else if (s.orb === 'SPEAKING') target = 0.42 + 0.38 * Math.abs(Math.sin(t / 170) * Math.sin(t / 61)) + Math.random() * 0.08;
      else if (mutedRef.current) target = 0;
      else if (s.vad === 'SPEAKING') target = 0.32 + Math.random() * 0.45;
      else target = (noisy ? 0.16 : 0.04) + Math.random() * (noisy ? 0.12 : 0.03);
      levelRef.current += (target - levelRef.current) * 0.18;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // ── public API ────────────────────────────────────────────────────────────
  const reset = useCallback(() => {
    cancelAll();
    serverTurn.current = 0;
    modeIdx.current = 0;
    setMuted(false);
    setNoiseFloorDb(QUIET_FLOOR);
    resetStem();
    dispatch({ kind: 'reset' });
  }, [cancelAll, resetStem]);

  const simulator = useMemo<VoiceSession['simulator']>(
    () => ({
      choreographLesson: () => {
        ensureLive();
        setNoiseFloorDb(QUIET_FLOOR);
        cancelTurn(serverTurn.current);
        const turn = ++serverTurn.current;
        const query = "Explain Newton's Second Law with a solved example";
        emit({ type: 'telemetry', turn_id: turn, vad: 'SPEAKING', language: 'en-IN' });
        at(turn, 100, () => emit({ type: 'telemetry', turn_id: turn, partial_transcript: "Explain Newton's Second Law" }));
        at(turn, 260, () => emit({ type: 'telemetry', turn_id: turn, vad: 'SILENT', final_transcript: query }));
        at(turn, 320, () => {
          emit({
            type: 'keyterms_update',
            turn_id: turn,
            topic: 'classical_mechanics',
            keyterms: ["Newton's Second Law", 'Net Force', 'Acceleration', 'Mass', 'Vector', 'Inertia'],
          });
          emit({
            type: 'ui_morph',
            turn_id: turn,
            action: 'choreograph_lesson',
            target_zone: 'auto',
            card: {
              card_type: 'formula_card',
              title: "Newton's Second Law of Motion",
              latex: 'F_{\\text{net}} = m \\cdot a',
              highlight_term: 'F_{\\text{net}}',
              note: 'The acceleration of an object is directly proportional to the net force and inversely proportional to its mass.',
              concept_breakdown:
                'Force and acceleration are vectors in the exact same direction ($\\vec{F}_{\\text{net}} = m\\vec{a}$). Heavier mass $m$ resists change in motion, so for the same push, double the mass halves acceleration. Only the net unbalanced force changes velocity.',
              solved_example: {
                problem: 'A horizontal force of $36\\text{ N}$ pushes a $12\\text{ kg}$ crate on a smooth floor. Find its acceleration $a$ and speed after $4\\text{ s}$ starting from rest.',
                steps: [
                  'Identify given quantities: $F_{\\text{net}} = 36\\text{ N}$ and mass $m = 12\\text{ kg}$.',
                  'Rearrange Newton’s Second Law: $a = \\frac{F_{\\text{net}}}{m}$.',
                  'Substitute values: $a = \\frac{36}{12} = 3\\text{ m/s}^2$ along the push direction.',
                  'Velocity after $4\\text{ s}$ from rest ($u = 0$): $v = u + at = 0 + 3(4) = 12\\text{ m/s}$.',
                ],
                answer: '$a = 3\\text{ m/s}^2$, speed after $4\\text{ s}$ is $12\\text{ m/s}$.',
                difficulty: 'easy',
              },
              follow_ups: ['What if friction is 6 N?', 'Solve another question', 'Explain with an easier example'],
              misconception_alert: null,
            },
          });
          emit({ type: 'telemetry', turn_id: turn, ttfa_ms: 410 });
          emit({ type: 'bot-started-speaking', turn_id: turn });
          emit({
            type: 'bot-tts-text',
            turn_id: turn,
            text: "Newton's second law says net force equals mass times acceleration. Pushing a 12 kg crate with 36 newtons accelerates it at 3 meters per second squared.",
          });
        });
        at(turn, 2800, () => emit({ type: 'bot-stopped-speaking', turn_id: turn }));
      },
      rubRightSteps: () => {
        ensureLive();
        setBoardCommand({ nonce: ++cmdSeq.current, type: 'rub_zone', zoneId: 'right_steps' });
        dispatch({ kind: 'sys_log', text: '🧽 Duster swept across right solved steps (formula preserved)' });
      },
      solveDoubtInRubbed: () => {
        ensureLive();
        setNoiseFloorDb(QUIET_FLOOR);
        cancelTurn(serverTurn.current);
        const turn = ++serverTurn.current;
        const query = 'What if friction is 6 N?';
        emit({ type: 'telemetry', turn_id: turn, vad: 'SPEAKING', language: 'en-IN' });
        at(turn, 100, () => emit({ type: 'telemetry', turn_id: turn, partial_transcript: 'What if friction is' }));
        at(turn, 240, () => emit({ type: 'telemetry', turn_id: turn, vad: 'SILENT', final_transcript: query }));
        at(turn, 300, () => {
          emit({
            type: 'ui_morph',
            turn_id: turn,
            action: 'solve_in_rubbed',
            target_zone: 'rubbed_slot',
            card: {
              card_type: 'formula_card',
              title: 'With 6 N Friction',
              latex: 'F_{\\text{net}} = F_{\\text{push}} - f_{\\text{friction}}',
              highlight_term: 'f_{\\text{friction}}',
              note: 'Friction opposes motion, reducing net unbalanced force on the crate.',
              concept_breakdown: 'Subtract opposing $6\\text{ N}$ friction from $36\\text{ N}$ push before dividing by $12\\text{ kg}$.',
              solved_example: {
                problem: 'Doubt: What if kinetic friction $f = 6\\text{ N}$ opposes the $36\\text{ N}$ push on the $12\\text{ kg}$ crate?',
                steps: [
                  'Subtract opposing friction from push: $F_{\\text{net}} = 36\\text{ N} - 6\\text{ N} = 30\\text{ N}$.',
                  'Apply Newton’s Second Law with $m = 12\\text{ kg}$: $a = \\frac{F_{\\text{net}}}{m} = \\frac{30}{12}$.',
                  'Compute updated acceleration: $a = 2.5\\text{ m/s}^2$ (down from $3\\text{ m/s}^2$).',
                ],
                answer: '$F_{\\text{net}} = 30\\text{ N} \\Rightarrow a = 2.5\\text{ m/s}^2$.',
                difficulty: 'easy',
              },
              follow_ups: ['What if mass doubles to 24 kg?', 'Solve another question', 'Explain with an easier example'],
              misconception_alert: null,
            },
          });
          emit({ type: 'telemetry', turn_id: turn, ttfa_ms: 360 });
          emit({ type: 'bot-started-speaking', turn_id: turn });
          emit({
            type: 'bot-tts-text',
            turn_id: turn,
            text: 'Friction opposes the push, so net force becomes 36 minus 6, equal to 30 newtons. Divided by 12 kilograms, acceleration drops to 2.5 meters per second squared.',
          });
        });
        at(turn, 2600, () => emit({ type: 'bot-stopped-speaking', turn_id: turn }));
      },
      wipeFullBoard: () => {
        ensureLive();
        setBoardCommand({ nonce: ++cmdSeq.current, type: 'wipe_full' });
        dispatch({ kind: 'sys_log', text: '🧹 Full board duster wipe triggered' });
      },
      hinglishDsaTurn: () => startTurn(SCRIPTS.dsa),
      marathiCircuitsTurn: () => startTurn(SCRIPTS.circuits),
      bigOPlotTurn: () => startTurn(SCRIPTS.bigO),
      modeUpdate: () => {
        const m = MODE_CYCLE[modeIdx.current++ % MODE_CYCLE.length];
        emit({ type: 'mode_update', turn_id: serverTurn.current, personality: m.personality, socratic: m.socratic });
      },
      lectureNotes: () => emit({ type: 'lecture_notes', turn_id: serverTurn.current, markdown: LECTURE_NOTES_MD }),
      staleTurnTest: () => {
        ensureLive();
        const latest = Math.max(serverTurn.current, latestTurnIdRef.current);
        if (latest < 2) {
          // Need a turn newer than 1 on the board first.
          cancelTurn(serverTurn.current);
          const turn = (serverTurn.current = Math.max(2, latest + 1));
          emit({ type: 'keyterms_update', turn_id: turn, topic: SCRIPTS.bigO.topic, keyterms: SCRIPTS.bigO.keyterms });
          emit({ type: 'ui_morph', turn_id: turn, card: BIG_O_CARD });
        }
        dispatch({ kind: 'sys_log', text: `▶ guard test: ui_morph turn_id 1 vs latest ${Math.max(2, latest)}` });
        later(700, () => emit({ type: 'ui_morph', turn_id: 1, card: STALE_TEST_CARD }));
      },
      noisyRecovery: () => startTurn(SCRIPTS.recovery, { noisy: true }),
      outOfContextQuestion: () => {
        ensureLive();
        setNoiseFloorDb(QUIET_FLOOR);
        cancelTurn(serverTurn.current);
        const turn = ++serverTurn.current;
        const query = "Who won yesterday's IPL match?";
        emit({ type: 'telemetry', turn_id: turn, vad: 'SPEAKING', language: 'en-IN' });
        at(turn, 140, () => emit({ type: 'telemetry', turn_id: turn, partial_transcript: 'Who won yesterday' }));
        at(turn, 360, () => emit({ type: 'telemetry', turn_id: turn, vad: 'SILENT', final_transcript: query }));
        at(turn, 376, () => {
          emit({
            type: 'guardrail_update',
            turn_id: turn,
            decision: 'OUT_OF_CONTEXT',
            score: 0.19,
            source: 'NCERT Class 12 Physics • Electrostatics',
            latency_ms: 16.0,
            query,
          });
          emit({ type: 'telemetry', turn_id: turn, ttfa_ms: 185 });
          emit({ type: 'bot-started-speaking', turn_id: turn });
          emit({
            type: 'bot-tts-text',
            turn_id: turn,
            text: 'This question is out of context. Please ask relevant STEM or NCERT questions.',
          });
        });
        at(turn, 1950, () => emit({ type: 'bot-stopped-speaking', turn_id: turn }));
      },
      bargeIn: () => {
        ensureLive();
        setNoiseFloorDb(QUIET_FLOOR);
        if (stateRef.current.orb === 'SPEAKING') {
          bargeInto(SCRIPTS.bigO);
          return;
        }
        // Nobody is talking yet: start a tutor answer, then cut it off mid-sentence.
        cancelTurn(serverTurn.current);
        const turn = ++serverTurn.current;
        dispatch({ kind: 'sys_log', text: '▶ priming tutor speech for barge-in demo' });
        emit({ type: 'telemetry', turn_id: turn, language: 'hi-IN / en-IN' });
        emit({ type: 'keyterms_update', turn_id: turn, topic: SCRIPTS.dsa.topic, keyterms: SCRIPTS.dsa.keyterms });
        emit({ type: 'ui_morph', turn_id: turn, card: SCRIPTS.dsa.card });
        emit({ type: 'bot-started-speaking', turn_id: turn });
        SCRIPTS.dsa.tutorChunks.slice(0, 3).forEach((c, i) => {
          at(turn, 80 + i * 320, () => emit({ type: 'bot-tts-text', turn_id: turn, text: c }));
        });
        at(turn, 1150, () => bargeInto(SCRIPTS.bigO));
      },
      reset,
      playDemo: () => {
        reset();
        later(500, () => startTurn(SCRIPTS.dsa));
        later(3700, () => bargeInto(SCRIPTS.bigO));
        later(10800, () => startTurn(SCRIPTS.circuits));
        later(17600, () => startTurn(SCRIPTS.recovery, { noisy: true }));
      },
    }),
    [at, bargeInto, cancelTurn, emit, ensureLive, later, latestTurnIdRef, reset, startTurn],
  );

  const controls = useMemo<VoiceSession['controls']>(
    () => ({
      toggleMute: () => setMuted((m) => !m),
      endCall: () => {
        cancelAll();
        setNoiseFloorDb(QUIET_FLOOR);
        dispatch({ kind: 'connection', value: 'ended' });
      },
      reconnect: () => {
        dispatch({ kind: 'connection', value: 'connecting' });
        later(700, () => dispatch({ kind: 'connection', value: 'live' }));
      },
      setKeytermsEnabled: (on) => {
        setKeytermsEnabledState(on);
        dispatch({ kind: 'sys_log', text: `⚙ keyterm boosting ${on ? 'ON' : 'OFF'}` });
      },
      selectMic: (id) => {
        setSelectedMicId(id);
        const label = MIC_DEVICES.find((d) => d.id === id)?.label ?? id;
        dispatch({ kind: 'sys_log', text: `🎙 input → ${label}` });
      },
      chooseRecoveryOption: (optionId) => {
        setNoiseFloorDb(QUIET_FLOOR);
        startTurn(optionId === 'kcl' ? SCRIPTS.kcl : { ...SCRIPTS.circuits, partials: ['Voltage', 'Voltage law'], final: 'Voltage law — KVL.', partialsRaw: undefined, finalRaw: undefined });
      },
      runStarter: (id) => startTurn(SCRIPTS[id]),
    }),
    [cancelAll, later, startTurn],
  );

  return {
    state,
    stem,
    levelRef,
    muted,
    keytermsEnabled,
    noiseFloorDb,
    micDevices: MIC_DEVICES,
    selectedMicId,
    controls,
    simulator,
    boardCommand,
  };
}
