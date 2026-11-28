import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AgsError } from '../ags/agsError.js';
import type { SessionMembers } from '../ags/agsClient.js';
import { buildApp } from '../app.js';
import { createMatchService } from '../services/match.js';
import { createTestSigner, type TestSigner } from '../testing/jwt.js';
import { fakeRevocations } from '../testing/revocation.js';

const NAMESPACE = 'test-namespace';
const revocation = fakeRevocations();
let signer: TestSigner;
let session: SessionMembers | AgsError;
let app: ReturnType<typeof buildApp>;

beforeAll(async () => {
  signer = await createTestSigner();
  const matches = createMatchService({
    ags: {
      getGameSession: async () => {
        if (session instanceof AgsError) throw session;
        return session;
      },
    },
    onResolved: () => undefined,
  });
  app = buildApp({ logger: false }, { getKey: signer.getKey, namespace: NAMESPACE, revocation, matches });
});
afterAll(() => app.close());

const duel = (...ids: string[]): SessionMembers => ({ template: 'rps-duel', members: ids.map((userId) => ({ userId, status: 'JOINED' })) });
const auth = async (sub: string) => ({ authorization: `Bearer ${await signer.sign({ sub, namespace: NAMESPACE })}` });
// Every move names its round (ADR 012); round 1 unless the test says otherwise. `round: undefined` drops the field.
const move = async (sub: string, sessionId: string, payload: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: `/matches/${sessionId}/moves`, headers: await auth(sub), payload: { round: 1, ...payload } });
const rematch = async (sub: string, sessionId: string, payload: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: `/matches/${sessionId}/rematch`, headers: await auth(sub), payload });
const status = async (sub: string, sessionId: string) => app.inject({ method: 'GET', url: `/matches/${sessionId}`, headers: await auth(sub) });

describe('match routes', () => {
  it('requires a player token (401)', async () => {
    session = duel('alice', 'bob');
    expect((await app.inject({ method: 'POST', url: '/matches/s-0/moves', payload: { move: 'rock' } })).statusCode).toBe(401);
  });

  it('validates the move with the JSON schema (400)', async () => {
    session = duel('alice', 'bob');
    expect((await move('alice', 's-1', { move: 'lizard' })).statusCode).toBe(400);
    expect((await move('alice', 's-1', {})).statusCode).toBe(400);
  });

  it('requires the round in the body and refuses a move for another round (ADR 012)', async () => {
    session = duel('alice', 'bob');
    expect((await move('alice', 's-r', { move: 'rock', round: undefined })).statusCode).toBe(400);
    expect((await move('alice', 's-r', { move: 'rock', round: 0 })).statusCode).toBe(400);
    const ahead = await move('alice', 's-r', { move: 'rock', round: 2 });
    expect(ahead.statusCode).toBe(409);
    expect(ahead.json()).toMatchObject({ error: 'stale_round' });
    const ok = await move('alice', 's-r', { move: 'rock' });
    expect(ok.json()).toMatchObject({ round: 1, youMoved: true });
  });

  it('ignores a smuggled userId: the move belongs to the token owner', async () => {
    session = duel('alice', 'bob');
    const res = await move('alice', 's-2', { move: 'rock', userId: 'bob' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ youMoved: true, opponentMoved: false });
    expect((await status('bob', 's-2')).json()).toMatchObject({ youMoved: false, opponentMoved: true, result: null });
  });

  it('validates the rematch body (400) and runs a rematch through HTTP (ADR 012)', async () => {
    session = duel('alice', 'bob');
    expect((await rematch('alice', 's-m', { round: 1, intent: 'maybe' })).statusCode).toBe(400);
    expect((await rematch('alice', 's-m', { round: 0, intent: 'request' })).statusCode).toBe(400);
    expect((await rematch('alice', 's-m', { round: 1, intent: 'request', userId: 'bob' })).statusCode).toBe(409);
    await move('alice', 's-m', { move: 'rock' });
    await move('bob', 's-m', { move: 'scissors' });
    const offered = await rematch('alice', 's-m', { round: 1, intent: 'request' });
    expect(offered.json()).toMatchObject({ round: 1, rematch: { state: 'offered_by_you', forRound: 2, ended: null } });
    const started = await rematch('bob', 's-m', { round: 1, intent: 'request' });
    expect(started.json()).toMatchObject({ round: 2, status: 'waiting', result: null, rematch: { state: 'none' } });
    await move('alice', 's-m', { move: 'paper', round: 2 });
    const early = await status('bob', 's-m');
    expect(early.json()).toMatchObject({ round: 2, opponentMoved: true, result: null });
    expect(early.body).not.toContain('paper');
  });

  it('plays a full match without revealing the first move early', async () => {
    session = duel('alice', 'bob');
    await move('alice', 's-3', { move: 'paper' });
    const early = await status('bob', 's-3');
    expect(early.body).not.toContain('paper');
    const final = await move('bob', 's-3', { move: 'rock' });
    expect(final.json()).toMatchObject({ status: 'resolved', result: { winnerUserId: 'alice', moves: { alice: 'paper', bob: 'rock' } } });
    expect((await status('alice', 's-3')).json()).toMatchObject({ status: 'resolved' });
  });

  it('answers 409 for a second move and 403 for an outsider', async () => {
    session = duel('alice', 'bob');
    await move('alice', 's-4', { move: 'rock' });
    expect((await move('alice', 's-4', { move: 'paper' })).json()).toMatchObject({ error: 'move_already_submitted' });
    expect((await move('mallory', 's-4', { move: 'rock' })).statusCode).toBe(403);
  });

  it('refuses an unknown skin SKU in the schema (400) and a skin for another move (400)', async () => {
    session = duel('alice', 'bob');
    expect((await move('alice', 's-6', { move: 'rock', equippedSkin: 'skin-lizard' })).statusCode).toBe(400);
    const wrong = await move('alice', 's-6', { move: 'paper', equippedSkin: 'skin-rock-gold' });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json()).toMatchObject({ error: 'skin_wrong_move' });
  });

  it('serializes the result skins through the response allowlist', async () => {
    session = duel('alice', 'bob');
    await move('alice', 's-7', { move: 'scissors', equippedSkin: 'skin-scissors-garden' });
    expect((await status('bob', 's-7')).body).not.toContain('skin-scissors-garden');
    const final = await move('bob', 's-7', { move: 'rock' });
    expect(final.json()).toMatchObject({ status: 'resolved', result: { skins: { alice: 'skin-scissors-garden' } } });
  });

  it('turns an AGS 403 into a 502 that points at the missing permission', async () => {
    session = new AgsError(403, 20013, 'insufficient permissions', 'GET /session/...');
    const res = await move('alice', 's-5', { move: 'rock' });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ error: 'ags_forbidden' });
  });

  it('answers 502 ags_unavailable, not 500, when AGS does not answer in time', async () => {
    session = new AgsError(0, 'timeout', 'no response within 10 s', 'GET /session/...');
    const res = await status('alice', 's-8');
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ error: 'ags_unavailable' });
  });
});
