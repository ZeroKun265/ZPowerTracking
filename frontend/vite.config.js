import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The production build is served by the Express backend (same origin), so the
// SPA uses relative API paths. During `vite dev` we proxy /api and /ws to the
// backend's httpPort (default 3000) so `npm run dev` works end-to-end.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
});
