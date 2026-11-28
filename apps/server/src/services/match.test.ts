import type { MatchResult } from '@rps-arena/shared/types';
import { describe, expect, it, vi } from 'vitest';
import type { SessionMembers } from '../ags/agsClient.js';
import { HttpError } from '../errors.js';
import { createMatchService, type RematchEffect } from './match.js';

const duel = (members: string[], template = 'rps-duel'): SessionMembers => ({
  template,
  members: members.map((userId) => ({ userId, status: 'JOINED' })),
});

function setup(session: SessionMembers = duel(['alice', 'bob'])) {
  const resolved: Array<{ result: MatchResult; durationMs: number }> = [];
  let clock = 1_000;
  const service = createMatchService({
    ags: { getGameSession: async () => session },
    onResolved: (result, durationMs) => resolved.push({ result, durationMs }),
    now: () => clock,
  });
  return { service, resolved, advance: (ms: number) => (clock += ms) };
}

const codeOf = (promise: Promise<unknown>) => promise.then(() => 'ok', (err: unknown) => (err instanceof HttpError ? `${err.statusCode} ${err.code}` : String(err)));

describe('match service', () => {
  it('refuses a move for another round with 409 stale_round (ADR 012)', async () => {
    const { service } = setup();
    expect(await codeOf(service.submitMove('s-1', 'alice', 'rock', 2))).toBe('409 stale_round');
    expect(await codeOf(service.submitMove('s-1', 'alice', 'rock', 1))).toBe('ok');
    const final = await service.submitMove('s-1', 'bob', 'scissors', 1);
    expect(final).toMatchObject({ round: 1, result: { round: 1, winnerUserId: 'alice' } });
  });

  it('accepts a move from a disconnected player (seat reserved) and refuses one who left', async () => {
    const members = (alice: string): SessionMembers => ({ template: 'rps-duel', members: [{ userId: 'alice', status: alice }, { userId: 'bob', status: 'JOINED' }] });
    expect(await codeOf(setup(members('DISCONNECTED')).service.submitMove('s-1', 'alice', 'rock', 1))).toBe('ok');
    expect(await codeOf(setup(members('LEFT')).service.submitMove('s-1', 'alice', 'rock', 1))).toBe('403 not_a_member');
    expect(await codeOf(setup(members('INVITED')).service.submitMove('s-1', 'alice', 'rock', 1))).toBe('403 not_a_member');
  });

  // ADR 007: an AMS dedicated server referees rps-duel-ams sessions, and only the one that claimed it.
  it('referees the AMS duel template the same way', async () => {
    const { service, resolved } = setup(duel(['alice', 'bob'], 'rps-duel-ams'));
    await service.submitMove('s-1', 'alice', 'paper', 1);
    expect((await service.submitMove('s-1', 'bob', 'rock', 1)).result).toMatchObject({ winnerUserId: 'alice' });
    expect(resolved).toHaveLength(1);
  });

  it('refuses a session other than the one this server accepts, before asking AGS', async () => {
    const getGameSession = vi.fn(async () => duel(['alice', 'bob']));
    const rejected: string[] = [];
    const service = createMatchService({
      ags: { getGameSession },
      onResolved: () => undefined,
      onRejected: (userId, code) => rejected.push(`${userId}:${code}`),
      acceptSession: (sessionId) => sessionId === 'claimed',
    });
    expect(await codeOf(service.submitMove('other', 'alice', 'rock', 1))).toBe('403 wrong_server');
    expect(await codeOf(service.status('other', 'alice'))).toBe('403 wrong_server');
    expect(getGameSession).not.toHaveBeenCalled();
    expect(rejected).toEqual(['alice:wrong_server', 'alice:wrong_server']);
    expect(await codeOf(service.submitMove('claimed', 'alice', 'rock', 1))).toBe('ok');
  });

  it('keeps the first move hidden and waits for the second', async () => {
    const { service } = setup();
    expect(await service.submitMove('s-1', 'alice', 'rock', 1)).toMatchObject({ sessionId: 's-1', round: 1, status: 'waiting', youMoved: true, opponentMoved: false, result: null, rematch: { state: 'none' } });
    const bobView = await service.status('s-1', 'bob');
    expect(bobView).toEqual({ sessionId: 's-1', round: 1, status: 'waiting', youMoved: false, opponentMoved: true, result: null, rematch: { state: 'none', forRound: 2, expiresInMs: null, ended: null } });
    expect(JSON.stringify(bobView)).not.toContain('rock');
  });

  it('resolves exactly once when both moves are in', async () => {
    const { service, resolved, advance } = setup();
    await service.submitMove('s-1', 'alice', 'rock', 1);
    advance(2_500);
    const final = await service.submitMove('s-1', 'bob', 'scissors', 1);
    expect(final.status).toBe('resolved');
    expect(final.result).toMatchObject({ winnerUserId: 'alice', moves: { alice: 'rock', bob: 'scissors' } });
    expect(resolved).toHaveLength(1);
    expect(resolved[0]?.durationMs).toBe(2_500);
    expect(await codeOf(service.submitMove('s-1', 'alice', 'paper', 1))).toBe('409 match_resolved');
    expect(resolved).toHaveLength(1);
  });

  it('records a draw with no winner', async () => {
    const { service } = setup();
    await service.submitMove('s-1', 'alice', 'paper', 1);
    expect((await service.submitMove('s-1', 'bob', 'paper', 1)).result?.winnerUserId).toBeNull();
  });

  it('rejects a second move from the same player (409), even when sent concurrently', async () => {
    const { service } = setup();
    const outcomes = await Promise.all([codeOf(service.submitMove('s-1', 'alice', 'rock', 1)), codeOf(service.submitMove('s-1', 'alice', 'paper', 1))]);
    expect(outcomes.sort()).toEqual(['409 move_already_submitted', 'ok']);
  });

  it('rejects players outside the session and sessions that are not duels (403)', async () => {
    expect(await codeOf(setup().service.submitMove('s-1', 'mallory', 'rock', 1))).toBe('403 not_a_member');
    expect(await codeOf(setup(duel(['alice', 'bob'], 'rps-party')).service.submitMove('s-1', 'alice', 'rock', 1))).toBe('403 not_a_duel');
    const left: SessionMembers = { template: 'rps-duel', members: [{ userId: 'alice', status: 'LEFT' }] };
    expect(await codeOf(setup(left).service.status('s-1', 'alice'))).toBe('403 not_a_member');
  });

  it('asks the skin check before recording a move', async () => {
    const verify = vi.fn(async () => {
      throw new HttpError(403, 'skin_not_owned', 'nope');
    });
    const service = createMatchService({ ags: { getGameSession: async () => duel(['alice', 'bob']) }, onResolved: () => undefined, verifyEquippedSkin: verify });
    expect(await codeOf(service.submitMove('s-1', 'alice', 'rock', 1, 'skin-rock-gold'))).toBe('403 skin_not_owned');
    expect(verify).toHaveBeenCalledWith('alice', 'skin-rock-gold');
    expect((await service.status('s-1', 'alice')).youMoved).toBe(false);
  });

  // Found live in Phase 8: the skin refusal skipped onRejected, so rps-integrity never recorded it.
  it('records a refused skin like any other refusal', async () => {
    const rejected: string[] = [];
    const service = createMatchService({
      ags: { getGameSession: async () => duel(['alice', 'bob']) },
      onResolved: () => undefined,
      verifyEquippedSkin: async () => {
        throw new HttpError(403, 'skin_not_owned', 'nope');
      },
      onRejected: (userId, code) => void rejected.push(`${userId}:${code}`),
    });
    await codeOf(service.submitMove('s-1', 'alice', 'rock', 1, 'skin-rock-gold'));
    expect(rejected).toEqual(['alice:skin_not_owned']);
  });

  it('refuses a skin sent with another move (400), records it, and never asks AGS', async () => {
    const rejected: string[] = [];
    const verify = vi.fn(async () => undefined);
    const service = createMatchService({
      ags: { getGameSession: async () => duel(['alice', 'bob']) },
      onResolved: () => undefined,
      verifyEquippedSkin: verify,
      onRejected: (userId, code) => void rejected.push(`${userId}:${code}`),
    });
    expect(await codeOf(service.submitMove('s-1', 'alice', 'paper', 1, 'skin-rock-gold'))).toBe('400 skin_wrong_move');
    expect(rejected).toEqual(['alice:skin_wrong_move']);
    expect(verify).not.toHaveBeenCalled();
    expect((await service.status('s-1', 'alice')).youMoved).toBe(false);
  });

  it('puts verified skins in the result, and only once the match is resolved', async () => {
    const service = createMatchService({
      ags: { getGameSession: async () => duel(['alice', 'bob']) },
      onResolved: () => undefined,
      verifyEquippedSkin: async () => undefined,
    });
    await service.submitMove('s-1', 'alice', 'scissors', 1, 'skin-scissors-crab');
    const bobBefore = await service.status('s-1', 'bob');
    expect(JSON.stringify(bobBefore)).not.toContain('skin-scissors-crab');
    const final = await service.submitMove('s-1', 'bob', 'paper', 1);
    expect(final.result?.skins).toEqual({ alice: 'skin-scissors-crab' });
    expect((await service.status('s-1', 'bob')).result?.skins).toEqual({ alice: 'skin-scissors-crab' });
  });
});

// ADR 012: the rematch handshake inside the referee (docs/rematch-clash-audio/02 §6).
describe('rematch', () => {
  function rematchSetup(statuses: Record<string, string> = { alice: 'JOINED', bob: 'JOINED' }, allowRematch = true) {
    let clock = 1_000;
    const timers: Array<{ run: () => void; at: number; cancelled: boolean }> = [];
    const effects: RematchEffect[] = [];
    const resolved: MatchResult[] = [];
    const session: SessionMembers = { template: 'rps-duel', members: Object.entries(statuses).map(([userId, status]) => ({ userId, status })) };
    const service = createMatchService({
      ags: { getGameSession: async () => session },
      onResolved: (result) => resolved.push(result),
      onRematchEvent: (effect) => effects.push(effect),
      allowRematch,
      now: () => clock,
      setTimer: (run, ms) => {
        const timer = { run, at: clock + ms, cancelled: false };
        timers.push(timer);
        return () => (timer.cancelled = true);
      },
    });
    const advance = (ms: number) => {
      clock += ms;
      for (const t of timers) if (!t.cancelled && t.at <= clock) {
        t.cancelled = true;
        t.run();
      }
    };
    const playRound = async (round: number, a: 'rock' | 'paper' | 'scissors', b: 'rock' | 'paper' | 'scissors') => {
      await service.submitMove('s-1', 'alice', a, round);
      return service.submitMove('s-1', 'bob', b, round);
    };
    return { service, effects, resolved, session, advance, playRound };
  }

  it('plays a second round in the same session once both players ask', async () => {
    const { service, effects, resolved, playRound } = rematchSetup();
    await playRound(1, 'rock', 'scissors');
    const asked = await service.rematch('s-1', 'alice', { round: 1, intent: 'request' });
    expect(asked.rematch).toMatchObject({ state: 'offered_by_you', forRound: 2, expiresInMs: 15_000 });
    expect((await service.status('s-1', 'bob')).rematch.state).toBe('offered_by_them');
    const accepted = await service.rematch('s-1', 'bob', { round: 1, intent: 'request' });
    expect(accepted).toMatchObject({ round: 2, status: 'waiting', youMoved: false, result: null, rematch: { state: 'none', forRound: 3 } });
    expect(effects.map((e) => [e.notify, e.outcome, e.round])).toEqual([
      [['bob'], null, 1],
      [['alice', 'bob'], 'started', 2],
    ]);
    const final = await playRound(2, 'paper', 'scissors');
    expect(final.result).toMatchObject({ round: 2, winnerUserId: 'bob' });
    expect(resolved.map((r) => [r.round, r.winnerUserId])).toEqual([
      [1, 'alice'],
      [2, 'bob'],
    ]);
  });

  it('lets the offer expire through its timer and tells both players', async () => {
    const { service, effects, advance, playRound } = rematchSetup();
    await playRound(1, 'rock', 'scissors');
    await service.rematch('s-1', 'alice', { round: 1, intent: 'request' });
    advance(15_000);
    expect(effects.at(-1)).toMatchObject({ notify: ['alice', 'bob'], outcome: 'expired', waitedMs: 15_000 });
    expect((await service.status('s-1', 'alice')).rematch).toMatchObject({ state: 'none', ended: { reason: 'expired', by: null } });
  });

  it('cancels the expiry timer when the offer ends another way', async () => {
    const { service, effects, advance, playRound } = rematchSetup();
    await playRound(1, 'rock', 'scissors');
    await service.rematch('s-1', 'alice', { round: 1, intent: 'request' });
    await service.rematch('s-1', 'bob', { round: 1, intent: 'withdraw' });
    advance(20_000);
    expect(effects.map((e) => e.outcome)).toEqual([null, 'declined']);
    expect((await service.status('s-1', 'alice')).rematch).toMatchObject({ state: 'closed', ended: { reason: 'declined', by: 'them' } });
  });

  it('reads the opponent from AGS: disconnected holds a request back, gone closes the rematch', async () => {
    const { service, session, playRound } = rematchSetup();
    await playRound(1, 'rock', 'scissors');
    session.members[1] = { userId: 'bob', status: 'DISCONNECTED' };
    expect(await codeOf(service.rematch('s-1', 'alice', { round: 1, intent: 'request' }))).toBe('409 opponent_disconnected');
    session.members[1] = { userId: 'bob', status: 'DROPPED' };
    expect(await codeOf(service.rematch('s-1', 'alice', { round: 1, intent: 'request' }))).toBe('409 opponent_left');
    expect((await service.status('s-1', 'alice')).rematch).toMatchObject({ state: 'closed', ended: { reason: 'opponent_left' } });
  });

  it('refuses a rematch before the round ends, for another round, and from an outsider', async () => {
    const { service, playRound } = rematchSetup();
    expect(await codeOf(service.rematch('s-1', 'alice', { round: 1, intent: 'request' }))).toBe('409 round_not_finished');
    await playRound(1, 'rock', 'scissors');
    expect(await codeOf(service.rematch('s-1', 'alice', { round: 5, intent: 'request' }))).toBe('409 stale_round');
    expect(await codeOf(service.rematch('s-1', 'mallory', { round: 1, intent: 'request' }))).toBe('403 not_a_member');
  });

  it('cannot be started by one player alone', async () => {
    const { service, playRound } = rematchSetup();
    await playRound(1, 'rock', 'scissors');
    await service.rematch('s-1', 'alice', { round: 1, intent: 'request' });
    expect((await service.rematch('s-1', 'alice', { round: 1, intent: 'request' })).round).toBe(1);
    expect(await codeOf(service.submitMove('s-1', 'alice', 'rock', 2))).toBe('409 stale_round');
  });

  it('refuses new offers where rematch is switched off (the AMS server before phase 4)', async () => {
    const { service, playRound } = rematchSetup(undefined, false);
    await playRound(1, 'rock', 'scissors');
    expect(await codeOf(service.rematch('s-1', 'alice', { round: 1, intent: 'request' }))).toBe('409 rematch_closed');
    expect(await codeOf(service.rematch('s-1', 'alice', { round: 1, intent: 'withdraw' }))).toBe('ok');
  });

  it('forgets idle sessions in the sweep', async () => {
    const { service, advance, playRound } = rematchSetup();
    await playRound(1, 'rock', 'scissors');
    advance(16 * 60_000);
    service.sweep(15 * 60_000);
    expect((await service.status('s-1', 'alice')).status).toBe('waiting');
  });
});
