import type { Move } from '@rps-arena/shared/types';
import type { TableHand, TableSeat } from '../ags/liarsTable';
import type { TableBeat } from './tableBeats';

// The cards each seat shows on the Liar's Table (ADR 009), from the referee's view only. The DOM board
// (panels/TableView.tsx) and the 3D stage (stage/tableDirector.ts) both read these, so the stage can never show a card
// the DOM does not (docs/threejs-immersion/02 section 9.3).
//
// SECURITY: the opponent's claim exists only once both declared (the referee sends it then); their lock is never
// sent before the reveal, so before it these functions have nothing but "they locked" to give.

export interface CardFace {
  move: Move | null;
  state: 'empty' | 'down' | 'up';
  stamp?: 'honest' | 'bluff' | null;
}

export interface Cards {
  claim: CardFace;
  lock: CardFace;
  // The cards of a hand being revealed: not the current hand's public claim, so no data-role="table-claim".
  revealing?: boolean;
}

// One seat of the hand being revealed: the claim stays up, the lock turns over at cards_flip, the stamp lands after.
export function revealCards(hand: TableHand, seat: 0 | 1, beat: TableBeat): Cards {
  const s = hand.seats[seat];
  const open = beat.kind !== 'reveal_start';
  const stamped = open && beat.kind !== 'cards_flip';
  return {
    claim: { move: s?.declared ?? null, state: s?.declared ? 'up' : 'empty', stamp: stamped ? (s?.lied ? 'bluff' : 'honest') : null },
    lock: { move: open ? (s?.locked ?? null) : null, state: s?.locked ? (open ? 'up' : 'down') : 'empty' },
    revealing: true,
  };
}

// Your own cards are always open to you; the referee sends your declaration and your lock back to you only.
export function yourCards(seat: TableSeat | undefined): Cards | null {
  if (!seat) return null;
  return {
    claim: { move: seat.declared, state: seat.declared ? 'up' : 'empty' },
    lock: { move: seat.lockedMove, state: seat.lockedMove ? 'up' : seat.locked ? 'down' : 'empty' },
  };
}

// Their claim opens once both have declared (the referee sends it then); their lock stays face down until the reveal.
export function theirCards(seat: TableSeat | undefined): Cards | null {
  if (!seat) return null;
  return {
    claim: { move: seat.declared, state: seat.declared ? 'up' : seat.hasDeclared ? 'down' : 'empty' },
    lock: { move: null, state: seat.locked ? 'down' : 'empty' },
  };
}

export const REVEAL_BEATS = new Set<TableBeat['kind']>(['reveal_start', 'cards_flip', 'stamps', 'stake_transfer', 'call_verdict']);

// The hand a beat is revealing, or null: during a reveal the seats show that hand, not the next one the server started.
export function revealingHand(hands: readonly TableHand[], beat: TableBeat | null): TableHand | null {
  return beat && beat.hand && REVEAL_BEATS.has(beat.kind) ? (hands[beat.hand - 1] ?? null) : null;
}
