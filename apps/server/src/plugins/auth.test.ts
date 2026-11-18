import { SignJWT } from 'jose';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { createMatchService } from '../services/match.js';
import { createTestSigner, type TestSigner } from '../testing/jwt.js';
import type { RevocationCheck } from './auth.js';

const NAMESPACE = 'test-namespace';
// Mutable per test: what the IAM revocation list currently says.
const revokedState = { ready: true, tokens: new Set<string>(), users: new Set<string>() };
const revocation: RevocationCheck = {
  isReady: () => revokedState.ready,
  revokedReason: (token, { sub }) => (revokedState.users.has(sub) ? 'user' : revokedState.tokens.has(token) ? 'token' : null),
};
let app: ReturnType<typeof buildApp>;
let signer: TestSigner;

beforeAll(async () => {
  signer = await createTestSigner();
  const matches = createMatchService({ ags: { getGameSession: async () => ({ template: 'rps-duel', members: [] }) }, onResolved: () => undefined });
  app = buildApp({ logger: false }, { getKey: signer.getKey, namespace: NAMESPACE, revocation, matches });
});
afterAll(() => app.close());

const getMe = (authorization?: string, url = '/me') =>
  app.inject({ method: 'GET', url, headers: authorization ? { authorization } : {} });

describe('auth plugin on GET /me', () => {
  it('accepts a valid player token and takes the userId from `sub` only', async () => {
    const token = await signer.sign({ sub: 'player-1', namespace: NAMESPACE });
    const res = await getMe(`Bearer ${token}`, '/me?userId=someone-else');
    expect(res.statusCode).toBe(200);
    expect(Object.keys(res.json()).sort()).toEqual(['namespace', 'tokenExpiresAt', 'userId']);
    expect(res.json()).toMatchObject({ userId: 'player-1', namespace: NAMESPACE });
  });

  it.each([
    ['no Authorization header', undefined],
    ['a token that is not a JWT', 'Bearer invalid'],
    ['a non-Bearer scheme', 'Basic dXNlcjpwYXNz'],
  ])('rejects %s with 401', async (_label, header) => {
    expect((await getMe(header)).statusCode).toBe(401);
  });

  it('rejects a token signed by a key outside the JWKS', async () => {
    const forged = await signer.sign({ sub: 'player-1', namespace: NAMESPACE }, { key: signer.foreignKey });
    expect((await getMe(`Bearer ${forged}`)).statusCode).toBe(401);
  });

  it('rejects an expired token', async () => {
    const expired = await signer.sign({ sub: 'player-1', namespace: NAMESPACE }, { exp: Math.floor(Date.now() / 1000) - 60 });
    expect((await getMe(`Bearer ${expired}`)).statusCode).toBe(401);
  });

  it('rejects a token from another namespace', async () => {
    const other = await signer.sign({ sub: 'player-1', namespace: 'someone-elses-game' });
    expect((await getMe(`Bearer ${other}`)).statusCode).toBe(401);
  });

  it('rejects a client token that has no player `sub`', async () => {
    const clientToken = await signer.sign({ client_id: 'rps-backend', namespace: NAMESPACE });
    expect((await getMe(`Bearer ${clientToken}`)).statusCode).toBe(401);
  });

  it('rejects an HS256 token (algorithm confusion attempt)', async () => {
    const hs = await new SignJWT({ sub: 'player-1', namespace: NAMESPACE })
      .setProtectedHeader({ alg: 'HS256', kid: 'test-key' })
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode('guessed-shared-secret-32-bytes-long!'));
    expect((await getMe(`Bearer ${hs}`)).statusCode).toBe(401);
  });

  it('keeps /health public', async () => {
    expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
  });
});

describe('auth plugin and the IAM revocation list', () => {
  afterEach(() => {
    revokedState.ready = true;
    revokedState.tokens.clear();
    revokedState.users.clear();
  });

  it('rejects a revoked token with 401 token_revoked', async () => {
    const token = await signer.sign({ sub: 'player-1', namespace: NAMESPACE });
    revokedState.tokens.add(token);
    const res = await getMe(`Bearer ${token}`);
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'token_revoked' });
  });

  it('rejects every token of a revoked user', async () => {
    revokedState.users.add('player-1');
    const token = await signer.sign({ sub: 'player-1', namespace: NAMESPACE });
    expect((await getMe(`Bearer ${token}`)).json()).toEqual({ error: 'token_revoked' });
  });

  it('fails closed with 503 before the first revocation list has loaded', async () => {
    revokedState.ready = false;
    const token = await signer.sign({ sub: 'player-1', namespace: NAMESPACE });
    const res = await getMe(`Bearer ${token}`);
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'auth_unavailable' });
  });

  it('still answers 401 (not 503) for a forged token while the list is loading', async () => {
    revokedState.ready = false;
    expect((await getMe('Bearer invalid')).statusCode).toBe(401);
  });
});
