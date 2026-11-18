import { AccelByte } from '@accelbyte/sdk';

// The real AGS environment: the browser navigates here for the IAM login page.
export const agsBaseURL = import.meta.env.VITE_AB_BASE_URL;

// In dev, REST and WebSocket traffic goes through the Vite proxy on the page's own origin (see vite.config.ts).
const apiBaseURL = import.meta.env.DEV && typeof window !== 'undefined' ? window.location.origin : agsBaseURL;

// AGS: one SDK instance for the whole client; modules in src/ags share it, UI components never touch it.
export const sdk = AccelByte.SDK({
  coreConfig: {
    baseURL: apiBaseURL,
    clientId: import.meta.env.VITE_AB_CLIENT_ID,
    redirectURI: import.meta.env.VITE_AB_REDIRECT_URI,
    namespace: import.meta.env.VITE_AB_NAMESPACE,
  },
  // AGS: the SDK's Lobby reconnect keeps a handle to the closed socket and never retries after a network drop
  // (sdk-lobby 5.2.9); lobby.ts owns reconnects instead, with backoff and jitter.
  webSocketConfig: { allowReconnect: false },
});
