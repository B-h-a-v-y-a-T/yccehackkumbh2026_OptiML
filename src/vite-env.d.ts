/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "live" (default) = real voice_full backend, "demo" = scripted mock session. */
  readonly VITE_VOICE_MODE?: 'live' | 'demo';
  /** voice_full origin, e.g. http://localhost:7860. Empty = same origin via the Vite proxy. */
  readonly VITE_BOT_URL?: string;
  /** "false" keeps the privacy gate closed until the student says "Edi". */
  readonly VITE_AUTO_WAKE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
