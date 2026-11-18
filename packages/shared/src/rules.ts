import type { Move } from './types.js';

// Each move beats exactly one other move.
const BEATS: Readonly<Record<Move, Move>> = { rock: 'scissors', paper: 'rock', scissors: 'paper' };

// Which side wins one round: the player who played `a`, the one who played `b`, or neither.
export function resolveMatch(a: Move, b: Move): 'a' | 'b' | 'draw' {
  if (a === b) return 'draw';
  return BEATS[a] === b ? 'a' : 'b';
}
