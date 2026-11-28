import type { MatchResult } from '@rps-arena/shared/types';
import { describe, expect, it } from 'vitest';
import { IDLE, nextMatchState, type MatchEvent, type MatchState } from './matchMachine';

const result: MatchResult = { sessionId: 's-1', round: 1, moves: { a: 'rock', b: 'scissors' }, winnerUserId: 'a', resolvedAt: '2026-11-18T08:00:00Z' };
const run = (...events: MatchEvent[]): MatchState => events.reduce(nextMatchState, IDLE);

describe('nextMatchState', () => {
  it('walks the happy path: queue, match found, joined, resolved', () => {
    const state = run(
      { type: 'QUEUE_STARTED', ticketId: 't-1', at: 0 },
      { type: 'MATCH_FOUND', sessionId: 's-1' },
      { type: 'SESSION_JOINED', sessionId: 's-1' },
      { type: 'MATCH_RESOLVED', sessionId: 's-1', result },
    );
    expect(state).toEqual({ phase: 'resolved', sessionId: 's-1', round: 1, result });
  });

  it('reaches the session when the join arrives before the match-found notification', () => {
    const state = run({ type: 'QUEUE_STARTED', ticketId: 't-1', at: 0 }, { type: 'SESSION_JOINED', sessionId: 's-1' }, { type: 'MATCH_FOUND', sessionId: 's-1' });
    expect(state).toEqual({ phase: 'in_session', sessionId: 's-1', round: 1 });
  });

  it('treats duplicate events as no-ops (idempotent)', () => {
    const once = run({ type: 'QUEUE_STARTED', ticketId: 't-1', at: 0 }, { type: 'MATCH_FOUND', sessionId: 's-1' });
    expect(nextMatchState(once, { type: 'MATCH_FOUND', sessionId: 's-1' })).toBe(once);
    expect(nextMatchState(once, { type: 'QUEUE_STARTED', ticketId: 't-2', at: 1 })).toBe(once);
  });

  it('ignores a result for a different session', () => {
    const inSession = run({ type: 'QUEUE_STARTED', ticketId: 't-1', at: 0 }, { type: 'SESSION_JOINED', sessionId: 's-1' });
    expect(nextMatchState(inSession, { type: 'MATCH_RESOLVED', sessionId: 's-other', result })).toBe(inSession);
  });

  it('returns to idle with a reason on cancel or expiry, but only while queueing', () => {
    const queueing = run({ type: 'QUEUE_STARTED', ticketId: 't-1', at: 0 });
    expect(nextMatchState(queueing, { type: 'QUEUE_CANCELED' })).toEqual({ phase: 'idle', notice: 'Matchmaking canceled.' });
    expect(nextMatchState(queueing, { type: 'TICKET_EXPIRED' }).phase).toBe('idle');
    expect(nextMatchState(IDLE, { type: 'QUEUE_CANCELED' })).toBe(IDLE);
  });

  it('enters a session straight from idle (Private Duel or reload)', () => {
    expect(nextMatchState(IDLE, { type: 'SESSION_JOINED', sessionId: 's-9' })).toEqual({ phase: 'in_session', sessionId: 's-9', round: 1 });
  });

  it('allows a new queue after a resolved match', () => {
    const resolved: MatchState = { phase: 'resolved', sessionId: 's-1', round: 1, result };
    expect(nextMatchState(resolved, { type: 'QUEUE_STARTED', ticketId: 't-2', at: 5 })).toEqual({ phase: 'queueing', ticketId: 't-2', since: 5 });
  });

  // ADR 012: rounds within one session (rematch).
  it('starts the next round of the same session from a result, once, and only forward', () => {
    const resolved: MatchState = { phase: 'resolved', sessionId: 's-1', round: 1, result };
    const next = nextMatchState(resolved, { type: 'ROUND_STARTED', sessionId: 's-1', round: 2 });
    expect(next).toEqual({ phase: 'in_session', sessionId: 's-1', round: 2 });
    expect(nextMatchState(next, { type: 'ROUND_STARTED', sessionId: 's-1', round: 2 })).toBe(next);
    expect(nextMatchState(resolved, { type: 'ROUND_STARTED', sessionId: 's-1', round: 1 })).toBe(resolved);
    expect(nextMatchState(resolved, { type: 'ROUND_STARTED', sessionId: 's-other', round: 2 })).toBe(resolved);
  });

  it('ignores a late result of an older round and resolves the current one', () => {
    const round2: MatchState = { phase: 'in_session', sessionId: 's-1', round: 2 };
    expect(nextMatchState(round2, { type: 'MATCH_RESOLVED', sessionId: 's-1', result })).toBe(round2);
    expect(nextMatchState(round2, { type: 'MATCH_RESOLVED', sessionId: 's-1', result: { ...result, round: 2 } })).toMatchObject({ phase: 'resolved', round: 2 });
  });

  it('catches up with the referee round after adopting a duel', () => {
    const adopted = nextMatchState(IDLE, { type: 'SESSION_JOINED', sessionId: 's-1' });
    expect(nextMatchState(adopted, { type: 'ROUND_STARTED', sessionId: 's-1', round: 3 })).toEqual({ phase: 'in_session', sessionId: 's-1', round: 3 });
  });
});
