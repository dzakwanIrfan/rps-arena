import { describe, expect, it } from 'vitest';
import { INITIAL_DS_STATE, nextDsState, type DsEvent, type DsState } from './lifecycle.js';

const timings = { resultGraceMs: 60_000, matchTimeoutMs: 180_000 };
const run = (events: DsEvent[], from: DsState = INITIAL_DS_STATE) => events.reduce((s, e) => nextDsState(s, e, timings), from);

describe('dedicated server lifecycle', () => {
  it('goes ready, claimed, resolved, and exits 0 after the result grace period', () => {
    const resolved = run([{ type: 'ready_sent' }, { type: 'claimed', sessionId: 's-1', at: 1_000 }, { type: 'resolved', at: 5_000 }]);
    expect(resolved).toMatchObject({ phase: 'resolved', sessionId: 's-1', exit: null });
    expect(nextDsState(resolved, { type: 'tick', at: 64_999 }, timings).exit).toBeNull();
    expect(nextDsState(resolved, { type: 'tick', at: 65_000 }, timings).exit).toEqual({ code: 0, reason: 'match finished' });
  });

  it('exits at once when drained while idle', () => {
    expect(run([{ type: 'ready_sent' }, { type: 'drain' }]).exit).toEqual({ code: 0, reason: 'drained while idle' });
    expect(run([{ type: 'drain' }]).exit).toEqual({ code: 0, reason: 'drained while idle' });
  });

  it('finishes a match before leaving when drained in session', () => {
    const draining = run([{ type: 'ready_sent' }, { type: 'claimed', sessionId: 's-1', at: 0 }, { type: 'drain' }]);
    expect(draining).toMatchObject({ phase: 'in_session', draining: true, exit: null });
    const done = run([{ type: 'resolved', at: 10_000 }, { type: 'tick', at: 70_000 }], draining);
    expect(done.exit).toEqual({ code: 0, reason: 'match finished while draining' });
  });

  it('abandons a claimed match that never resolves', () => {
    const claimed = run([{ type: 'ready_sent' }, { type: 'claimed', sessionId: 's-1', at: 0 }]);
    expect(nextDsState(claimed, { type: 'tick', at: 179_999 }, timings).exit).toBeNull();
    expect(nextDsState(claimed, { type: 'tick', at: 180_000 }, timings).exit).toMatchObject({ code: 0 });
  });

  it('keeps the first claim and ignores events that do not fit the phase', () => {
    const claimed = run([{ type: 'ready_sent' }, { type: 'claimed', sessionId: 's-1', at: 0 }, { type: 'claimed', sessionId: 's-2', at: 5 }]);
    expect(claimed.sessionId).toBe('s-1');
    expect(run([{ type: 'claimed', sessionId: 's-1', at: 0 }]).phase).toBe('starting');
    expect(run([{ type: 'ready_sent' }, { type: 'resolved', at: 1 }]).phase).toBe('ready');
  });

  it('exits 1 on a fatal error, and nothing changes after an exit is decided', () => {
    const failed = run([{ type: 'ready_sent' }, { type: 'fatal', reason: 'watchdog unreachable' }]);
    expect(failed.exit).toEqual({ code: 1, reason: 'watchdog unreachable' });
    expect(run([{ type: 'drain' }, { type: 'tick', at: 1 }], failed)).toBe(failed);
  });

  // ADR 012: a rematch keeps the same server for the next round of the same session.
  it('plays a rematch round on the same server and exits after the last one', () => {
    const resolved = run([{ type: 'ready_sent' }, { type: 'claimed', sessionId: 's-1', at: 0 }, { type: 'resolved', at: 5_000 }]);
    const round2 = nextDsState(resolved, { type: 'round_started', round: 2, at: 12_000 }, timings);
    expect(round2).toMatchObject({ phase: 'in_session', round: 2, claimedAt: 12_000, resolvedAt: null, exit: null });
    // The match timeout counts from the start of the round, not from the claim.
    expect(nextDsState(round2, { type: 'tick', at: 191_999 }, timings).exit).toBeNull();
    const done = run([{ type: 'resolved', at: 20_000 }, { type: 'tick', at: 80_000 }], round2);
    expect(done.exit).toEqual({ code: 0, reason: 'match finished after 2 rounds' });
  });

  it('keeps the server while a rematch offer is in play', () => {
    const resolved = run([{ type: 'ready_sent' }, { type: 'claimed', sessionId: 's-1', at: 0 }, { type: 'resolved', at: 5_000 }]);
    const offered = nextDsState(resolved, { type: 'rematch_activity', at: 60_000 }, timings);
    expect(nextDsState(offered, { type: 'tick', at: 70_000 }, timings).exit).toBeNull();
    expect(nextDsState(offered, { type: 'tick', at: 120_000 }, timings).exit).toEqual({ code: 0, reason: 'match finished' });
  });

  it('starts no new round while draining, and ignores stale or out-of-phase rematch events', () => {
    const resolved = run([{ type: 'ready_sent' }, { type: 'claimed', sessionId: 's-1', at: 0 }, { type: 'resolved', at: 5_000 }, { type: 'drain' }]);
    expect(nextDsState(resolved, { type: 'round_started', round: 2, at: 6_000 }, timings).phase).toBe('resolved');
    const playing = run([{ type: 'ready_sent' }, { type: 'claimed', sessionId: 's-1', at: 0 }]);
    expect(nextDsState(playing, { type: 'round_started', round: 2, at: 1 }, timings)).toBe(playing);
    expect(nextDsState(playing, { type: 'rematch_activity', at: 1 }, timings)).toBe(playing);
  });
});
