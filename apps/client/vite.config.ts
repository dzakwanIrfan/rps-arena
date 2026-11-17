import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // SECURITY: shares the repo-root .env with the server; only VITE_* keys reach the bundle (keep the default envPrefix).
  envDir: '../..',
  server: {
    port: 5173,
    // AGS: the rps-web redirect URI is exactly http://localhost:5173/callback; fail instead of drifting to 5174.
    strictPort: true,
  },
});
