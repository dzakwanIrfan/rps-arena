import { randomToken } from './pkce';

// The Discord OAuth step (ADR 008), shared by Sign in with Discord (auth.ts) and Link Discord (account.ts).
// AGS: web login through an identity provider page is not offered on Shared Cloud, so the game runs the Discord OAuth
// step itself and hands AGS the authorization code; AGS exchanges it with the Discord secret it holds (never the
// browser). A popup keeps this page, and the tokens that live only in its memory, alive during the Discord sign-in.
// Discord's authorize page sends `Cross-Origin-Opener-Policy: unsafe-none` (checked 2026-11-20), so the popup keeps
// its opener.

const discordClientId: string = import.meta.env.VITE_DISCORD_CLIENT_ID ?? '';
export const discordAvailable = discordClientId !== '';

// The popup's landing path. Its full URL is registered in the Discord app and in the AGS Discord login method; all
// three must match exactly. AGS: the platform token grant (sign-in) takes no redirect URI and uses the one in the
// login method, so sign-in and linking share this path.
export const DISCORD_REDIRECT_PATH = '/link/discord';
const discordRedirectUri = (): string => new URL(DISCORD_REDIRECT_PATH, import.meta.env.VITE_AB_REDIRECT_URI).toString();
const RELAY_MESSAGE = 'rps:discord-link';

interface RelayMessage {
  type: typeof RELAY_MESSAGE;
  code: string | null;
  state: string | null;
  error: string | null;
}

// Thrown when the player closes the Discord window: a choice, not a failure, so callers can word it gently.
export class DiscordCancelled extends Error {}

export interface DiscordAuthorization {
  code: string;
  redirectUri: string;
}

// Opens the Discord consent popup and resolves with a single-use authorization code. Call it straight from a click:
// the window opens before the first await, so pop-up blockers allow it.
export function authorizeWithDiscord(): Promise<DiscordAuthorization> {
  if (!discordAvailable) return Promise.reject(new Error('Discord is not configured for this build'));
  const state = randomToken(16);
  const redirectUri = discordRedirectUri();
  const url = new URL('https://discord.com/oauth2/authorize');
  url.search = new URLSearchParams({ client_id: discordClientId, response_type: 'code', scope: 'identify', redirect_uri: redirectUri, state }).toString();
  const popup = window.open(url, 'rps-discord', 'popup,width=520,height=760');
  if (!popup) return Promise.reject(new Error('the browser blocked the Discord window. Allow pop-ups for this site and try again'));
  return waitForDiscordCode(popup, state).then((code) => ({ code, redirectUri }));
}

function waitForDiscordCode(popup: Window, expectedState: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const finish = (outcome: () => void) => {
      window.removeEventListener('message', onMessage);
      clearInterval(closedCheck);
      outcome();
    };
    const onMessage = (event: MessageEvent<unknown>) => {
      // SECURITY: accept only our own relay page, in the popup we opened, answering the state we generated (CSRF).
      if (event.origin !== window.location.origin || event.source !== popup) return;
      const data = event.data as Partial<RelayMessage> | null;
      if (!data || data.type !== RELAY_MESSAGE) return;
      if (data.error === 'access_denied') return finish(() => reject(new DiscordCancelled('you declined on Discord')));
      if (data.error) return finish(() => reject(new Error(`Discord returned "${data.error}"`)));
      if (!data.code || data.state !== expectedState) return finish(() => reject(new Error('the Discord answer does not match this request; try again')));
      const { code } = data;
      finish(() => resolve(code));
    };
    window.addEventListener('message', onMessage);
    const closedCheck = setInterval(() => {
      if (popup.closed) finish(() => reject(new DiscordCancelled('the Discord window closed before it finished')));
    }, 500);
  });
}

// Runs inside the popup at DISCORD_REDIRECT_PATH: hand the result to the page that opened it, then close. StrictMode
// runs the effect twice in dev; the second run must not post an empty answer, so it only reports whether an opener
// exists.
let relayed = false;
export function relayDiscordCallback(search: string): boolean {
  if (relayed) return Boolean(window.opener);
  relayed = true;
  const query = new URLSearchParams(search);
  const message: RelayMessage = { type: RELAY_MESSAGE, code: query.get('code'), state: query.get('state'), error: query.get('error') };
  // SECURITY: the single-use code leaves the address bar at once, and the message goes to our own origin only.
  window.history.replaceState(null, '', DISCORD_REDIRECT_PATH);
  if (!window.opener) return false;
  (window.opener as Window).postMessage(message, window.location.origin);
  window.close();
  return true;
}
