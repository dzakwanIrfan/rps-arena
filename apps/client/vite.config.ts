/// <reference types="vitest/config" />
import { Agent } from 'node:https';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { AGS_CONFIG } from '@rps-arena/shared/ags-config';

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
  // ADR 009: Liar's Table is an Extend Service Extension served at {AGS}/ext-{namespace}-{app}. Dev calls /table on
  // this origin, so the deployed app needs no CORS rule for localhost. VITE_LIARS_TABLE_DEV_TARGET=http://localhost:8000
  // points it at the app running in docker compose instead (its BASE_PATH must be the same /ext-... path).
  const liarsTableBasePath = `/ext-${env.VITE_AB_NAMESPACE ?? ''}-${AGS_CONFIG.extend.liarsTable}`;
  const liarsTableTarget = env.VITE_LIARS_TABLE_DEV_TARGET || agsTarget;

  return {
    plugins: [react()],
    // ADR 015: three.js is only reached through a dynamic import (the stage runtime), so Vite would discover it on the
    // first 3D page, re-bundle, and reload that page mid-run (a reload is a sign-out). Bundle it when the server starts.
    optimizeDeps: { include: ['three', 'three/addons/utils/BufferGeometryUtils.js'] },
    // SECURITY: shares the repo-root .env with the server; only VITE_* keys reach the bundle (keep the default envPrefix).
    envDir: '../..',
    server: {
      port: 5173,
      // AGS: the rps-web redirect URI is exactly http://localhost:5173/callback; fail instead of drifting to 5174.
      strictPort: true,
      proxy: {
        // Our backend: the browser calls /api on its own origin, so dev needs no CORS rules.
        '/api': { target: 'http://localhost:3001', rewrite: (path) => path.replace(/^\/api/, '') },
        '/table': {
          target: liarsTableTarget,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/table/, liarsTableBasePath),
          ...(liarsTableTarget.startsWith('https:') ? { agent: agsAgent } : {}),
        },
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
