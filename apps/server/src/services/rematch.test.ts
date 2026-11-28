import { describe, expect, it } from 'vitest';
import { NO_REMATCH, nextRematch, rematchView, type RematchContext, type RematchState } from './rematch.js';

// Rows of the transition table in docs/rematch-clash-audio/02 §6, in that order.
const ctx = (patch: Partial<RematchContext> = {}): RematchContext => ({ now: 1_000, round: 1, roundResolved: true, opponent: 'active', offerMs: 15_000, ...patch });
const offerBy = (by: string): RematchState => ({ offer: { by, forRound: 2, openedAt: 1_000, expiresAt: 16_000 }, closed: false, ended: null });
const request = (by: string, round = 1) => ({ type: 'request' as const, by, round });
const withdraw = (by: string, round = 1) => ({ type: 'withdraw' as const, by, round });

describe('rematch state machine', () => {
  it('1. a first request opens a 15 s offer and tells the other player', () => {
    const step = nextRematch(NO_REMATCH, request('alice'), ctx());
    expect(step.error).toBeNull();
    expect(step.state.offer).toEqual({ by: 'alice', forRound: 2, openedAt: 1_000, expiresAt: 16_000 });
    expect(step.notify).toBe('other');
  });

  it('2. the other player asking too starts the next round and tells both', () => {
    const step = nextRematch(offerBy('alice'), request('bob'), ctx({ now: 4_900 }));
    expect(step).toMatchObject({ startRound: true, notify: 'both', outcome: 'started', waitedMs: 3_900, error: null });
    expect(step.state).toEqual(NO_REMATCH);
  });

  it('2b. two players pressing at the same moment start exactly one round', () => {
    const first = nextRematch(NO_REMATCH, request('alice'), ctx());
    const second = nextRematch(first.state, request('bob'), ctx());
    expect([first.startRound, second.startRound]).toEqual([false, true]);
  });

  it('3. asking again while your own offer waits changes nothing', () => {
    const step = nextRematch(offerBy('alice'), request('alice'), ctx());
    expect(step).toMatchObject({ startRound: false, notify: 'none', error: null });
    expect(step.state).toEqual(offerBy('alice'));
  });

  it('4. the requester taking it back cancels the offer, and may ask again', () => {
    const step = nextRematch(offerBy('alice'), withdraw('alice'), ctx());
    expect(step.state).toEqual({ offer: null, closed: false, ended: { reason: 'cancelled', by: 'alice' } });
    expect(step).toMatchObject({ notify: 'other', outcome: 'cancelled' });
    expect(nextRematch(step.state, request('alice'), ctx()).state.offer?.by).toBe('alice');
  });

  it('5. the other player declining closes the rematch for this round', () => {
    const step = nextRematch(offerBy('alice'), withdraw('bob'), ctx());
    expect(step.state).toEqual({ offer: null, closed: true, ended: { reason: 'declined', by: 'bob' } });
    expect(step).toMatchObject({ notify: 'other', outcome: 'declined' });
  });

  it('6. saying no before any offer closes it too; before the round ends it changes nothing', () => {
    expect(nextRematch(NO_REMATCH, withdraw('bob'), ctx()).state).toEqual({ offer: null, closed: true, ended: { reason: 'declined', by: 'bob' } });
    expect(nextRematch(NO_REMATCH, withdraw('bob'), ctx({ roundResolved: false })).state).toEqual(NO_REMATCH);
  });

  it('7. an offer expires at its deadline, not before, and tells both', () => {
    expect(nextRematch(offerBy('alice'), { type: 'expire' }, ctx({ now: 15_999 })).state).toEqual(offerBy('alice'));
    const step = nextRematch(offerBy('alice'), { type: 'expire' }, ctx({ now: 16_000 }));
    expect(step.state).toEqual({ offer: null, closed: false, ended: { reason: 'expired', by: null } });
    expect(step).toMatchObject({ notify: 'both', outcome: 'expired', waitedMs: 15_000 });
    expect(nextRematch(step.state, request('alice'), ctx({ now: 17_000 })).state.offer?.by).toBe('alice');
  });

  it('8. an opponent who is gone closes the rematch (409 for a request)', () => {
    const step = nextRematch(offerBy('alice'), request('alice'), ctx({ opponent: 'gone' }));
    expect(step.error).toMatchObject({ status: 409, code: 'opponent_left' });
    expect(step.state).toEqual({ offer: null, closed: true, ended: { reason: 'opponent_left', by: null } });
    expect(step.outcome).toBe('opponent_left');
    expect(nextRematch(NO_REMATCH, withdraw('alice'), ctx({ opponent: 'gone' })).error).toBeNull();
  });

  it('9. an opponent who is disconnected holds the request back without changing anything', () => {
    const step = nextRematch(NO_REMATCH, request('alice'), ctx({ opponent: 'disconnected' }));
    expect(step.error).toMatchObject({ status: 409, code: 'opponent_disconnected' });
    expect(step.state).toEqual(NO_REMATCH);
  });

  it('10. a closed rematch refuses new requests', () => {
    const closed: RematchState = { offer: null, closed: true, ended: { reason: 'declined', by: 'bob' } };
    expect(nextRematch(closed, request('alice'), ctx()).error).toMatchObject({ code: 'rematch_closed' });
  });

  it('11. a request or withdrawal for another round is stale', () => {
    expect(nextRematch(NO_REMATCH, request('alice', 2), ctx()).error).toMatchObject({ status: 409, code: 'stale_round' });
    expect(nextRematch(offerBy('alice'), withdraw('bob', 0), ctx()).error).toMatchObject({ code: 'stale_round' });
  });

  it('12. a request before the round is decided is refused', () => {
    expect(nextRematch(NO_REMATCH, request('alice'), ctx({ roundResolved: false })).error).toMatchObject({ code: 'round_not_finished' });
  });
});

describe('rematch view', () => {
  it('shows the offer and how it ended from each player’s side, with a relative deadline', () => {
    expect(rematchView(offerBy('alice'), 'alice', 1, 4_000)).toEqual({ state: 'offered_by_you', forRound: 2, expiresInMs: 12_000, ended: null });
    expect(rematchView(offerBy('alice'), 'bob', 1, 4_000).state).toBe('offered_by_them');
    const declined: RematchState = { offer: null, closed: true, ended: { reason: 'declined', by: 'bob' } };
    expect(rematchView(declined, 'alice', 1, 0)).toEqual({ state: 'closed', forRound: 2, expiresInMs: null, ended: { reason: 'declined', by: 'them' } });
    expect(rematchView(declined, 'bob', 1, 0).ended).toEqual({ reason: 'declined', by: 'you' });
  });
});
