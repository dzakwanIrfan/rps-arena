import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { createMatchService } from '../services/match.js';
import { fakeRevocations } from '../testing/revocation.js';

const deps = {
  getKey: async () => {
    throw new Error('no key lookups in this test');
  },
  namespace: 'test-namespace',
  revocation: fakeRevocations(),
  matches: createMatchService({ ags: { getGameSession: async () => ({ template: 'rps-duel-ams', members: [] }) }, onResolved: () => undefined }),
};

describe('CORS on the dedicated server', () => {
  const app = buildApp({ logger: false }, { ...deps, allowedOrigins: ['http://localhost:5173'] });
  afterAll(() => app.close());

  it('answers the preflight from the game page without a token', async () => {
    const res = await app.inject({ method: 'OPTIONS', url: '/matches/s-1/moves', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST' } });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-headers']).toBe('Authorization, Content-Type');
  });

  it('allows the game page to read responses, and still requires a token', async () => {
    const res = await app.inject({ method: 'GET', url: '/matches/s-1', headers: { origin: 'http://localhost:5173' } });
    expect(res.statusCode).toBe(401);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('gives other origins nothing', async () => {
    const res = await app.inject({ method: 'OPTIONS', url: '/matches/s-1/moves', headers: { origin: 'https://evil.example' } });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.statusCode).not.toBe(204);
  });

  it('is off on the local backend', async () => {
    const local = buildApp({ logger: false }, deps);
    const res = await local.inject({ method: 'GET', url: '/health', headers: { origin: 'http://localhost:5173' } });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    await local.close();
  });
});
