import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * In production, /config.json is written to S3 by the deploy pipeline. In development this
 * plugin serves it instead, pointing at the local dev server (apps/backend/src/local) or at
 * any API given in the environment, e.g. to run the UI against staging:
 *   XMAS_HTTP_API_URL=https://… XMAS_WS_URL=wss://… npm run dev:frontend
 */
function devConfigJson(): Plugin {
  return {
    name: 'xmas-quiz-dev-config',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/config.json', (_req, res) => {
        res.setHeader('content-type', 'application/json');
        res.end(
          JSON.stringify({
            httpApiUrl: process.env['XMAS_HTTP_API_URL'] ?? 'http://localhost:3001',
            wsUrl: process.env['XMAS_WS_URL'] ?? 'ws://localhost:3001/ws',
          }),
        );
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), devConfigJson()],
  // Uploaded media is same-origin in production (CloudFront serves /media/*); locally the
  // backend dev server stores it, so forward those requests there.
  server: {
    proxy: { '/media': process.env['XMAS_MEDIA_ORIGIN'] ?? 'http://localhost:3001' },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2022', // top-level await in main.tsx
  },
});
