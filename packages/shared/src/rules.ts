import type { Move } from './types.js';

// RPSC credited to the winner of a match by the backend (never by the client).
export const RPS_WIN_REWARD = 10;

// ADR 012: how long a rematch offer waits for the other player before the referee lets it expire.
export const REMATCH_OFFER_SECONDS = 15;

// Each move beats exactly one other move.
const BEATS: Readonly<Record<Move, Move>> = { rock: 'scissors', paper: 'rock', scissors: 'paper' };

// Which side wins one round: the player who played `a`, the one who played `b`, or neither.
export function resolveMatch(a: Move, b: Move): 'a' | 'b' | 'draw' {
  if (a === b) return 'draw';
  return BEATS[a] === b ? 'a' : 'b';
}
