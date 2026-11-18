import { MOVES } from '@rps-arena/shared/types';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { createMatchService } from './services/match.js';
import { fakeRevocations } from './testing/revocation.js';

describe('server app', () => {
  const app = buildApp(
    { logger: false },
    {
      getKey: async () => {
        throw new Error('public routes never look up keys');
      },
      namespace: 'test-namespace',
      revocation: fakeRevocations(),
      matches: createMatchService({ ags: { getGameSession: async () => ({ template: 'rps-duel', members: [] }) }, onResolved: () => undefined }),
    },
  );
  afterAll(() => app.close());

  it('GET /health returns 200 with only { status: "ok" }', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
  });

  it('rejects an unknown route with 404', async () => {
    const res = await app.inject({ method: 'GET', url: '/does-not-exist' });
    expect(res.statusCode).toBe(404);
  });
});

describe('workspace link', () => {
  it('resolves @rps-arena/shared from the server', () => {
    expect(MOVES).toEqual(['rock', 'paper', 'scissors']);
  });
});
