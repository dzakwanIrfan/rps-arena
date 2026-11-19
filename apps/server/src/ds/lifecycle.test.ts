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
});
