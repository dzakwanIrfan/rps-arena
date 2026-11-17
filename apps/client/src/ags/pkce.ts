// SECURITY: the SDK's createLoginURL keeps the PKCE verifier in localStorage. We keep it in sessionStorage instead:
// scoped to this tab, and deleted the moment the callback reads it.
const STORAGE_KEY = 'rps:pkce';

export interface PkceRecord {
  verifier: string;
  state: string;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// 32 random bytes encode to 43 characters, the minimum verifier length in RFC 7636.
export function randomToken(byteLength = 32): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(byteLength)));
}

export async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64UrlEncode(new Uint8Array(digest));
}

// AGS: the same parameters the SDK's createLoginURL sends to IAM, verified in @accelbyte/sdk-iam.
export function buildAuthorizeUrl(params: {
  baseURL: string;
  clientId: string;
  redirectURI: string;
  state: string;
  challenge: string;
}): string {
  const url = new URL('/iam/v3/oauth/authorize', params.baseURL);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: params.clientId,
    redirect_uri: params.redirectURI,
    state: params.state,
    code_challenge: params.challenge,
    code_challenge_method: 'S256',
  }).toString();
  return url.toString();
}

export function parseCallback(search: string): { code: string | null; state: string | null; error: string | null } {
  const query = new URLSearchParams(search);
  return { code: query.get('code'), state: query.get('state'), error: query.get('error') };
}

export function savePkce(storage: Storage, record: PkceRecord): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(record));
}

// One-time read: the record is removed even when it turns out to be missing or malformed.
export function takePkce(storage: Storage): PkceRecord | null {
  const raw = storage.getItem(STORAGE_KEY);
  storage.removeItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === 'object') {
      const { verifier, state } = value as Record<string, unknown>;
      if (typeof verifier === 'string' && typeof state === 'string') return { verifier, state };
    }
  } catch {
    // malformed JSON is treated like a missing record
  }
  return null;
}
