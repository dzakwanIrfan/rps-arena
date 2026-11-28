import { describe, expect, it } from 'vitest';
import type { SessionView } from '../ags/session';
import { headline, nextStepFor, opponentStatus, verdictOf } from './arena';

const duel = (members: Array<[string, string]>): SessionView => ({
  id: 's1',
  template: 'rps-duel',
  leaderId: 'a',
  inviteTimeout: 60,
  ds: null,
  createdAt: '2026-11-18T00:00:00Z',
  members: members.map(([userId, status]) => ({ userId, status, updatedAt: '2026-11-18T00:00:00Z' })),
});

describe('headline', () => {
  it('tells the player whose turn it is, without naming a move', () => {
    const live = { phase: 'in_session', sessionId: 's1', round: 1 } as const;
    expect(headline(live, null, false)).toBe('Choose your move');
    expect(headline(live, null, true)).toBe('Your opponent has chosen. Your turn.');
    expect(headline(live, 'rock', false)).toBe('Waiting for your opponent');
    expect(headline(live, 'rock', true)).toBe('The referee is deciding');
  });

  it('holds the moves until an AMS match server is up (ADR 007)', () => {
    const live = { phase: 'in_session', sessionId: 's1', round: 1 } as const;
    expect(headline(live, null, false, { kind: 'waiting', status: 'REQUESTED' })).toBe('Connecting to the match server');
    expect(headline(live, null, false, { kind: 'failed', status: 'DS_ERROR' })).toBe('The match server did not start');
    expect(headline(live, null, false, { kind: 'server', baseUrl: 'http://1.2.3.4:7777' })).toBe('Choose your move');
  });

  it('keeps the queue timer out of the live text', () => {
    expect(headline({ phase: 'queueing', ticketId: 't', since: 0 }, null, false)).toBe('Looking for an opponent');
  });
});

describe('headline per round (ADR 012)', () => {
  it('names the round from a rematch on, without naming any move', () => {
    expect(headline({ phase: 'in_session', sessionId: 's1', round: 2 }, null, false)).toBe('Round 2. Choose your move.');
    expect(headline({ phase: 'in_session', sessionId: 's1', round: 1 }, null, false)).toBe('Choose your move');
  });
});

describe('opponentStatus (UX-10)', () => {
  it('names a joined opponent', () => {
    expect(opponentStatus(duel([['a', 'JOINED'], ['b', 'JOINED']]), 'a')).toEqual({ kind: 'present', userId: 'b' });
  });

  it('tells an invited opponent apart from one who left', () => {
    expect(opponentStatus(duel([['a', 'JOINED'], ['b', 'INVITED']]), 'a').kind).toBe('invited');
    expect(opponentStatus(duel([['a', 'JOINED'], ['b', 'LEFT']]), 'a').kind).toBe('left');
    // ADR 012: a disconnected opponent still holds the seat until the inactive timeout drops it.
    expect(opponentStatus(duel([['a', 'JOINED'], ['b', 'DISCONNECTED']]), 'a')).toEqual({ kind: 'disconnected', userId: 'b' });
    expect(opponentStatus(duel([['a', 'JOINED'], ['b', 'DROPPED']]), 'a').kind).toBe('left');
  });

  it('waits when nobody else is listed yet', () => {
    expect(opponentStatus(duel([['a', 'JOINED']]), 'a')).toEqual({ kind: 'waiting' });
  });
});

describe('verdictOf and nextStepFor', () => {
  it('reads the referee result from this player’s side', () => {
    const result = { sessionId: 's1', round: 1, moves: {}, winnerUserId: 'a', resolvedAt: '' };
    expect(verdictOf(result, 'a')).toBe('win');
    expect(verdictOf(result, 'b')).toBe('lose');
    expect(verdictOf({ ...result, winnerUserId: null }, 'a')).toBe('draw');
  });

  it('turns a refused skin into a way out', () => {
    expect(nextStepFor('skin_not_owned')).toEqual({ text: 'Unequip the skin in the Store', href: '#store' });
    expect(nextStepFor(null)).toBeNull();
  });
});
