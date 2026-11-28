import type { MatchResult } from '@rps-arena/shared/types';
import { describe, expect, it } from 'vitest';
import type { JsonRecord, StatIncrement } from '../ags/agsClient.js';
import { createProgression, historyEntryFor, statUpdatesFor, type ProgressionAgs } from './progression.js';

const win: MatchResult = { sessionId: 's-1', round: 1, moves: { alice: 'rock', bob: 'scissors' }, winnerUserId: 'alice', resolvedAt: '2026-11-18T09:00:00Z' };
const draw: MatchResult = { ...win, sessionId: 's-2', moves: { alice: 'paper', bob: 'paper' }, winnerUserId: null };

function fakeAgs() {
  const increments: StatIncrement[][] = [];
  const records = new Map<string, JsonRecord>();
  const admin = new Map<string, JsonRecord>();
  const ags: ProgressionAgs = {
    incrementStats: async (updates) => void increments.push(updates),
    getPlayerRecord: async (userId, key) => records.get(`${userId}/${key}`) ?? null,
    putServerPlayerRecord: async (userId, key, value) => void records.set(`${userId}/${key}`, value),
    getAdminRecord: async (userId, key) => admin.get(`${userId}/${key}`) ?? null,
    putAdminRecord: async (userId, key, value) => void admin.set(`${userId}/${key}`, value),
  };
  return { ags, increments, records, admin };
}

describe('statUpdatesFor', () => {
  it('gives both players a match and the winner a win', () => {
    expect(statUpdatesFor(win)).toEqual([
      { userId: 'alice', statCode: 'rps-matches', inc: 1 },
      { userId: 'bob', statCode: 'rps-matches', inc: 1 },
      { userId: 'alice', statCode: 'rps-wins', inc: 1 },
    ]);
  });

  it('gives no win for a draw', () => {
    expect(statUpdatesFor(draw).map((u) => u.statCode)).toEqual(['rps-matches', 'rps-matches']);
  });
});

describe('progression', () => {
  it('writes each player a history entry from their own point of view', () => {
    expect(historyEntryFor(win, 'bob')).toEqual({ sessionId: 's-1', round: 1, outcome: 'loss', move: 'scissors', opponentId: 'alice', resolvedAt: win.resolvedAt });
  });

  it('counts a match once, even when apply runs again or in a new process', async () => {
    const { ags, increments, records } = fakeAgs();
    expect(await createProgression(ags).apply(win)).toEqual(['alice', 'bob']);
    expect(await createProgression(ags).apply(win)).toEqual([]);
    expect(increments).toHaveLength(1);
    expect(records.get('alice/rps-history')).toMatchObject({ matches: [{ sessionId: 's-1', outcome: 'win' }] });
  });

  it('counts round 2 of the same session once, next to round 1 (ADR 012)', async () => {
    const { ags, increments, records } = fakeAgs();
    await createProgression(ags).apply(win);
    expect(await createProgression(ags).apply({ ...win, round: 2 })).toEqual(['alice', 'bob']);
    expect(await createProgression(ags).apply({ ...win, round: 2 })).toEqual([]);
    expect(increments).toHaveLength(2);
    expect(records.get('alice/rps-history')).toMatchObject({ matches: [{ sessionId: 's-1', round: 2 }, { sessionId: 's-1', round: 1 }] });
  });

  it('reads a history entry without a round as round 1 of its session', async () => {
    const { ags, increments, records } = fakeAgs();
    for (const id of ['alice', 'bob']) records.set(`${id}/rps-history`, { matches: [{ sessionId: 's-1', outcome: 'win' }] });
    expect(await createProgression(ags).apply(win)).toEqual([]);
    expect(await createProgression(ags).apply({ ...win, round: 2 })).toEqual(['alice', 'bob']);
    expect(increments).toHaveLength(1);
  });

  it('keeps the newest entries first, up to 20', async () => {
    const { ags, records } = fakeAgs();
    records.set('alice/rps-history', { matches: Array.from({ length: 20 }, (_, i) => ({ sessionId: `old-${i}` })) });
    await createProgression(ags).apply(draw);
    const matches = records.get('alice/rps-history')?.matches as Array<{ sessionId: string }>;
    expect(matches).toHaveLength(20);
    expect(matches[0]?.sessionId).toBe('s-2');
  });

  it('counts refused moves per code in the admin record', async () => {
    const { ags, admin } = fakeAgs();
    const progression = createProgression(ags);
    await progression.recordRejection('mallory', 'not_a_member');
    await progression.recordRejection('mallory', 'not_a_member');
    expect(admin.get('mallory/rps-integrity')).toMatchObject({ rejected: { not_a_member: 2 } });
  });
});
