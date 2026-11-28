// A runtime list, so the Move type and the Phase 4 JSON schema enum share one source.
export const MOVES = ['rock', 'paper', 'scissors'] as const;

export type Move = (typeof MOVES)[number];

// SECURITY: only the backend builds this, after both moves are in; no move is visible before that.
export interface MatchResult {
  // AGS: game session ID. Together with `round` it is the idempotency key for stats, history, and the wallet credit.
  sessionId: string;
  // ADR 012: the round within the session, from 1. A rematch is the next round of the same session.
  round: number;
  // SECURITY: keyed by the userId from the token's `sub` claim, never from a request body.
  moves: Readonly<Record<string, Move>>;
  // null means a draw.
  winnerUserId: string | null;
  // SECURITY: the skin each player's move wore, only after the referee checked the entitlement and that the skin
  // belongs to that move. Part of the result only, because a per-move skin seen earlier would reveal the move.
  // A player without a skin has no entry; results from before skins existed may lack the field.
  skins?: Readonly<Record<string, string>>;
  // ISO 8601 timestamp.
  resolvedAt: string;
}

// The idempotency key of one round (ADR 012), e.g. "5c1e…9a0d#2". Round 1 of a session from before rounds existed is
// the same match as "<sessionId>#1".
export const matchKey = (sessionId: string, round: number): string => `${sessionId}#${round}`;

// Body of POST /matches/:sessionId/moves. The player's identity is never part of it; it comes from the token.
export interface SubmitMoveRequest {
  move: Move;
  // The round this move is for; the referee refuses any other round (409 stale_round).
  round: number;
  equippedSkin?: string;
}

// Reply of GET /matches/:sessionId and of a submitted move.
export interface MatchStatusResponse {
  sessionId: string;
  // The round the referee is on now.
  round: number;
  status: 'waiting' | 'resolved';
  youMoved: boolean;
  opponentMoved: boolean;
  // SECURITY: null until both moves are in, so the opponent's choice is never visible early.
  result: MatchResult | null;
  // ADR 012: the rematch offer for the next round, seen from the caller's side.
  rematch: RematchView;
}

export interface RematchView {
  state: 'none' | 'offered_by_you' | 'offered_by_them' | 'closed';
  // The round an accepted offer would start (round + 1).
  forRound: number;
  // Relative, not an epoch time: the browser and the referee clocks can drift. Null unless an offer is open.
  expiresInMs: number | null;
  // Why the last offer of this round ended, so both screens can say it once. Null before any offer.
  ended: { reason: RematchEndReason; by: 'you' | 'them' | null } | null;
}

export type RematchEndReason = 'expired' | 'cancelled' | 'declined' | 'opponent_left';

// Body of POST /matches/:sessionId/rematch. `round` is the round that just finished on the caller's screen.
export interface RematchRequest {
  round: number;
  intent: 'request' | 'withdraw';
}

// Reply of the backend's GET /me: what the server learned from the verified player token.
export interface MeResponse {
  userId: string;
  namespace: string;
  // Epoch milliseconds of the token's `exp` claim.
  tokenExpiresAt: number;
}
