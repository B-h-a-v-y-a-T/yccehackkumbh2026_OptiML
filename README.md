# Voice Agent Animations (`ListeningRing` + `SpeakingSphere`)

Interactive voice-agent visualizers built with React, TypeScript, Vite, [`voice-ring`](https://libraries.dev/voice-ring), and Canvas 2D.

## Components

- **`src/components/ListeningRing.tsx`** — Wraps the official `VoiceRing` component from [`voice-ring`](https://libraries.dev/voice-ring) (`ring` prismatic spectrum ribbon & `mono` dual-loop globe) for **`listening`**, **`idle`**, and **`processing`** states.
- **`src/components/SpeakingSphere.tsx`** — WebGL Polar-SDF recreation of the Dribbble AI Sphere speaking animation: dark obsidian glass orb with rotating curved specular bands and thin-film rainbow edge refraction, eccentric electric-blue/violet/magenta neon rims, 72-spoke radial LED dot matrix with outward blurred cobalt echo dots, and vertical screen-space crimson-orange rays.
- **`src/components/VoiceAgentOrb.tsx`** — Drop-in unified component that smoothly transitions between `ListeningRing` and `SpeakingSphere` based on `mode`.

## Quick Start

```bash
npm install
npm run dev
```

## Integrating with Your Voice Agent

```tsx
import { useMicrophone } from 'voice-ring';
import { VoiceAgentOrb } from './components/VoiceAgentOrb';

function AssistantScreen({ agentMode, ttsAnalyser }: { agentMode: 'idle' | 'listening' | 'processing' | 'speaking'; ttsAnalyser?: AnalyserNode | null }) {
  const mic = useMicrophone();

  return (
    <VoiceAgentOrb
      mode={agentMode}
      listeningStream={mic.stream}
      speakingAnalyser={ttsAnalyser}
      ringType="ring"
      sphereStyle={{ palette: 'aurora' }}
    />
  );
}
```
