/**
 * useVoiceSession — the LIVE twin of `useMockVoiceSession` (same `VoiceSession` shape).
 *
 * Talks to the `voice_full` backend (`python bot.py -t webrtc`, port 7860):
 *   • SmallWebRTC signalling: POST {BOT_URL}/api/offer { sdp, type } → answer.
 *   • Ordered "chat" data channel carrying RTVI messages (`label: "rtvi-ai"`).
 *   • Server events arrive as `{ label, type: "server-message", data: ev }`:
 *       telemetry / flush_audio            → sessionReducer (via liveAdapter)
 *       keyterms_update / ui_morph /
 *       mode_update / lecture_notes        → handleStemBrainMessage (turn_id guard)
 *   • Standard RTVI bot events (bot-started-speaking, bot-tts-text, …) drive the
 *     orb + tutor caption; they get the active server turn_id attached.
 *   • Client actions go out as `client-message` `{ t, d: { action, ... } }`:
 *       force_wake, force_sleep, export_notes, set_mode, follow_up,
 *       apply_remediation, clear_remediation (Test Mode weak-topic remediation),
 *       attach_voiceprint, set_voice_lock, clear_voiceprint (Voice Lock),
 *       set_accessibility_config (Calm Mode flags: sent on connect and on every change),
 *       resume_from_break / trigger_break ("Take a break Edi"), next_step_request (Next Step).
 *   • Calm Mode server events: session_break_state, tutor_caption, roadmap_update, accessibility_config_update.
 *
 * Barge-in fence (voice_full integration_readme §3C): on `flush_audio` the bot
 * <audio> is muted at once; it is unmuted when a telemetry snapshot arrives with
 * `turn_id >= flushedTurn` and `vad_state === "SILENT"`.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { initialSessionState, sessionReducer } from '../lib/sessionReducer';
import type { SessionState } from '../lib/sessionReducer';
import { adaptTelemetry, initialTelemetryCursor, LIVE_STARTER_QUESTIONS } from '../lib/liveAdapter';
import type { TelemetryCursor, VoiceFullTelemetry } from '../lib/liveAdapter';
import { useStemBrainEvents } from './useStemBrainEvents';
import { useCalmMode } from '../lib/calmMode';
import { BREAK_MODE_CONFIG, CALM_MODE_CONFIG, NEXT_STEP_CONFIG, ROADMAP_STEPS } from '../config/calmModeConfig';
import type {
  BreakModeInfo,
  LiveVoiceInfo,
  MicDevice,
  RoadmapState,
  StepCaption,
  StepCaptionsInfo,
  TerminatorModeInfo,
  VoiceLockInfo,
  VoiceSession,
} from './useMockVoiceSession';

type TerminatorModeView = Omit<TerminatorModeInfo, 'setEnabled' | 'commit' | 'cancel'>;
const initialTerminatorMode: TerminatorModeView = {
  enabled: false,
  turnOpen: false,
  draft: '',
  partial: '',
  vadSpeaking: false,
  remainingS: null,
  warning: false,
};
import { clearVoiceprint, enrollVoiceprint, testVoiceprint, voiceprintStatus } from '../lib/voiceprint';

type VoiceLockView = Omit<VoiceLockInfo, 'enroll' | 'test' | 'setLocked' | 'remove' | 'pauseCallMic'>;
const initialVoiceLock: VoiceLockView = {
  available: null,
  enrolled: false,
  locked: false,
  serverLocked: false,
  selfSimilarity: null,
  score: null,
  verified: null,
  blocked: 0,
};

/** Backend origin. Empty = same origin (Vite dev server proxies /api → :7860). */
const BOT_URL = ((import.meta.env.VITE_BOT_URL as string | undefined) ?? '').replace(/\/$/, '');
/**
 * Skip the "Edi" wake word on connect. Off by default: the privacy gate stays
 * closed (no answer, no cloud audio) until the student actually says "Edi".
 * Set VITE_AUTO_WAKE=true to open it as soon as the Studio connects.
 */
const AUTO_WAKE = (import.meta.env.VITE_AUTO_WAKE as string | undefined) === 'true';

const STEM_TYPES = new Set(['keyterms_update', 'ui_morph', 'mode_update', 'lecture_notes', 'guardrail_update']);

const uid = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)).slice(0, 8);

const MIC_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  sampleRate: 16000,
  channelCount: 1,
};

function rms(analyser: AnalyserNode, buf: Float32Array): number {
  analyser.getFloatTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  return Math.sqrt(sum / buf.length);
}

export function useVoiceSession(): VoiceSession {
  const [core, dispatch] = useReducer(sessionReducer, initialSessionState, (s) => ({ ...s, connection: 'connecting' as const }));

  // ── transport refs ────────────────────────────────────────────────────────
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const botAnalyserRef = useRef<AnalyserNode | null>(null);
  const attemptRef = useRef(0);

  // ── server-turn bookkeeping ───────────────────────────────────────────────
  const cursorRef = useRef<TelemetryCursor>(initialTelemetryCursor);
  const serverTurnRef = useRef(0);
  const flushedTurnRef = useRef<number | null>(null);
  const autoWokeRef = useRef(false);

  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const [keytermsEnabled, setKeytermsEnabledState] = useState(true);
  const [noiseFloorDb, setNoiseFloorDb] = useState(-52);
  const [micDevices, setMicDevices] = useState<MicDevice[]>([{ id: 'default', label: 'Default microphone' }]);
  const [selectedMicId, setSelectedMicId] = useState('default');
  const [info, setInfo] = useState<Omit<LiveVoiceInfo, 'wake' | 'sleep' | 'exportNotes' | 'setBackendMode' | 'applyRemediation' | 'clearRemediation' | 'setSuspended' | 'voiceLock' | 'terminatorMode' | 'breakMode' | 'stepCaptions' | 'roadmap'>>({
    sessionState: 'DISCONNECTED',
    backendMode: 'cloud',
    cloudBytesSent: 0,
    activeKeytermCount: 0,
    error: null,
    botUrl: BOT_URL || window.location.origin,
  });
  const [terminatorMode, setTerminatorMode] = useState<TerminatorModeView>(initialTerminatorMode);

  // ── "Take a break Edi" + one-step captions (server-driven) ─────────────────
  const [onBreak, setOnBreak] = useState(false);
  const [stepCaption, setStepCaption] = useState<StepCaption | null>(null);
  const [roadmap, setRoadmap] = useState<RoadmapState | null>(null);

  // ── Calm Mode: resolved flags (master && preset), read on connect via a ref ──
  const { effective: calmFlags } = useCalmMode();
  const calmFlagsRef = useRef(calmFlags);
  calmFlagsRef.current = calmFlags;

  const levelRef = useRef(0);

  // ── Voice Lock: token lives in memory only (never localStorage) ───────────
  const [voiceLock, setVoiceLock] = useState<VoiceLockView>(initialVoiceLock);
  const vlTokenRef = useRef<string | null>(null);
  const vlAttachedRef = useRef(false); // server session holds it (wiped on disconnect)
  const vlWantLockRef = useRef(false);
  const micPausedRef = useRef(false);
  /** Why the tutor is auto-stopped right now ("hidden" browser tab, "app_tab" away from Studio). */
  const suspendReasonsRef = useRef<Set<string>>(new Set());
  const micAllowed = () => !mutedRef.current && !micPausedRef.current && suspendReasonsRef.current.size === 0;
  const notifyRef = useRef<(text: string, tone?: 'info' | 'ok' | 'warn') => void>(() => undefined);

  /** Drop the client's handle on the voiceprint (server already erased it, or will). */
  const forgetVoiceprint = useCallback((why?: string) => {
    if (!vlTokenRef.current) return;
    vlTokenRef.current = null;
    vlAttachedRef.current = false;
    vlWantLockRef.current = false;
    setVoiceLock((v) => ({ ...v, enrolled: false, locked: false, serverLocked: false, selfSimilarity: null, score: null, verified: null }));
    if (why) {
      dispatch({ kind: 'sys_log', text: `🗑 ${why}` });
      notifyRef.current(why, 'info');
    }
  }, []);

  // ── RTVI send helpers ─────────────────────────────────────────────────────
  const rtviSend = useCallback((type: string, data: unknown) => {
    const dc = dcRef.current;
    if (!dc || dc.readyState !== 'open') return false;
    dc.send(JSON.stringify({ label: 'rtvi-ai', type, id: uid(), data }));
    return true;
  }, []);

  const clientAction = useCallback(
    (action: string, extra: Record<string, unknown> = {}) => rtviSend('client-message', { t: action, d: { action, ...extra } }),
    [rtviSend],
  );

  const sendFollowUp = useCallback(
    (text: string, turnId: number) => rtviSend('client-message', { t: 'follow_up', d: { text, turn_id: turnId } }),
    [rtviSend],
  );

  const stem = useStemBrainEvents({ onLog: (e) => dispatch({ kind: 'stem_log', ...e }), sendFollowUp });
  const { handleStemBrainMessage, onUserStartedSpeaking, markCardPending, notify, reset: resetStem } = stem;
  notifyRef.current = notify;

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
  const stateRef = useRef(state);
  stateRef.current = state;

  // ── incoming server events ────────────────────────────────────────────────
  const setBotAudioMuted = useCallback((on: boolean) => {
    if (audioElRef.current) audioElRef.current.muted = on;
  }, []);

  const onTelemetry = useCallback(
    (ev: VoiceFullTelemetry) => {
      serverTurnRef.current = Math.max(serverTurnRef.current, ev.turn_id ?? 0);
      const { msg, next } = adaptTelemetry(ev, cursorRef.current);
      cursorRef.current = next;

      // Barge-in fence release.
      const flushed = flushedTurnRef.current;
      if (flushed !== null && ev.turn_id >= flushed && ev.vad_state === 'SILENT') {
        flushedTurnRef.current = null;
        setBotAudioMuted(false);
      }

      if (AUTO_WAKE && !autoWokeRef.current && ev.session_state === 'PRIVACY_STANDBY') {
        autoWokeRef.current = clientAction('force_wake');
      }

      setInfo((i) => ({
        ...i,
        sessionState: (ev.session_state as LiveVoiceInfo['sessionState']) ?? i.sessionState,
        backendMode: ev.mode ?? i.backendMode,
        cloudBytesSent: ev.cloud_audio_bytes_sent ?? i.cloudBytesSent,
        activeKeytermCount: ev.active_keyterm_count ?? i.activeKeytermCount,
        noiseProfile: ev.noise_profile ?? i.noiseProfile,
        ambientNoiseDbfs: ev.ambient_noise_dbfs !== undefined ? ev.ambient_noise_dbfs : i.ambientNoiseDbfs,
        noiseSuppressedPct: ev.noise_suppressed_pct ?? i.noiseSuppressedPct,
        error: ev.error ? `${ev.error}` : i.error,
      }));

      if (ev.voice_lock_enabled !== undefined) {
        setVoiceLock((v) => ({
          ...v,
          serverLocked: !!ev.voice_lock_enabled,
          score: typeof ev.speaker_score === 'number' ? ev.speaker_score : v.score,
          verified: typeof ev.speaker_verified === 'boolean' ? ev.speaker_verified : v.verified,
          blocked: ev.speaker_blocked_count ?? v.blocked,
        }));
      }

      if (ev.terminator_mode !== undefined) {
        setTerminatorMode({
          enabled: !!ev.terminator_mode,
          turnOpen: !!ev.terminator_turn_open,
          draft: ev.terminator_draft ?? '',
          partial: ev.partial_transcript ?? '',
          vadSpeaking: ev.vad_state === 'SPEAKING',
          remainingS: typeof ev.terminator_remaining_s === 'number' ? ev.terminator_remaining_s : null,
          warning: !!ev.terminator_warning,
        });
      }

      if (ev.wake_event) {
        const w = ev.wake_event;
        if (w === 'VOICE_BLOCKED') {
          const sc = typeof ev.speaker_score === 'number' ? ev.speaker_score.toFixed(2) : '?';
          dispatch({ kind: 'sys_log', text: `🔒 BLOCKED non-enrolled voice (score ${sc})` });
          notify(`Ignored another voice (match ${sc}) — My Voice Only is on`, 'warn');
        } else {
          dispatch({ kind: 'sys_log', text: `★ ${w}` });
        }
        if (w === 'VOICEPRINT_NOT_FOUND') forgetVoiceprint('Voiceprint expired on the server — set up your voice again');
        else if (w === 'VOICE_LOCK_UNAVAILABLE') notify('Voice Lock unavailable on the server — answering all voices', 'warn');
        else if (w === 'VOICEPRINT_ATTACHED' && vlWantLockRef.current) notify('My Voice Only is on — other voices are ignored', 'ok');
        if (w === 'EDI_DETECTED') notify(ev.wake_keyword === 'FORCE_WAKE' ? 'Tutor is listening — ask your doubt' : 'Heard “Edi” — ask your doubt', 'ok');
        else if (w === 'TERMINATOR_COMMITTED') notify('Heard “Done” — sending to Edi…', 'ok');
        else if (w.startsWith('SLEEP_')) notify('Privacy standby — say “Edi” to wake the tutor', 'info');
        else if (w.startsWith('MODE_PENDING_')) notify(`Mode switches to ${w.slice(13).toLowerCase()} on reconnect`, 'info');
      }
      if (ev.error) {
        dispatch({ kind: 'sys_log', text: `! ${ev.error}` });
        if (ev.error === 'stt_reconnect') {
          notify('Connection to Sarvam STT dropped — reconnecting…', 'warn');
        } else {
          notify(`Backend: ${ev.error}`, 'warn');
        }
      }

      if (!msg) return;
      if (msg.vad === 'BARGE_IN' || msg.vad === 'SPEAKING') onUserStartedSpeaking();
      if (msg.final_transcript !== undefined) markCardPending();
      dispatch({ kind: 'server', msg });
    },
    [clientAction, forgetVoiceprint, markCardPending, notify, onUserStartedSpeaking, setBotAudioMuted],
  );

  const onServerEvent = useCallback(
    (ev: Record<string, unknown>) => {
      const type = ev.type;
      if (typeof type !== 'string') return;
      if (STEM_TYPES.has(type)) {
        handleStemBrainMessage(ev);
        return;
      }
      if (type === 'telemetry') {
        onTelemetry(ev as unknown as VoiceFullTelemetry);
        return;
      }
      if (type === 'session_break_state') {
        const brk = ev.on_break === true;
        setOnBreak(brk);
        dispatch({ kind: 'sys_log', text: `★ ${brk ? 'BREAK_ON' : 'BREAK_OFF'} (${String(ev.source ?? '?')})` });
        return;
      }
      if (type === 'tutor_caption') {
        const turnId = typeof ev.turn_id === 'number' ? ev.turn_id : 0;
        const text = typeof ev.text === 'string' ? ev.text : '';
        // The latest turn's caption replaces the previous one; an older turn never overwrites it.
        setStepCaption((prev) =>
          prev && turnId < prev.turnId
            ? prev
            : { turnId, text: text || prev?.text || '', isFinal: ev.is_final === true, interrupted: ev.interrupted === true },
        );
        return;
      }
      if (type === 'roadmap_update') {
        const turnId = typeof ev.turn_id === 'number' ? ev.turn_id : 0;
        const steps = Array.isArray(ev.steps) && ev.steps.length ? (ev.steps as RoadmapState['steps']) : [...ROADMAP_STEPS];
        const next: RoadmapState = {
          turnId,
          enabled: ev.enabled === true,
          topic: typeof ev.topic === 'string' ? ev.topic : null,
          topicLabel: typeof ev.topic_label === 'string' ? ev.topic_label : null,
          currentIndex: typeof ev.current_index === 'number' ? Math.max(0, Math.min(steps.length - 1, ev.current_index)) : 0,
          completed: ev.completed === true,
          steps,
        };
        setRoadmap((prev) => (prev && turnId < prev.turnId ? prev : next));
        return;
      }
      if (type === 'accessibility_config_update') {
        const on = Object.keys(calmFlagsRef.current).filter((k) => ev[k] === true);
        dispatch({
          kind: 'sys_log',
          text: `★ ${CALM_MODE_CONFIG.label}: ${on.length ? on.join(', ') : 'off'} · tts pace ${String(ev.tts_pace ?? '?')}`,
        });
        return;
      }
      if (type === 'flush_audio') {
        const turn = typeof ev.turn_id === 'number' ? ev.turn_id : serverTurnRef.current + 1;
        // < 50 ms gate: silence stale tutor audio before anything else.
        setBotAudioMuted(true);
        flushedTurnRef.current = turn;
        serverTurnRef.current = Math.max(serverTurnRef.current, turn);
        onUserStartedSpeaking();
        if (cursorRef.current.vad !== 'BARGE_IN' || cursorRef.current.turn !== turn) {
          cursorRef.current = { ...cursorRef.current, turn, vad: 'BARGE_IN', partial: '', final: '' };
          dispatch({ kind: 'server', msg: { type: 'telemetry', turn_id: turn, vad: 'BARGE_IN' } });
        }
      }
    },
    [handleStemBrainMessage, onTelemetry, onUserStartedSpeaking, setBotAudioMuted],
  );

  const onDataMessage = useCallback(
    (raw: string) => {
      let msg: { label?: string; type?: string; data?: unknown };
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      const turn_id = serverTurnRef.current;
      const data = (msg.data ?? {}) as Record<string, unknown>;
      switch (msg.type) {
        case 'server-message':
          if (msg.data && typeof msg.data === 'object') onServerEvent(data);
          break;
        case 'bot-ready':
          dispatch({ kind: 'sys_log', text: '● bot ready' });
          if (AUTO_WAKE && !autoWokeRef.current) autoWokeRef.current = clientAction('force_wake');
          break;
        case 'bot-started-speaking':
          dispatch({ kind: 'server', msg: { type: 'bot-started-speaking', turn_id } });
          break;
        case 'bot-stopped-speaking':
          dispatch({ kind: 'server', msg: { type: 'bot-stopped-speaking', turn_id } });
          break;
        case 'bot-tts-text':
          // Text from a turn the student just interrupted: drop it with the audio.
          if (flushedTurnRef.current !== null) break;
          if (typeof data.text === 'string') {
            const prev = stateRef.current.caption.tutor?.text ?? '';
            const sep = prev && !/\s$/.test(prev) && !/^[\s.,!?;:]/.test(data.text) ? ' ' : '';
            dispatch({ kind: 'server', msg: { type: 'bot-tts-text', turn_id, text: sep + data.text } });
          }
          break;
        case 'user-started-speaking':
          onUserStartedSpeaking();
          break;
        case 'error':
          notify(`Backend error: ${String(data.message ?? data.error ?? 'unknown')}`, 'warn');
          break;
        default:
          break;
      }
    },
    [clientAction, notify, onServerEvent, onUserStartedSpeaking],
  );

  // ── audio level (orb) ─────────────────────────────────────────────────────
  useEffect(() => {
    let raf = 0;
    const buf = new Float32Array(1024);
    const tick = () => {
      const s = stateRef.current;
      let target = 0;
      if (s.connection === 'live') {
        if (s.orb === 'SPEAKING' && botAnalyserRef.current) target = Math.min(1, rms(botAnalyserRef.current, buf) * 6);
        else if (!mutedRef.current && micAnalyserRef.current) target = Math.min(1, rms(micAnalyserRef.current, buf) * 8);
        if (s.orb === 'BARGE_IN') target = Math.max(target, 0.8);
      }
      levelRef.current += (target - levelRef.current) * 0.25;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Coarse noise floor from the mic, for the HUD.
  useEffect(() => {
    const buf = new Float32Array(1024);
    let floor = -60;
    const id = window.setInterval(() => {
      const a = micAnalyserRef.current;
      if (!a) return;
      const db = 20 * Math.log10(Math.max(1e-5, rms(a, buf)));
      floor = db < floor ? db : floor + 0.15 * (db - floor) * 0.1; // follows quiet quickly, loud slowly
      setNoiseFloorDb(Math.round(Math.max(-70, Math.min(-10, floor))));
    }, 500);
    return () => window.clearInterval(id);
  }, []);

  // Barge-in flash settles back to listening (same as the mock).
  useEffect(() => {
    if (state.orb !== 'BARGE_IN') return;
    const id = window.setTimeout(() => dispatch({ kind: 'barge_in_settle' }), 420);
    return () => window.clearTimeout(id);
  }, [state.orb, state.turnId]);

  // ── connect / teardown ────────────────────────────────────────────────────
  const teardown = useCallback(() => {
    attemptRef.current++;
    // The server wipes an attached voiceprint when the call drops.
    if (vlAttachedRef.current) forgetVoiceprint('Call ended — voiceprint erased from memory');
    try {
      dcRef.current?.close();
    } catch {
      /* already closed */
    }
    try {
      pcRef.current?.close();
    } catch {
      /* already closed */
    }
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    if (audioElRef.current) {
      audioElRef.current.srcObject = null;
      audioElRef.current.remove();
    }
    void audioCtxRef.current?.close().catch(() => undefined);
    pcRef.current = null;
    dcRef.current = null;
    micStreamRef.current = null;
    audioElRef.current = null;
    audioCtxRef.current = null;
    micAnalyserRef.current = null;
    botAnalyserRef.current = null;
    flushedTurnRef.current = null;
    setInfo((i) => ({ ...i, sessionState: 'DISCONNECTED' }));
    // A new server session never starts on a break or with an old caption.
    setOnBreak(false);
    setStepCaption(null);
    setRoadmap(null);
  }, [forgetVoiceprint]);

  const refreshDevices = useCallback(async () => {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const mics = list
        .filter((d) => d.kind === 'audioinput')
        .map((d, i) => ({ id: d.deviceId || `mic-${i}`, label: d.label || `Microphone ${i + 1}` }));
      if (mics.length) setMicDevices(mics);
    } catch {
      /* permissions not granted yet */
    }
  }, []);

  const connect = useCallback(
    async (deviceId?: string) => {
      teardown();
      const attempt = ++attemptRef.current;
      const stale = () => attempt !== attemptRef.current;

      // New server session restarts turn ids.
      cursorRef.current = initialTelemetryCursor;
      serverTurnRef.current = 0;
      autoWokeRef.current = false;
      resetStem();
      dispatch({ kind: 'reset' });
      dispatch({ kind: 'connection', value: 'connecting' });
      setInfo((i) => ({ ...i, error: null }));

      try {
        // No microphone (denied / none plugged in) is not fatal: connect
        // listen-only, so starter + follow-up chips still reach the tutor.
        let mic: MediaStream | null = null;
        try {
          mic = await navigator.mediaDevices.getUserMedia({
            audio: { ...MIC_CONSTRAINTS, ...(deviceId && deviceId !== 'default' ? { deviceId: { exact: deviceId } } : {}) },
          });
        } catch (micErr) {
          const why = micErr instanceof Error ? micErr.message : String(micErr);
          dispatch({ kind: 'sys_log', text: `! microphone unavailable (${why}) — listen-only` });
          notify('Microphone blocked — listen-only: use the doubt chips, or allow the mic and reconnect', 'warn');
        }
        if (stale()) {
          mic?.getTracks().forEach((t) => t.stop());
          return;
        }
        micStreamRef.current = mic;
        mic?.getAudioTracks().forEach((t) => (t.enabled = micAllowed()));
        void refreshDevices();

        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        if (mic) {
          const micAnalyser = ctx.createAnalyser();
          micAnalyser.fftSize = 1024;
          ctx.createMediaStreamSource(mic).connect(micAnalyser);
          micAnalyserRef.current = micAnalyser;
        }

        const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
        pcRef.current = pc;
        const dc = pc.createDataChannel('chat', { ordered: true });
        dcRef.current = dc;
        dc.onopen = () => {
          rtviSend('client-ready', { version: '1.0.0', about: { library: 'stemina-ui' } });
          dispatch({ kind: 'sys_log', text: '● data channel open' });
          // Calm Mode: the backend starts from the user's saved flags.
          clientAction(CALM_MODE_CONFIG.rtviAction, { ...calmFlagsRef.current });
          // Voice Lock: send the RAM token (never audio) so this call uses the voiceprint.
          const token = vlTokenRef.current;
          if (token && clientAction('attach_voiceprint', { token })) {
            vlAttachedRef.current = true;
            if (!vlWantLockRef.current) clientAction('set_voice_lock', { enabled: false });
          }
        };
        dc.onmessage = (e) => onDataMessage(String(e.data));

        const audioEl = new Audio();
        audioEl.autoplay = true;
        audioEl.style.display = 'none';
        document.body.appendChild(audioEl);
        audioElRef.current = audioEl;
        pc.ontrack = (e) => {
          if (e.track.kind !== 'audio') return;
          const stream = e.streams[0] ?? new MediaStream([e.track]);
          audioEl.srcObject = stream;
          void audioEl.play().catch(() => notify('Click anywhere to enable tutor audio', 'warn'));
          try {
            const botAnalyser = ctx.createAnalyser();
            botAnalyser.fftSize = 1024;
            ctx.createMediaStreamSource(stream).connect(botAnalyser);
            botAnalyserRef.current = botAnalyser;
          } catch {
            /* analyser is cosmetic */
          }
        };
        pc.onconnectionstatechange = () => {
          if (stale()) return;
          const s = pc.connectionState;
          if (s === 'connected') {
            dispatch({ kind: 'connection', value: 'live' });
            void ctx.resume();
          } else if (s === 'failed' || s === 'disconnected' || s === 'closed') {
            dispatch({ kind: 'connection', value: 'ended' });
            setInfo((i) => ({ ...i, sessionState: 'DISCONNECTED', error: i.error ?? `WebRTC ${s}` }));
          }
        };

        if (mic) mic.getAudioTracks().forEach((t) => pc.addTrack(t, mic!));
        else pc.addTransceiver('audio', { direction: 'recvonly' });
        pc.addTransceiver('video', { direction: 'recvonly' });
        await pc.setLocalDescription(await pc.createOffer());
        await new Promise<void>((res) => {
          if (pc.iceGatheringState === 'complete') return res();
          const check = () => pc.iceGatheringState === 'complete' && res();
          pc.addEventListener('icegatheringstatechange', check);
          window.setTimeout(res, 2000);
        });
        if (stale()) return;

        const r = await fetch(`${BOT_URL}/api/offer`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sdp: pc.localDescription!.sdp, type: pc.localDescription!.type }),
        });
        if (!r.ok) throw new Error(`/api/offer → HTTP ${r.status}`);
        const answer = await r.json();
        if (stale()) return;
        await pc.setRemoteDescription({ sdp: answer.sdp, type: answer.type });
        setInfo((i) => ({ ...i, sessionState: 'PRIVACY_STANDBY' }));
      } catch (e) {
        if (stale()) return;
        const text = e instanceof Error ? e.message : String(e);
        const hint = /HTTP 404/i.test(text)
          ? ' — something on the backend port is not the voice bot; start it with: cd voice_full && python bot.py -t webrtc'
          : /fetch|NetworkError|HTTP 5/i.test(text)
            ? ' — is the backend running? (cd voice_full && python bot.py -t webrtc)'
          : /Permission|NotAllowed/i.test(text)
            ? ' — allow microphone access'
            : '';
        dispatch({ kind: 'sys_log', text: `! connect failed: ${text}` });
        setInfo((i) => ({ ...i, error: text + hint, sessionState: 'DISCONNECTED' }));
        notify(`Could not connect: ${text}${hint}`, 'warn');
        teardown();
        dispatch({ kind: 'connection', value: 'ended' });
      }
    },
    [clientAction, notify, onDataMessage, refreshDevices, resetStem, rtviSend, teardown],
  );

  // Connect on mount. The deferred start lets React StrictMode's mount→unmount→mount
  // cancel the first attempt instead of opening two server sessions.
  const connectRef = useRef(connect);
  connectRef.current = connect;
  useEffect(() => {
    const id = window.setTimeout(() => void connectRef.current(), 0);
    return () => {
      window.clearTimeout(id);
      const token = vlTokenRef.current;
      teardown();
      if (token) void clearVoiceprint(token).catch(() => undefined); // leaving the Studio erases it
    };
  }, [teardown]);

  useEffect(() => {
    let alive = true;
    void voiceprintStatus().then((st) => alive && setVoiceLock((v) => ({ ...v, available: st ? st.available : null })));
    return () => {
      alive = false;
    };
  }, []);

  // ── auto-stop on tab switch ───────────────────────────────────────────────
  // Leaving the tab (browser tab switch / minimise, or another Studio tab) stops the
  // tutor at once: force_sleep cancels the in-flight LLM/TTS and closes the privacy
  // gate, the bot audio is silenced and the mic is switched off. Coming back only
  // re-opens the mic in standby: the tutor waits for "Edi" again.
  const setSuspended = useCallback(
    (reason: string, on: boolean) => {
      const reasons = suspendReasonsRef.current;
      const wasSuspended = reasons.size > 0;
      if (on) reasons.add(reason);
      else reasons.delete(reason);
      const isSuspended = reasons.size > 0;
      if (wasSuspended === isSuspended) return;
      micStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = micAllowed()));
      if (isSuspended) {
        setBotAudioMuted(true);
        clientAction('force_sleep');
        dispatch({ kind: 'sys_log', text: `⏸ tutor auto-stopped (${reason})` });
      } else {
        if (flushedTurnRef.current === null) setBotAudioMuted(false);
        dispatch({ kind: 'sys_log', text: '▶ back on the Studio — say “Edi” to continue' });
        if (pcRef.current) notify('Tutor stopped while you were away — say “Edi” to continue', 'info');
      }
    },
    [clientAction, notify, setBotAudioMuted],
  );

  useEffect(() => {
    const onVisibility = () => setSuspended('hidden', document.visibilityState === 'hidden');
    const onPageHide = () => setSuspended('hidden', true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    if (document.visibilityState === 'hidden') setSuspended('hidden', true);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [setSuspended]);

  // ── public API ────────────────────────────────────────────────────────────
  const ask = useCallback(
    (text: string) => {
      if (!sendFollowUp(text, stem.latestTurnIdRef.current)) {
        notify(`Not connected — say it aloud: “${text}”`, 'warn');
        return;
      }
      notify(`Asked the tutor: “${text}”`, 'ok');
    },
    [notify, sendFollowUp, stem.latestTurnIdRef],
  );

  const controls = useMemo<VoiceSession['controls']>(
    () => ({
      toggleMute: () =>
        setMuted((m) => {
          const next = !m;
          mutedRef.current = next;
          micStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = micAllowed()));
          return next;
        }),
      endCall: () => {
        teardown();
        dispatch({ kind: 'connection', value: 'ended' });
      },
      reconnect: () => void connect(selectedMicId),
      setKeytermsEnabled: (on) => {
        setKeytermsEnabledState(on);
        dispatch({ kind: 'sys_log', text: `⚙ keyterm display ${on ? 'ON' : 'OFF'} (server boosting stays on)` });
      },
      selectMic: (id) => {
        setSelectedMicId(id);
        const label = micDevices.find((d) => d.id === id)?.label ?? id;
        dispatch({ kind: 'sys_log', text: `🎙 input → ${label} (reconnecting)` });
        void connect(id);
      },
      chooseRecoveryOption: (optionId) => ask(optionId),
      runStarter: (id) => ask(LIVE_STARTER_QUESTIONS[id]),
    }),
    [ask, connect, micDevices, selectedMicId, teardown],
  );

  const simulatorOff = useCallback(() => notify('Run in Demo mode (or ask aloud) to trigger simulator scripts', 'info'), [notify]);
  const simulator = useMemo<VoiceSession['simulator']>(
    () => ({
      choreographLesson: () => ask("Explain Newton's Second Law with a solved example"),
      rubRightSteps: simulatorOff,
      solveDoubtInRubbed: () => ask('What if friction is 6 N?'),
      wipeFullBoard: simulatorOff,
      hinglishDsaTurn: () => ask(LIVE_STARTER_QUESTIONS.dsa),
      marathiCircuitsTurn: () => ask(LIVE_STARTER_QUESTIONS.circuits),
      bigOPlotTurn: () => ask(LIVE_STARTER_QUESTIONS.bigO),
      bargeIn: simulatorOff,
      modeUpdate: () => ask('analogy mode'),
      lectureNotes: () => void clientAction('export_notes'),
      staleTurnTest: simulatorOff,
      noisyRecovery: simulatorOff,
      outOfContextQuestion: simulatorOff,
      reset: () => void connect(selectedMicId),
      playDemo: simulatorOff,
    }),
    [ask, clientAction, connect, selectedMicId, simulatorOff],
  );

  const voiceLockApi = useMemo<VoiceLockInfo>(
    () => ({
      ...voiceLock,
      enroll: async (consent, clips) => {
        const res = await enrollVoiceprint(consent, clips);
        const old = vlTokenRef.current;
        vlTokenRef.current = res.token;
        vlAttachedRef.current = false;
        vlWantLockRef.current = true;
        // The server swaps the old voiceprint out on attach; also free it if never attached.
        if (old && old !== res.token) void clearVoiceprint(old).catch(() => undefined);
        if (clientAction('attach_voiceprint', { token: res.token })) vlAttachedRef.current = true;
        setVoiceLock((v) => ({ ...v, enrolled: true, locked: true, selfSimilarity: res.self_similarity, score: null, verified: null }));
        dispatch({ kind: 'sys_log', text: `🔒 voiceprint created in RAM (self-sim ${res.self_similarity.toFixed(2)})` });
        return { selfSimilarity: res.self_similarity, warning: res.warning };
      },
      test: async (clip) => {
        const token = vlTokenRef.current;
        if (!token) throw new Error('No voiceprint yet');
        try {
          return await testVoiceprint(token, clip);
        } catch (e) {
          if (e instanceof Error && /not found/i.test(e.message)) forgetVoiceprint('Voiceprint expired — set up your voice again');
          throw e;
        }
      },
      setLocked: (on) => {
        const next = on && !!vlTokenRef.current;
        vlWantLockRef.current = next;
        if (vlAttachedRef.current) clientAction('set_voice_lock', { enabled: next });
        setVoiceLock((v) => ({ ...v, locked: next }));
        dispatch({ kind: 'sys_log', text: next ? '🔒 My Voice Only' : '🌐 All Voices' });
      },
      remove: async () => {
        const token = vlTokenRef.current;
        if (!token) return;
        clientAction('clear_voiceprint');
        forgetVoiceprint('Voiceprint deleted');
        await clearVoiceprint(token).catch(() => undefined);
      },
      pauseCallMic: (paused) => {
        micPausedRef.current = paused;
        micStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = micAllowed()));
      },
    }),
    [clientAction, forgetVoiceprint, voiceLock],
  );

  // Calm Mode: push every change of the resolved flags to the live session
  // (a no-op while the data channel is closed; dc.onopen sends the latest flags).
  useEffect(() => {
    clientAction(CALM_MODE_CONFIG.rtviAction, { ...calmFlags });
  }, [calmFlags, clientAction]);

  const breakModeApi = useMemo<BreakModeInfo>(
    () => ({
      onBreak,
      resume: () => {
        const sent = clientAction(BREAK_MODE_CONFIG.resumeAction, {});
        if (sent) setOnBreak(false); // optimistic; the server confirms with session_break_state
        return sent;
      },
      trigger: () => clientAction(BREAK_MODE_CONFIG.triggerAction, {}),
    }),
    [clientAction, onBreak],
  );

  const stepCaptionsApi = useMemo<StepCaptionsInfo>(
    () => ({ current: stepCaption, nextStep: () => clientAction(NEXT_STEP_CONFIG.action, {}) }),
    [clientAction, stepCaption],
  );

  const terminatorModeApi = useMemo<TerminatorModeInfo>(
    () => ({
      ...terminatorMode,
      setEnabled: (on) => {
        clientAction('set_terminator_mode', { enabled: on });
        setTerminatorMode((prev) => ({
          ...prev,
          enabled: on,
          ...(on ? {} : { turnOpen: false, draft: '', partial: '', remainingS: null, warning: false }),
        }));
      },
      commit: () => {
        clientAction('terminator_commit', {});
      },
      cancel: () => {
        clientAction('terminator_cancel', {});
        setTerminatorMode((prev) => ({ ...prev, turnOpen: false, draft: '', partial: '', remainingS: null, warning: false }));
      },
    }),
    [clientAction, terminatorMode],
  );

  const live = useMemo<LiveVoiceInfo>(
    () => ({
      ...info,
      voiceLock: voiceLockApi,
      terminatorMode: terminatorModeApi,
      breakMode: breakModeApi,
      stepCaptions: stepCaptionsApi,
      roadmap,
      wake: () => void clientAction('force_wake'),
      sleep: () => void clientAction('force_sleep'),
      exportNotes: () => {
        if (!clientAction('export_notes')) notify('Not connected', 'warn');
      },
      setBackendMode: (mode) => {
        if (clientAction('set_mode', { mode })) setInfo((i) => ({ ...i, backendMode: mode }));
      },
      applyRemediation: (payload, speakFirst) =>
        rtviSend('client-message', { t: 'apply_remediation', d: { payload, speak_first: speakFirst } }),
      clearRemediation: () => void clientAction('clear_remediation'),
      setSuspended,
    }),
    [breakModeApi, clientAction, info, notify, roadmap, rtviSend, setSuspended, stepCaptionsApi, terminatorModeApi, voiceLockApi],
  );

  return {
    state,
    stem,
    levelRef,
    muted,
    keytermsEnabled,
    noiseFloorDb,
    micDevices,
    selectedMicId,
    controls,
    simulator,
    live,
  };
}
