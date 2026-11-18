/// <reference types="vitest/config" />
import { Agent } from 'node:https';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

// AGS service base paths the client calls over REST (or WebSocket for Lobby and Chat). The Lobby SDK also uses
// /friends and /notification, so each path list comes from the installed SDK, not from service names.
const AGS_PATHS = [
  '/iam',
  '/basic',
  '/lobby',
  '/friends',
  '/notification',
  '/chat',
  '/session',
  '/match2',
  '/social',
  '/leaderboard',
  '/achievement',
  '/cloudsave',
  '/platform',
  '/game-telemetry',
];

export default defineConfig(({ mode }) => {
  // SECURITY: load only VITE_* keys here; an empty prefix would pull server secrets into the config process.
  const env = loadEnv(mode, '../..', 'VITE_');
  const agsTarget = env.VITE_AB_BASE_URL ?? '';
  // Dev proxy only. Node tries each of AGS's addresses for just 250 ms ("happy eyeballs"); from this network a TCP
  // handshake to AGS sometimes takes longer, every attempt times out (AggregateError ETIMEDOUT) and Vite answers 502.
  // Reproduced 2026-11-18 (2 in 120 proxied requests). Reusing connections and allowing 2 s per attempt removes it.
  const agsAgent = new Agent({ keepAlive: true, autoSelectFamilyAttemptTimeout: 2_000 });

  return {
    plugins: [react()],
    // SECURITY: shares the repo-root .env with the server; only VITE_* keys reach the bundle (keep the default envPrefix).
    envDir: '../..',
    server: {
      port: 5173,
      // AGS: the rps-web redirect URI is exactly http://localhost:5173/callback; fail instead of drifting to 5174.
      strictPort: true,
      proxy: {
        // Our backend: the browser calls /api on its own origin, so dev needs no CORS rules.
        '/api': { target: 'http://localhost:3001', rewrite: (path) => path.replace(/^\/api/, '') },
        // AGS: some services (Basic) refuse CORS preflights from localhost, so dev REST calls go same-origin through here.
        ...Object.fromEntries(AGS_PATHS.map((path) => [path, { target: agsTarget, changeOrigin: true, ws: true, agent: agsAgent }])),
      },
    },
    test: {
      // Tests never read the developer's .env; these placeholders let the SDK instance build offline.
      env: {
        VITE_AB_BASE_URL: 'https://ags.invalid',
        VITE_AB_CLIENT_ID: 'test-client',
        VITE_AB_NAMESPACE: 'test-namespace',
        VITE_AB_REDIRECT_URI: 'http://localhost:5173/callback',
      },
    },
  };
});
