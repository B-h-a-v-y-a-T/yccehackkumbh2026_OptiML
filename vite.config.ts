import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  // voice_full backend (python bot.py -t webrtc). The UI calls same-origin /api/*,
  // which the dev/preview server forwards here, so no CORS setup is needed.
  const backend = env.BOT_PROXY_TARGET || 'http://localhost:7860';
  const proxy = { '/api': { target: backend, changeOrigin: true } };

  return {
    plugins: [react()],
    server: { port: 5173, proxy },
    preview: { port: 4173, proxy },
    build: {
      chunkSizeWarningLimit: 700,
      rollupOptions: {
        output: {
          manualChunks: {
            motion: ['framer-motion'],
            charts: ['recharts'],
            katex: ['katex'],
            'voice-ring': ['voice-ring'],
            pipecat: ['@pipecat-ai/client-js', '@pipecat-ai/client-react'],
          },
        },
      },
    },
  };
});
