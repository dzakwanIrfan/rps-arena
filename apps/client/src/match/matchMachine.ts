import type { MatchResult } from '@rps-arena/shared/types';

// The match as this player's screen sees it.
export type MatchState =
  | { phase: 'idle'; notice: string | null }
  | { phase: 'queueing'; ticketId: string; since: number }
  | { phase: 'matched'; sessionId: string }
  // ADR 012: the round within the session (1 for the first; a rematch is the next round of the same session).
  | { phase: 'in_session'; sessionId: string; round: number }
  | { phase: 'resolved'; sessionId: string; round: number; result: MatchResult };

export type MatchEvent =
  | { type: 'QUEUE_STARTED'; ticketId: string; at: number }
  | { type: 'QUEUE_CANCELED' }
  | { type: 'TICKET_EXPIRED' }
  | { type: 'MATCH_FOUND'; sessionId: string }
  | { type: 'SESSION_JOINED'; sessionId: string }
  | { type: 'MATCH_RESOLVED'; sessionId: string; result: MatchResult }
  // The referee is on a later round of this session: both players agreed to a rematch, or a screen that adopted the
  // duel after a sign-in catches up.
  | { type: 'ROUND_STARTED'; sessionId: string; round: number }
  | { type: 'LEFT_SESSION'; notice?: string }
  | { type: 'RESET' };

export const IDLE: MatchState = { phase: 'idle', notice: null };

// AGS: match-found and session notifications may arrive late, twice, or in either order, and a poll may see the session
// first. Every transition is idempotent, and an event that does not fit the current phase leaves the state unchanged.
export function nextMatchState(state: MatchState, event: MatchEvent): MatchState {
  switch (event.type) {
    case 'QUEUE_STARTED':
      return state.phase === 'idle' || state.phase === 'resolved' ? { phase: 'queueing', ticketId: event.ticketId, since: event.at } : state;
    case 'QUEUE_CANCELED':
      return state.phase === 'queueing' ? { phase: 'idle', notice: 'Matchmaking canceled.' } : state;
    case 'TICKET_EXPIRED':
      return state.phase === 'queueing' ? { phase: 'idle', notice: 'No opponent was found before the ticket expired. Try again.' } : state;
    case 'MATCH_FOUND':
      return state.phase === 'queueing' ? { phase: 'matched', sessionId: event.sessionId } : state;
    case 'SESSION_JOINED':
      // Joining may be the first sign of the match when the match-found notification is late or lost; from idle it
      // means a Private Duel or a page reload while the player was already in a session.
      if (state.phase === 'idle' || state.phase === 'queueing' || (state.phase === 'matched' && state.sessionId === event.sessionId)) {
        return { phase: 'in_session', sessionId: event.sessionId, round: 1 };
      }
      return state;
    case 'MATCH_RESOLVED':
      // Only the result of the round being played: a slow reply about an older round never ends a newer one.
      return state.phase === 'in_session' && state.sessionId === event.sessionId && event.result.round === state.round
        ? { phase: 'resolved', sessionId: event.sessionId, round: state.round, result: event.result }
        : state;
    case 'ROUND_STARTED':
      return (state.phase === 'in_session' || state.phase === 'resolved') && state.sessionId === event.sessionId && event.round > state.round
        ? { phase: 'in_session', sessionId: event.sessionId, round: event.round }
        : state;
    case 'LEFT_SESSION':
      return state.phase === 'matched' || state.phase === 'in_session' || state.phase === 'resolved'
        ? { phase: 'idle', notice: event.notice ?? null }
        : state;
    case 'RESET':
      return IDLE;
  }
}
