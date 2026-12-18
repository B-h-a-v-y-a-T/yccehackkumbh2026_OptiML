import { useCallback, useEffect, useRef, useState } from 'react';
import { type VoiceOrbEmotion, type VoiceRingType } from 'voice-ring';
import { ListeningRing } from './components/ListeningRing';
import { SpeakingSphere } from './components/SpeakingSphere';
import { VoiceAgentOrb } from './components/VoiceAgentOrb';
import { useLiveMicrophone } from './hooks/useLiveMicrophone';
import type { SpeakingPaletteId, SpeakingSphereStyle, VoiceAgentMode } from './types/voice';
import { demoSpeechMetrics } from './utils/audio';

type ViewMode = 'unified' | 'split';

const MODE_LABELS: Record<VoiceAgentMode, string> = {
  idle: 'Standby · Ready for wake word',
  listening: 'Listening · User speaking (voice-ring)',
  processing: 'Thinking · Generating response',
  speaking: 'Speaking · Assistant reply (Neon Equalizer Sphere)',
};

const SAMPLE_ASSISTANT_LINES = [
  'I have scheduled your meeting for tomorrow at 10 AM and sent calendar invites to the team.',
  'Sure thing — your voice agent transitions smoothly from the prismatic listening ring into the speaking sphere.',
  'You can drive both animations directly from your microphone stream, Web Audio analyser, or live TTS playback.',
];

const PALETTE_LABELS: Array<{ id: SpeakingPaletteId; label: string }> = [
  { id: 'aurora', label: 'Aurora' },
  { id: 'cobalt', label: 'Cobalt' },
  { id: 'coral', label: 'Coral' },
  { id: 'emerald', label: 'Emerald' },
];

const EMOTION_LABELS: Array<{ id: VoiceOrbEmotion | null; label: string }> = [
  { id: null, label: 'Neutral' },
  { id: 'positive', label: 'Positive' },
  { id: 'calm', label: 'Calm' },
  { id: 'negative', label: 'Alert' },
];

export function App() {
  const [view, setView] = useState<ViewMode>('unified');
  const [mode, setMode] = useState<VoiceAgentMode>('listening');
  const [paused, setPaused] = useState(false);

  // Listening ring controls
  const [ringType, setRingType] = useState<VoiceRingType>('ring');
  const [emotion, setEmotion] = useState<VoiceOrbEmotion | null>(null);
  const [sensitivity, setSensitivity] = useState(1.45);
  const [hoverBend, setHoverBend] = useState(true);

  // Speaking sphere shader controls
  const [sphereStyle, setSphereStyle] = useState<SpeakingSphereStyle>({
    palette: 'aurora',
    turbulence: 1.05,
    glassRim: 1.15,
    coreGlow: 1.15,
    particles: 1.0,
    speed: 1.0,
  });

  // Reliable live microphone hook (resumes AudioContext on click, enables AGC, supports device selection)
  const mic = useLiveMicrophone();
  const [micDrivesSpeaking, setMicDrivesSpeaking] = useState(true);
  const [simulateVoice, setSimulateVoice] = useState(true);
  const [autoConversation, setAutoConversation] = useState(false);
  const [spokenLine, setSpokenLine] = useState<string>(
    'Switch between Listening (voice-ring) and Speaking (3D Sphere), or toggle your live mic.'
  );

  // Live level meter ref (updated directly without React re-renders)
  const meterFillRef = useRef<HTMLDivElement | null>(null);
  const handleLevel = useCallback((lvl: number) => {
    if (meterFillRef.current) {
      meterFillRef.current.style.width = `${Math.round(Math.min(1, Math.max(0, lvl)) * 100)}%`;
    }
  }, []);

  // Listening level getter when mic is off
  const demoListeningLevel = useCallback(() => {
    if (!simulateVoice || mode !== 'listening') return 0;
    return demoSpeechMetrics(performance.now() / 1000, true).level;
  }, [simulateVoice, mode]);

  // Speaking level getter (tracks TTS speech synthesis bursts or simulated cadence)
  const ttsBurstRef = useRef<{ active: boolean; until: number; strength: number }>({
    active: false,
    until: 0,
    strength: 0,
  });

  const demoSpeakingLevel = useCallback(() => {
    const now = performance.now();
    if (ttsBurstRef.current.active) {
      const t = now / 1000;
      const syllable = 0.45 + 0.55 * Math.abs(Math.sin(t * 11.5));
      const sustain =
        now < ttsBurstRef.current.until
          ? ttsBurstRef.current.strength
          : 0.65 + 0.25 * Math.sin(t * 3.1);
      return Math.min(1, syllable * sustain);
    }
    if (!simulateVoice || mode !== 'speaking') return 0;
    return demoSpeechMetrics(now / 1000, true).level;
  }, [simulateVoice, mode]);

  const splitDemoLevel = useCallback(() => {
    return demoSpeechMetrics(performance.now() / 1000, simulateVoice).level;
  }, [simulateVoice]);

  // Stop SpeechSynthesis on unmount
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Trigger browser TTS speech demo for Speaking Sphere
  const lineIdxRef = useRef(0);
  const triggerTestSpeech = useCallback(() => {
    setAutoConversation(false);
    setMode('speaking');
    const text = SAMPLE_ASSISTANT_LINES[lineIdxRef.current % SAMPLE_ASSISTANT_LINES.length];
    lineIdxRef.current += 1;
    setSpokenLine(text);

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.02;
      utter.pitch = 1.0;
      utter.onstart = () => {
        ttsBurstRef.current = { active: true, until: performance.now() + 300, strength: 0.85 };
      };
      utter.onboundary = () => {
        ttsBurstRef.current = { active: true, until: performance.now() + 260, strength: 0.92 };
      };
      utter.onend = () => {
        ttsBurstRef.current.active = false;
      };
      utter.onerror = () => {
        ttsBurstRef.current.active = false;
      };
      window.speechSynthesis.speak(utter);
    }
  }, []);

  // Hands-free Auto Conversation Cycle: Listening -> Processing -> Speaking -> Listening
  useEffect(() => {
    if (!autoConversation) return;
    setMode('listening');
    setSpokenLine('User speaking: "Hey agent, summarize today’s top priorities..."');

    let step = 0;
    const sequence: Array<{ mode: VoiceAgentMode; ms: number; line: string }> = [
      { mode: 'listening', ms: 4200, line: 'User speaking: "Hey agent, summarize today’s top priorities..."' },
      { mode: 'processing', ms: 1600, line: 'Thinking: Checking calendar and unread threads...' },
      { mode: 'speaking', ms: 5000, line: SAMPLE_ASSISTANT_LINES[0] },
    ];

    let timeoutId = 0;
    const advance = () => {
      step = (step + 1) % sequence.length;
      const item = sequence[step];
      setMode(item.mode);
      setSpokenLine(item.line);
      timeoutId = window.setTimeout(advance, item.ms);
    };

    timeoutId = window.setTimeout(advance, sequence[0].ms);
    return () => window.clearTimeout(timeoutId);
  }, [autoConversation]);

  const toggleMic = () => {
    if (mic.status === 'live') {
      mic.stop();
    } else {
      setAutoConversation(false);
      if (mode === 'idle' || mode === 'processing') {
        setMode('listening');
      }
      void mic.start();
    }
  };

  const handleSelectMicDevice = (deviceId: string) => {
    mic.setSelectedDeviceId(deviceId);
    if (mic.status === 'live') {
      void mic.start(deviceId);
    }
  };

  const selectMode = (next: VoiceAgentMode) => {
    setAutoConversation(false);
    if (next !== 'speaking' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      ttsBurstRef.current.active = false;
    }
    setMode(next);
    if (next === 'idle') setSpokenLine('Standing by. Click Listening, Speaking, or Enable Mic.');
    if (next === 'listening') setSpokenLine(mic.status === 'live' ? 'Microphone live — speak to bend the ring.' : 'Simulated voice driving the Listening Ring.');
    if (next === 'processing') setSpokenLine('Processing user query...');
    if (next === 'speaking') setSpokenLine('Assistant speaking — Neon glass ring & dotted equalizer sphere reacting to voice.');
  };

  const ambientGradient =
    mode === 'speaking'
      ? 'radial-gradient(circle at 50% 45%, rgba(0, 0, 0, 1) 42%, rgba(28, 18, 56, 0.22) 72%, transparent 90%)'
      : mode === 'listening'
        ? 'radial-gradient(circle at 50% 45%, rgba(255, 110, 140, 0.12), rgba(167, 139, 250, 0.08) 42%, transparent 70%)'
        : 'radial-gradient(circle at 50% 45%, rgba(148, 163, 184, 0.08), transparent 65%)';

  const integrationSnippet = `<VoiceAgentOrb
  mode={agentState} // 'listening' | 'speaking' | 'processing' | 'idle'
  listeningAnalyser={mic.analyser}
  speakingAnalyser={ttsAnalyser}
  ringType="${ringType}"
  emotion={${emotion ? `'${emotion}'` : 'null'}}
  sphereStyle={{ palette: '${sphereStyle.palette}' }}
/>`;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <h1>Voice Agent Animations</h1>
          <p>Listening Ring (`voice-ring`) &amp; Speaking Neon Equalizer Sphere</p>
        </div>
        <div className="segmented" role="tablist" aria-label="View mode">
          <button type="button" data-active={view === 'unified'} onClick={() => setView('unified')}>
            Unified Agent
          </button>
          <button type="button" data-active={view === 'split'} onClick={() => setView('split')}>
            Side-by-Side
          </button>
        </div>
      </header>

      <div className="workspace-grid">
        <section className="stage-card">
          <div className="stage-ambient" style={{ background: ambientGradient }} />

          <div className="stage-header-row">
            <span className="mode-badge">
              <span className="mode-dot" data-mode={mode} />
              {view === 'unified' ? MODE_LABELS[mode] : 'Dual Animation Preview'}
            </span>
            <button type="button" className="pill-btn" onClick={() => setPaused((p) => !p)}>
              {paused ? 'Resume' : 'Pause'}
            </button>
          </div>

          {view === 'unified' ? (
            <>
              <div className="orb-stage-center">
                <VoiceAgentOrb
                  mode={mode}
                  size={320}
                  listeningAnalyser={mic.analyser}
                  listeningLevel={mic.analyser ? undefined : demoListeningLevel}
                  speakingAnalyser={micDrivesSpeaking ? mic.analyser : null}
                  speakingLevel={micDrivesSpeaking && mic.analyser ? undefined : demoSpeakingLevel}
                  ringType={ringType}
                  emotion={emotion}
                  sensitivity={sensitivity}
                  threshold={0.012}
                  hoverBend={hoverBend}
                  sphereStyle={sphereStyle}
                  paused={paused}
                  onLevel={handleLevel}
                />
              </div>

              <div className="level-meter-wrap" aria-label="Voice signal level">
                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>Signal</span>
                <div className="level-meter-track">
                  <div className="level-meter-fill" ref={meterFillRef} />
                </div>
              </div>

              <div className="transcript-box">{spokenLine}</div>

              <div className="action-bar">
                {(['idle', 'listening', 'processing', 'speaking'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="btn"
                    data-active={mode === m}
                    onClick={() => selectMode(m)}
                  >
                    {m === 'processing' ? 'Thinking' : m.charAt(0).toUpperCase() + m.slice(1)}
                  </button>
                ))}
              </div>

              <div className="action-bar">
                <button
                  type="button"
                  className="btn"
                  data-active={mic.status === 'live'}
                  onClick={toggleMic}
                >
                  {mic.status === 'live'
                    ? 'Stop Live Mic'
                    : mic.status === 'requesting'
                      ? 'Allow Mic in Browser...'
                      : 'Enable Live Mic'}
                </button>
                <button
                  type="button"
                  className="btn"
                  data-active={micDrivesSpeaking}
                  onClick={() => setMicDrivesSpeaking((v) => !v)}
                  title="Route your live microphone into the Speaking Sphere so you can test both animations with your voice"
                >
                  Mic → Speaking: {micDrivesSpeaking ? 'On' : 'Off'}
                </button>
                <button type="button" className="btn btn-primary" onClick={triggerTestSpeech}>
                  Test TTS Voice (Speaking)
                </button>
                <button
                  type="button"
                  className="btn"
                  data-active={autoConversation}
                  onClick={() => setAutoConversation((v) => !v)}
                >
                  {autoConversation ? 'Stop Auto Loop' : 'Auto Conversation Loop'}
                </button>
              </div>

              {mic.status === 'live' && (
                <div className="mic-diag">
                  <span>
                    Mic Live ({mic.audioState}) · Input level {Math.round(mic.rawRms * 100)}%
                  </span>
                  <div className="mic-diag-bar">
                    <div
                      className="mic-diag-fill"
                      style={{ width: `${Math.round(mic.rawRms * 100)}%` }}
                    />
                  </div>
                </div>
              )}

              {(mic.error || mic.status === 'denied' || mic.status === 'unsupported') && (
                <div style={{ fontSize: 12, color: '#fda4af', zIndex: 1, textAlign: 'center' }}>
                  {mic.error ?? `Microphone ${mic.status}. Check browser site permissions or use Demo Voice.`}
                </div>
              )}
            </>
          ) : (
            <div className="split-grid">
              <div className="split-card">
                <span className="split-title">1. Listening State</span>
                <span className="split-sub">`voice-ring` · libraries.dev/voice-ring</span>
                <ListeningRing
                  size={240}
                  state="listening"
                  type={ringType}
                  analyser={mic.analyser}
                  level={mic.analyser ? undefined : splitDemoLevel}
                  emotion={emotion}
                  sensitivity={sensitivity}
                  threshold={0.012}
                  hoverBend={hoverBend}
                  paused={paused}
                />
                <button
                  type="button"
                  className="pill-btn"
                  data-active={mic.status === 'live'}
                  onClick={toggleMic}
                >
                  {mic.status === 'live' ? 'Live Mic Active' : 'Enable Mic'}
                </button>
              </div>

              <div className="split-card">
                <span className="split-title">2. Speaking State</span>
                <span className="split-sub">Neon Glass Ring &amp; Radial LED Sphere</span>
                <SpeakingSphere
                  size={240}
                  active
                  analyser={micDrivesSpeaking ? mic.analyser : null}
                  level={micDrivesSpeaking && mic.analyser ? undefined : splitDemoLevel}
                  sensitivity={sensitivity}
                  emotion={emotion}
                  sphereStyle={sphereStyle}
                  paused={paused}
                />
                <div className="pill-group">
                  <button
                    type="button"
                    className="pill-btn"
                    data-active={mic.status === 'live' && micDrivesSpeaking}
                    onClick={() => {
                      setMicDrivesSpeaking(true);
                      if (mic.status !== 'live') void mic.start();
                    }}
                  >
                    {mic.status === 'live' && micDrivesSpeaking ? 'Mic Live on Sphere' : 'Test Sphere with Mic'}
                  </button>
                  <button type="button" className="pill-btn" onClick={triggerTestSpeech}>
                    Play Sample Reply
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>

        <aside className="panel-card">
          <div className="panel-section">
            <div className="section-title">
              <span>Voice Source &amp; Emotion</span>
            </div>
            <div className="pill-group">
              <button
                type="button"
                className="pill-btn"
                data-active={simulateVoice}
                onClick={() => setSimulateVoice((s) => !s)}
              >
                Demo Voice: {simulateVoice ? 'On' : 'Off'}
              </button>
              <button
                type="button"
                className="pill-btn"
                data-active={hoverBend}
                onClick={() => setHoverBend((h) => !h)}
              >
                Hover Bend: {hoverBend ? 'On' : 'Off'}
              </button>
            </div>
            <div className="pill-group">
              {EMOTION_LABELS.map((item) => (
                <button
                  key={String(item.id)}
                  type="button"
                  className="pill-btn"
                  data-active={emotion === item.id}
                  onClick={() => setEmotion(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <label className="slider-row">
              <span>Sensitivity</span>
              <input
                type="range"
                min={0.3}
                max={3.0}
                step={0.05}
                value={sensitivity}
                onChange={(e) => setSensitivity(Number(e.target.value))}
              />
              <span className="slider-val">{sensitivity.toFixed(2)}</span>
            </label>
            {mic.devices.length > 0 && (
              <label className="mic-select-wrap">
                <span>Microphone Device</span>
                <select
                  className="mic-select"
                  value={mic.selectedDeviceId}
                  onChange={(e) => handleSelectMicDevice(e.target.value)}
                >
                  <option value="">System Default Microphone</option>
                  {mic.devices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="panel-section">
            <div className="section-title">
              <span>Listening Ring (`voice-ring`)</span>
            </div>
            <div className="pill-group">
              {(['ring', 'mono'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  className="pill-btn"
                  data-active={ringType === t}
                  onClick={() => setRingType(t)}
                >
                  {t === 'ring' ? 'Spectrum Ring' : 'Mono Globe'}
                </button>
              ))}
            </div>
          </div>

          <div className="panel-section">
            <div className="section-title">
              <span>Speaking Sphere</span>
            </div>
            <div className="pill-group">
              {PALETTE_LABELS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="pill-btn"
                  data-active={sphereStyle.palette === p.id}
                  onClick={() => setSphereStyle((prev) => ({ ...prev, palette: p.id }))}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <label className="slider-row">
              <span>EQ Intensity</span>
              <input
                type="range"
                min={0.2}
                max={2.0}
                step={0.05}
                value={sphereStyle.turbulence}
                onChange={(e) => setSphereStyle((p) => ({ ...p, turbulence: Number(e.target.value) }))}
              />
              <span className="slider-val">{sphereStyle.turbulence.toFixed(2)}</span>
            </label>
            <label className="slider-row">
              <span>Glass Rim</span>
              <input
                type="range"
                min={0.2}
                max={2.0}
                step={0.05}
                value={sphereStyle.glassRim}
                onChange={(e) => setSphereStyle((p) => ({ ...p, glassRim: Number(e.target.value) }))}
              />
              <span className="slider-val">{sphereStyle.glassRim.toFixed(2)}</span>
            </label>
            <label className="slider-row">
              <span>Aura Halo</span>
              <input
                type="range"
                min={0.2}
                max={2.0}
                step={0.05}
                value={sphereStyle.coreGlow}
                onChange={(e) => setSphereStyle((p) => ({ ...p, coreGlow: Number(e.target.value) }))}
              />
              <span className="slider-val">{sphereStyle.coreGlow.toFixed(2)}</span>
            </label>
            <label className="slider-row">
              <span>Dot Scale</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={sphereStyle.particles}
                onChange={(e) => setSphereStyle((p) => ({ ...p, particles: Number(e.target.value) }))}
              />
              <span className="slider-val">{Math.round(sphereStyle.particles * 100)}%</span>
            </label>
          </div>

          <div className="panel-section">
            <div className="section-title">
              <span>Drop-in Voice Agent Usage</span>
            </div>
            <pre className="code-card">{integrationSnippet}</pre>
          </div>

          <div className="note-banner">
            <strong>Matched references:</strong> Listening uses the official <code>voice-ring</code> package (<code>libraries.dev/voice-ring</code>). Speaking recreates the Dribbble dark-glass neon ring &amp; radial dotted LED equalizer sphere from your recording and reacts live to your mic or TTS audio.
          </div>
        </aside>
      </div>
    </div>
  );
}
