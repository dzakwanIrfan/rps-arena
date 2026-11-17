import { createAuthInterceptor } from '@accelbyte/sdk';
import { IamOAuthClient, IamUserAuthorizationClient, IamUserClient } from '@accelbyte/sdk-iam';
import { refreshAtMs } from '@rps-arena/shared/token-timing';
import { describeError } from './errors';
import { readClaims } from './jwt';
import { buildAuthorizeUrl, challengeFor, parseCallback, randomToken, savePkce, takePkce } from './pkce';
import { agsBaseURL, sdk } from './sdk';

export interface Session {
  userId: string;
  displayName: string | null;
  // SECURITY: tokens live only in memory (this module and the SDK instance), never in Web Storage.
  accessToken: string;
  refreshToken: string | null;
  receivedAtMs: number;
  expiresAtMs: number;
  refreshCount: number;
}

export type AuthState =
  | { kind: 'signed-out' }
  | { kind: 'signing-in' }
  | { kind: 'signed-in'; session: Session }
  | { kind: 'error'; message: string };

let state: AuthState = { kind: 'signed-out' };
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let callbackExchange: Promise<void> | null = null;
const listeners = new Set<() => void>();
const tokenListeners = new Set<(accessToken: string | null) => void>();

export const getAuthState = (): AuthState => state;

export function subscribeAuth(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// AGS: Lobby (Phase 2) listens here and sends every new access token over its open socket.
export function onAccessTokenChange(listener: (accessToken: string | null) => void): () => void {
  tokenListeners.add(listener);
  return () => tokenListeners.delete(listener);
}

export function currentAccessToken(): string | null {
  return state.kind === 'signed-in' ? state.session.accessToken : null;
}

function setState(next: AuthState): void {
  state = next;
  for (const listener of listeners) listener();
}

function applyTokens(accessToken: string, refreshToken: string | null): void {
  const { sub, lifetimeMs } = readClaims(accessToken);
  const previous = state.kind === 'signed-in' ? state.session : null;
  // Anchor on local receipt time and the token's own lifetime (exp - iat), so a skewed browser clock cannot shift refresh.
  const receivedAtMs = Date.now();
  sdk.setToken({ accessToken, refreshToken });
  setState({
    kind: 'signed-in',
    session: {
      userId: sub ?? previous?.userId ?? '',
      displayName: previous?.displayName ?? null,
      accessToken,
      refreshToken,
      receivedAtMs,
      expiresAtMs: receivedAtMs + lifetimeMs,
      refreshCount: previous ? previous.refreshCount + 1 : 0,
    },
  });
  scheduleRefresh();
  for (const listener of tokenListeners) listener(accessToken);
}

function endSession(next: AuthState): void {
  clearTimeout(refreshTimer);
  sdk.removeToken();
  setState(next);
  for (const listener of tokenListeners) listener(null);
}

function scheduleRefresh(): void {
  clearTimeout(refreshTimer);
  if (state.kind !== 'signed-in') return;
  const { receivedAtMs, expiresAtMs } = state.session;
  const delay = Math.max(1_000, refreshAtMs(receivedAtMs, expiresAtMs - receivedAtMs) - Date.now());
  refreshTimer = setTimeout(() => void refreshNow(), delay);
}

// Proactive refresh. AGS: shares the SDK's refresh lock with the 401 interceptor below, so only one refresh runs at a time.
export async function refreshNow(): Promise<boolean> {
  if (state.kind !== 'signed-in') return false;
  try {
    const result = await new IamUserAuthorizationClient(sdk).refreshToken();
    if (result && typeof result.access_token === 'string') {
      applyTokens(result.access_token, result.refresh_token ?? null);
      return true;
    }
    if (result === false) {
      endSession({ kind: 'error', message: 'Your session expired. Sign in again.' });
      return false;
    }
  } catch {
    // network hiccup: fall through to the retry below
  }
  // An empty result means another tab held the refresh lock, or the request failed; try again shortly.
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => void refreshNow(), 5_000);
  return false;
}

// Reactive refresh: on a 401 the SDK refreshes once with our refresh token and retries the failed request.
sdk.addInterceptors([
  createAuthInterceptor({
    clientId: sdk.assembly().coreConfig.clientId,
    getRefreshToken: () => (state.kind === 'signed-in' ? (state.session.refreshToken ?? undefined) : undefined),
    onGetUserSession: (accessToken, refreshToken) => applyTokens(accessToken, refreshToken),
    onSessionExpired: () => endSession({ kind: 'error', message: 'Your session expired. Sign in again.' }),
  }),
]);

// AGS: Authorization Code + PKCE for the public client rps-web; no secret exists in the browser.
export async function startLogin(): Promise<void> {
  const { clientId, redirectURI } = sdk.assembly().coreConfig;
  const verifier = randomToken(32);
  const loginState = randomToken(16);
  savePkce(sessionStorage, { verifier, state: loginState });
  setState({ kind: 'signing-in' });
  window.location.assign(
    buildAuthorizeUrl({ baseURL: agsBaseURL, clientId, redirectURI, state: loginState, challenge: await challengeFor(verifier) }),
  );
}

// Cut-line (Phase 1): password login for test accounts, compiled into dev builds only. OAuth 2.1 drops this grant,
// so production keeps Authorization Code + PKCE as the one sign-in path.
export async function devPasswordLogin(username: string, password: string): Promise<void> {
  if (!import.meta.env.DEV) throw new Error('Password sign-in exists only in dev builds');
  setState({ kind: 'signing-in' });
  try {
    const result = await new IamUserAuthorizationClient(sdk).loginWithPasswordAuthorization({ username, password });
    if (!result.response) throw new Error('IAM rejected the credentials');
    applyTokens(result.response.data.access_token, result.response.data.refresh_token ?? null);
    await loadAccount();
  } catch (err) {
    endSession({ kind: 'error', message: describeError(err, 'Dev sign-in') });
  }
}

// StrictMode runs effects twice in dev; both runs share one exchange because the code and the verifier are single-use.
export function completeLogin(search: string): Promise<void> {
  callbackExchange ??= exchangeCode(search);
  return callbackExchange;
}

async function exchangeCode(search: string): Promise<void> {
  setState({ kind: 'signing-in' });
  const { code, state: returnedState, error } = parseCallback(search);
  const stored = takePkce(sessionStorage);
  try {
    if (error) throw new Error(`IAM returned "${error}"`);
    // SECURITY: the state must equal the value stored before the redirect, otherwise this callback is not ours (CSRF).
    if (!code || !stored || returnedState !== stored.state) {
      throw new Error('the login state does not match; start the sign-in again');
    }
    const result = await new IamUserAuthorizationClient(sdk).loginWithAuthorizationCode({ code, codeVerifier: stored.verifier });
    if (!result.response) throw new Error('IAM rejected the authorization code');
    applyTokens(result.response.data.access_token, result.response.data.refresh_token ?? null);
    await loadAccount();
  } catch (err) {
    endSession({ kind: 'error', message: describeError(err, 'Sign-in') });
  }
}

async function loadAccount(): Promise<void> {
  const { response } = await new IamUserClient(sdk).getCurrentUser();
  if (response && state.kind === 'signed-in') {
    setState({ kind: 'signed-in', session: { ...state.session, userId: response.data.userId, displayName: response.data.displayName } });
  }
}

export async function logout(): Promise<void> {
  if (state.kind === 'signed-in') {
    const { accessToken, refreshToken } = state.session;
    const oauth = new IamOAuthClient(sdk);
    // AGS: revoke the refresh token first so no new access token can be minted, then the access token itself.
    if (refreshToken) await oauth.revoke({ token: refreshToken }).catch(() => undefined);
    await oauth.revoke({ token: accessToken }).catch(() => undefined);
  }
  endSession({ kind: 'signed-out' });
}
