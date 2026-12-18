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
 *       apply_remediation, clear_remediation (Test Mode weak-topic remediation).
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
import type { LiveVoiceInfo, MicDevice, VoiceSession } from './useMockVoiceSession';

/** Backend origin. Empty = same origin (Vite dev server proxies /api → :7860). */
const BOT_URL = ((import.meta.env.VITE_BOT_URL as string | undefined) ?? '').replace(/\/$/, '');
/** Skip the "Edi" wake word on connect (the student already pressed Start). */
const AUTO_WAKE = (import.meta.env.VITE_AUTO_WAKE as string | undefined) !== 'false';

const STEM_TYPES = new Set(['keyterms_update', 'ui_morph', 'mode_update', 'lecture_notes']);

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
  const [info, setInfo] = useState<Omit<LiveVoiceInfo, 'wake' | 'sleep' | 'exportNotes' | 'setBackendMode' | 'applyRemediation' | 'clearRemediation'>>({
    sessionState: 'DISCONNECTED',
    backendMode: 'cloud',
    cloudBytesSent: 0,
    activeKeytermCount: 0,
    error: null,
    botUrl: BOT_URL || window.location.origin,
  });

  const levelRef = useRef(0);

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
        error: ev.error ? `${ev.error}` : i.error,
      }));

      if (ev.wake_event) {
        const w = ev.wake_event;
        dispatch({ kind: 'sys_log', text: `★ ${w}` });
        if (w === 'EDI_DETECTED') notify(ev.wake_keyword === 'FORCE_WAKE' ? 'Tutor is listening — ask your doubt' : 'Heard “Edi” — ask your doubt', 'ok');
        else if (w.startsWith('SLEEP_')) notify('Privacy standby — say “Edi” to wake the tutor', 'info');
        else if (w.startsWith('MODE_PENDING_')) notify(`Mode switches to ${w.slice(13).toLowerCase()} on reconnect`, 'info');
      }
      if (ev.error) {
        dispatch({ kind: 'sys_log', text: `! ${ev.error}` });
        notify(`Backend: ${ev.error}`, 'warn');
      }

      if (!msg) return;
      if (msg.vad === 'BARGE_IN' || msg.vad === 'SPEAKING') onUserStartedSpeaking();
      if (msg.final_transcript !== undefined) markCardPending();
      dispatch({ kind: 'server', msg });
    },
    [clientAction, markCardPending, notify, onUserStartedSpeaking, setBotAudioMuted],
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
  }, []);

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
        mic?.getAudioTracks().forEach((t) => (t.enabled = !mutedRef.current));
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
    [notify, onDataMessage, refreshDevices, resetStem, rtviSend, teardown],
  );

  // Connect on mount. The deferred start lets React StrictMode's mount→unmount→mount
  // cancel the first attempt instead of opening two server sessions.
  const connectRef = useRef(connect);
  connectRef.current = connect;
  useEffect(() => {
    const id = window.setTimeout(() => void connectRef.current(), 0);
    return () => {
      window.clearTimeout(id);
      teardown();
    };
  }, [teardown]);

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
          micStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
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

  const simulatorOff = useCallback(() => notify('The simulator only runs in Demo mode', 'info'), [notify]);
  const simulator = useMemo<VoiceSession['simulator']>(
    () => ({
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

  const live = useMemo<LiveVoiceInfo>(
    () => ({
      ...info,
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
    }),
    [clientAction, info, notify, rtviSend],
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
