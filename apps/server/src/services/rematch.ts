import type { Presence } from '@rps-arena/shared/session-status';
import type { RematchPayload } from '@rps-arena/shared/telemetry-events';
import type { RematchEndReason, RematchView } from '@rps-arena/shared/types';

// ADR 012: the rematch offer of one game session as a pure state machine (docs/rematch-clash-audio/02 §6). It knows
// nothing about AGS, clocks, or timers: services/match.ts reads the session, passes the facts in, and acts on the step.

export interface RematchOffer {
  by: string;
  forRound: number;
  openedAt: number;
  expiresAt: number;
}

export interface RematchState {
  offer: RematchOffer | null;
  // Declined, or the opponent is gone: no more offers until a new round starts (which never happens then).
  closed: boolean;
  ended: { reason: RematchEndReason; by: string | null } | null;
}

export const NO_REMATCH: RematchState = { offer: null, closed: false, ended: null };

export type RematchEvent = { type: 'request' | 'withdraw'; by: string; round: number } | { type: 'expire' };

export interface RematchContext {
  now: number;
  // The round the referee is on, and whether it has a result.
  round: number;
  roundResolved: boolean;
  // The caller's opponent as AGS Session sees them now (unused for expire).
  opponent: Presence;
  offerMs: number;
}

export type RematchOutcome = RematchPayload['outcome'];

export interface RematchStep {
  state: RematchState;
  // Both players agreed: the referee opens the next round.
  startRound: boolean;
  // Who to tell over Lobby, relative to the caller ('both' for an expiry, which has no caller).
  notify: 'none' | 'other' | 'both';
  // An offer ended (or became a round); reported to telemetry with how long it waited.
  outcome: RematchOutcome | null;
  waitedMs: number;
  error: { status: number; code: string; message: string } | null;
}

const refuse = (state: RematchState, status: number, code: string, message: string): RematchStep => ({
  state,
  startRound: false,
  notify: 'none',
  outcome: null,
  waitedMs: 0,
  error: { status, code, message },
});

const step = (state: RematchState, patch: Partial<Omit<RematchStep, 'state'>> = {}): RematchStep => ({
  state,
  startRound: false,
  notify: 'none',
  outcome: null,
  waitedMs: 0,
  error: null,
  ...patch,
});

const waited = (state: RematchState, now: number): number => (state.offer ? now - state.offer.openedAt : 0);

export function nextRematch(state: RematchState, event: RematchEvent, ctx: RematchContext): RematchStep {
  if (event.type === 'expire') {
    if (!state.offer || ctx.now < state.offer.expiresAt) return step(state);
    return step(
      { offer: null, closed: false, ended: { reason: 'expired', by: null } },
      { notify: 'both', outcome: 'expired', waitedMs: waited(state, ctx.now) },
    );
  }

  const by = event.by;
  // A click from a screen that is behind (or ahead) never touches another round's offer.
  if (event.round !== ctx.round) return refuse(state, 409, 'stale_round', 'That rematch was for another round.');

  // The opponent's seat is gone (left, dropped, kicked): the offer can never be answered.
  if (ctx.opponent === 'gone' || ctx.opponent === 'invited') {
    const closed: RematchState = { offer: null, closed: true, ended: { reason: 'opponent_left', by: null } };
    const ending = state.closed ? {} : { outcome: state.offer ? ('opponent_left' as const) : null, waitedMs: waited(state, ctx.now) };
    if (event.type === 'withdraw') return step(closed, ending);
    return { ...refuse(closed, 409, 'opponent_left', 'Your opponent left the session.'), ...ending };
  }

  if (event.type === 'withdraw') {
    if (state.closed) return step(state);
    if (state.offer?.by === by) {
      return step(
        { offer: null, closed: false, ended: { reason: 'cancelled', by } },
        { notify: 'other', outcome: 'cancelled', waitedMs: waited(state, ctx.now) },
      );
    }
    if (state.offer) {
      return step(
        { offer: null, closed: true, ended: { reason: 'declined', by } },
        { notify: 'other', outcome: 'declined', waitedMs: waited(state, ctx.now) },
      );
    }
    // No offer yet: leaving before the round ends changes nothing; after it, this player has said no in advance.
    if (!ctx.roundResolved) return step(state);
    return step({ offer: null, closed: true, ended: { reason: 'declined', by } }, { notify: 'other' });
  }

  // event.type === 'request'
  if (!ctx.roundResolved) return refuse(state, 409, 'round_not_finished', 'This round is not over yet.');
  if (state.closed) return refuse(state, 409, 'rematch_closed', 'The rematch is closed for this round.');
  if (ctx.opponent === 'disconnected') {
    return refuse(state, 409, 'opponent_disconnected', 'Your opponent lost connection. Try again when they are back.');
  }
  if (!state.offer) {
    return step(
      { offer: { by, forRound: ctx.round + 1, openedAt: ctx.now, expiresAt: ctx.now + ctx.offerMs }, closed: false, ended: null },
      { notify: 'other' },
    );
  }
  // Asking again while your own offer waits is the same request (a double click, a retry).
  if (state.offer.by === by) return step(state);
  // The other player asked first (or at the same moment): both agree, so the next round starts.
  return step(NO_REMATCH, { startRound: true, notify: 'both', outcome: 'started', waitedMs: waited(state, ctx.now) });
}

// The offer as one player's screen sees it.
export function rematchView(state: RematchState, me: string, round: number, now: number): RematchView {
  const side = (userId: string | null) => (userId === null ? null : userId === me ? 'you' : 'them');
  let view: RematchView['state'] = 'none';
  if (state.closed) view = 'closed';
  else if (state.offer) view = state.offer.by === me ? 'offered_by_you' : 'offered_by_them';
  return {
    state: view,
    forRound: round + 1,
    expiresInMs: state.offer && !state.closed ? Math.max(0, state.offer.expiresAt - now) : null,
    ended: state.ended ? { reason: state.ended.reason, by: side(state.ended.by) } : null,
  };
}
