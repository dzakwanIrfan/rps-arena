import { refreshAtMs } from '@rps-arena/shared/token-timing';
import type { ServerConfig } from '../config.js';
import { AgsError, toAgsError } from './agsError.js';

export interface ServerTokenSource {
  getToken(): Promise<string>;
}

interface TokenResponse {
  access_token: string;
  expires_in: number;
}

function isTokenResponse(body: unknown): body is TokenResponse {
  if (!body || typeof body !== 'object') return false;
  const b = body as Record<string, unknown>;
  return typeof b.access_token === 'string' && typeof b.expires_in === 'number';
}

const TOKEN_ENDPOINT = '/iam/v3/oauth/token';

// AGS: client_credentials grant for the confidential client rps-backend; the token acts as the server, not as any player.
export function createServerTokenSource(
  config: Pick<ServerConfig, 'baseUrl' | 'clientId' | 'clientSecret'>,
  { fetchImpl = fetch, now = Date.now }: { fetchImpl?: typeof fetch; now?: () => number } = {},
): ServerTokenSource {
  let cached: { token: string; refreshAt: number } | null = null;
  let inFlight: Promise<string> | null = null;

  async function requestToken(): Promise<string> {
    const res = await fetchImpl(`${config.baseUrl}${TOKEN_ENDPOINT}`, {
      method: 'POST',
      headers: {
        // SECURITY: the client secret exists only inside this Basic auth header and is never logged.
        Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ grant_type: 'client_credentials' }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw await toAgsError(res, TOKEN_ENDPOINT);
    const body: unknown = await res.json();
    if (!isTokenResponse(body)) throw new AgsError(res.status, null, 'Unexpected token response shape', TOKEN_ENDPOINT);
    cached = { token: body.access_token, refreshAt: refreshAtMs(now(), body.expires_in * 1000) };
    return body.access_token;
  }

  return {
    async getToken() {
      if (cached && now() < cached.refreshAt) return cached.token;
      // Single-flight: concurrent callers share one token request instead of each hitting IAM.
      inFlight ??= requestToken().finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
  };
}
