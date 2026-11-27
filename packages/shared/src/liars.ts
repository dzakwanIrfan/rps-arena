import { resolveMatch } from './rules.js';
import type { Move } from './types.js';

// Liar's Table (ADR 009): a best-of-5 bluffing duel refereed by the Extend Service Extension rps-liars-table.
// The Go service is the authority. This module is the reference implementation of one hand, used for UI labels and
// for the parity test vectors in test-vectors/liars-table.json, which the Go unit tests load too.
export const LIARS_TABLE = {
  buyIn: 20, // RPSC debited from each player when they sit down
  startChips: 20,
  hands: 5,
  stake: 4, // chips the hand loser pays the hand winner
  callPenalty: 4, // chips paid by whoever is wrong about a Call
  phaseSeconds: 30, // each of Declare, Lock, Call
  sitSeconds: 60, // time the second player has to sit before the table is cancelled
} as const;

// AGS: written into the rps-table game session's attributes by the Session Manager override rps-house-rules.
// A session without the attribute (override down or not registered) plays NONE.
export const HOUSE_RULES = ['NONE', 'INVERSION', 'DOUBLE_STAKES', 'BANNED_MOVE'] as const;
export type HouseRule = (typeof HOUSE_RULES)[number];

export function houseRuleFrom(value: unknown): HouseRule {
  return typeof value === 'string' && (HOUSE_RULES as readonly string[]).includes(value) ? (value as HouseRule) : 'NONE';
}

export const HOUSE_RULE_TEXT: Readonly<Record<HouseRule, string>> = {
  NONE: 'Standard rules.',
  INVERSION: 'Inversion: the move that would lose wins the hand.',
  DOUBLE_STAKES: 'Double stakes: each hand is worth 8 chips.',
  BANNED_MOVE: 'Banned move: one move cannot be declared or locked at this table.',
};

export interface SeatHand {
  declared: Move;
  locked: Move;
  called: boolean; // this seat accused the other seat's declaration of being a lie
}

export interface HandOutcome {
  winner: 0 | 1 | null; // seat index that won the hand on locked moves, null on a draw
  lied: [boolean, boolean]; // seat declared one move and locked another
  chips: [number, number]; // chip counts after the hand
}

export function stakeFor(rule: HouseRule): number {
  return rule === 'DOUBLE_STAKES' ? LIARS_TABLE.stake * 2 : LIARS_TABLE.stake;
}

// One hand: first the stake moves from the hand loser to the hand winner, then each Call is settled in seat order.
// A payer never goes below zero chips; they pay what they have.
export function playHand(chips: readonly [number, number], seats: readonly [SeatHand, SeatHand], rule: HouseRule): HandOutcome {
  const next: [number, number] = [chips[0], chips[1]];
  const transfer = (from: 0 | 1, amount: number) => {
    const paid = Math.min(amount, next[from]);
    next[from] -= paid;
    next[from === 0 ? 1 : 0] += paid;
  };

  const verdict = resolveMatch(seats[0].locked, seats[1].locked);
  let winner: 0 | 1 | null = verdict === 'draw' ? null : verdict === 'a' ? 0 : 1;
  if (winner !== null && rule === 'INVERSION') winner = winner === 0 ? 1 : 0;
  if (winner !== null) transfer(winner === 0 ? 1 : 0, stakeFor(rule));

  const lied: [boolean, boolean] = [seats[0].declared !== seats[0].locked, seats[1].declared !== seats[1].locked];
  for (const caller of [0, 1] as const) {
    if (!seats[caller].called) continue;
    const accused = caller === 0 ? 1 : 0;
    // A correct Call makes the liar pay the caller; a wrong Call makes the caller pay the honest seat.
    transfer(lied[accused] ? accused : caller, LIARS_TABLE.callPenalty);
  }
  return { winner, lied, chips: next };
}
