import { describe, expect, it } from 'vitest';
import { buildAuthorizeUrl, challengeFor, parseCallback, randomToken, savePkce, takePkce } from './pkce';

class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  clear() {
    this.items.clear();
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
}

describe('PKCE helpers', () => {
  it('derives the S256 challenge from RFC 7636 Appendix B', async () => {
    expect(await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('creates 43-character URL-safe verifiers that differ every time', () => {
    const a = randomToken(32);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken(32)).not.toBe(a);
  });

  it('builds the IAM authorize URL with every PKCE parameter', () => {
    const url = new URL(
      buildAuthorizeUrl({
        baseURL: 'https://ags.example',
        clientId: 'rps-web-id',
        redirectURI: 'http://localhost:5173/callback',
        state: 'state-123',
        challenge: 'challenge-456',
      }),
    );
    expect(url.origin + url.pathname).toBe('https://ags.example/iam/v3/oauth/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'rps-web-id',
      redirect_uri: 'http://localhost:5173/callback',
      state: 'state-123',
      code_challenge: 'challenge-456',
      code_challenge_method: 'S256',
    });
  });

  it('hands the stored verifier out exactly once', () => {
    const storage = new MemoryStorage();
    savePkce(storage, { verifier: 'v', state: 's' });
    expect(takePkce(storage)).toEqual({ verifier: 'v', state: 's' });
    expect(takePkce(storage)).toBeNull();
  });

  it('treats a tampered storage record as missing and still removes it', () => {
    const storage = new MemoryStorage();
    storage.setItem('rps:pkce', '{"verifier":42}');
    expect(takePkce(storage)).toBeNull();
    expect(storage.length).toBe(0);
  });

  it('parses the callback query', () => {
    expect(parseCallback('?code=abc&state=xyz')).toEqual({ code: 'abc', state: 'xyz', error: null });
    expect(parseCallback('?error=access_denied')).toEqual({ code: null, state: null, error: 'access_denied' });
  });
});
