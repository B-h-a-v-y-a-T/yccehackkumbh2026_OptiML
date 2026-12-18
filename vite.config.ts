import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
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
});
