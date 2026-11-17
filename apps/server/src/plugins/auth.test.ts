import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWTPayload } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';

const NAMESPACE = 'test-namespace';
let app: ReturnType<typeof buildApp>;
let trustedKey: CryptoKey;
let foreignKey: CryptoKey;

beforeAll(async () => {
  const trusted = await generateKeyPair('RS256');
  trustedKey = trusted.privateKey;
  foreignKey = (await generateKeyPair('RS256')).privateKey;
  const jwk = { ...(await exportJWK(trusted.publicKey)), kid: 'test-key', use: 'sig' };
  app = buildApp({ logger: false }, { getKey: createLocalJWKSet({ keys: [jwk] }), namespace: NAMESPACE });
});
afterAll(() => app.close());

function sign(claims: JWTPayload, { key = trustedKey, exp = '5m' }: { key?: CryptoKey; exp?: string | number } = {}) {
  return new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'test-key' }).setIssuedAt().setExpirationTime(exp).sign(key);
}

const getMe = (authorization?: string, url = '/me') =>
  app.inject({ method: 'GET', url, headers: authorization ? { authorization } : {} });

describe('auth plugin on GET /me', () => {
  it('accepts a valid player token and takes the userId from `sub` only', async () => {
    const token = await sign({ sub: 'player-1', namespace: NAMESPACE });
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
    const forged = await sign({ sub: 'player-1', namespace: NAMESPACE }, { key: foreignKey });
    expect((await getMe(`Bearer ${forged}`)).statusCode).toBe(401);
  });

  it('rejects an expired token', async () => {
    const expired = await sign({ sub: 'player-1', namespace: NAMESPACE }, { exp: Math.floor(Date.now() / 1000) - 60 });
    expect((await getMe(`Bearer ${expired}`)).statusCode).toBe(401);
  });

  it('rejects a token from another namespace', async () => {
    const other = await sign({ sub: 'player-1', namespace: 'someone-elses-game' });
    expect((await getMe(`Bearer ${other}`)).statusCode).toBe(401);
  });

  it('rejects a client token that has no player `sub`', async () => {
    const clientToken = await sign({ client_id: 'rps-backend', namespace: NAMESPACE });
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
