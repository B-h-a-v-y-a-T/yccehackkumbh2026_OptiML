import { useCallback, useEffect, useRef, useState } from 'react';

export type LiveMicStatus =
  | 'idle'
  | 'requesting'
  | 'live'
  | 'denied'
  | 'unsupported'
  | 'error';

export interface AudioInputDevice {
  deviceId: string;
  label: string;
}

export interface UseLiveMicrophoneResult {
  stream: MediaStream | null;
  analyser: AnalyserNode | null;
  status: LiveMicStatus;
  error: string | null;
  audioState: AudioContextState | 'none';
  devices: AudioInputDevice[];
  selectedDeviceId: string;
  setSelectedDeviceId: (deviceId: string) => void;
  /** Raw time-domain mic RMS 0..1 updated at ~30fps for diagnostics */
  rawRms: number;
  /** True if browser supports getUserMedia + Web Audio */
  supported: boolean;
  start: (deviceIdOverride?: string) => Promise<boolean>;
  stop: () => void;
  refreshDevices: () => Promise<void>;
}

function isMicSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices !== 'undefined' &&
    typeof navigator.mediaDevices.getUserMedia === 'function' &&
    typeof window !== 'undefined' &&
    ('AudioContext' in window || 'webkitAudioContext' in window)
  );
}

/**
 * Reliable browser microphone hook with Web Audio AnalyserNode, explicit
 * AudioContext.resume() inside user gestures, browser AGC/noise-suppression
 * enabled (with fallback), and input device selection.
 */
export function useLiveMicrophone(): UseLiveMicrophoneResult {
  const [status, setStatus] = useState<LiveMicStatus>(() =>
    isMicSupported() ? 'idle' : 'unsupported'
  );
  const [error, setError] = useState<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [audioState, setAudioState] = useState<AudioContextState | 'none'>('none');
  const [devices, setDevices] = useState<AudioInputDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [rawRms, setRawRms] = useState<number>(0);

  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const inputs = list
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Microphone ${idx + 1}`,
        }));
      setDevices(inputs);
    } catch {
      // Ignore enumerate failure before permission
    }
  }, []);

  const cleanupGraph = useCallback(() => {
    try {
      sourceRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      analyserRef.current?.disconnect();
    } catch {
      // ignore
    }
    sourceRef.current = null;
    analyserRef.current = null;
    setAnalyser(null);

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setStream(null);
    setRawRms(0);
  }, []);

  const stop = useCallback(() => {
    cleanupGraph();
    setError(null);
    setStatus(isMicSupported() ? 'idle' : 'unsupported');
  }, [cleanupGraph]);

  const start = useCallback(
    async (deviceIdOverride?: string): Promise<boolean> => {
      if (!isMicSupported()) {
        setStatus('unsupported');
        setError('This browser or context does not support microphone capture (check HTTPS or localhost).');
        return false;
      }

      setStatus('requesting');
      setError(null);

      // Create & resume AudioContext immediately inside the user click gesture
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!ctxRef.current || ctxRef.current.state === 'closed') {
          ctxRef.current = new AudioCtx();
        }
        if (ctxRef.current.state === 'suspended') {
          await ctxRef.current.resume();
        }
        setAudioState(ctxRef.current.state);
      } catch (e) {
        setStatus('error');
        setError(e instanceof Error ? e.message : 'Could not start Web Audio context.');
        return false;
      }

      cleanupGraph();

      const targetDevice = deviceIdOverride ?? selectedDeviceId;
      const baseAudio: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(targetDevice ? { deviceId: { exact: targetDevice } } : {}),
      };

      let nextStream: MediaStream;
      try {
        nextStream = await navigator.mediaDevices.getUserMedia({ audio: baseAudio });
      } catch (firstErr) {
        // Fallback if specific constraints or deviceId are rejected by driver
        try {
          nextStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (err) {
          const e = err instanceof Error ? err : firstErr instanceof Error ? firstErr : new Error(String(err));
          const denied = e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError' || e.name === 'SecurityError';
          setStatus(denied ? 'denied' : 'error');
          setError(
            denied
              ? 'Microphone permission denied. Allow microphone access in browser site settings and retry.'
              : e.message || 'Could not open microphone.'
          );
          return false;
        }
      }

      const ctx = ctxRef.current!;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      setAudioState(ctx.state);

      const source = ctx.createMediaStreamSource(nextStream);
      const node = ctx.createAnalyser();
      node.fftSize = 1024;
      node.smoothingTimeConstant = 0.45;
      source.connect(node);

      streamRef.current = nextStream;
      sourceRef.current = source;
      analyserRef.current = node;

      setStream(nextStream);
      setAnalyser(node);
      setStatus('live');

      const activeTrack = nextStream.getAudioTracks()[0];
      const trackDeviceId = activeTrack?.getSettings?.().deviceId;
      if (trackDeviceId) setSelectedDeviceId(trackDeviceId);

      nextStream.getAudioTracks().forEach((track) => {
        track.addEventListener('ended', () => {
          if (streamRef.current !== nextStream) return;
          cleanupGraph();
          setStatus('idle');
          setError('Microphone disconnected.');
        });
      });

      await refreshDevices();
      return true;
    },
    [cleanupGraph, refreshDevices, selectedDeviceId]
  );

  // Sample raw RMS at ~20Hz while live so user sees live mic diagnostic level
  useEffect(() => {
    if (status !== 'live' || !analyserRef.current) {
      setRawRms(0);
      return;
    }
    const node = analyserRef.current;
    const buf = new Float32Array(node.fftSize);
    const id = window.setInterval(() => {
      if (ctxRef.current?.state === 'suspended') {
        void ctxRef.current.resume();
      }
      if (ctxRef.current) setAudioState(ctxRef.current.state);
      node.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      setRawRms(Math.min(1, rms * 6));
    }, 50);
    return () => window.clearInterval(id);
  }, [status, analyser]);

  useEffect(() => {
    void refreshDevices();
    const onChange = () => void refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', onChange);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', onChange);
      cleanupGraph();
      if (ctxRef.current && ctxRef.current.state !== 'closed') {
        void ctxRef.current.close();
      }
    };
  }, [cleanupGraph, refreshDevices]);

  return {
    stream,
    analyser,
    status,
    error,
    audioState,
    devices,
    selectedDeviceId,
    setSelectedDeviceId,
    rawRms,
    supported: isMicSupported(),
    start,
    stop,
    refreshDevices,
  };
}
