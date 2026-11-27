import { LIARS_TABLE, playHand, stakeFor } from '@rps-arena/shared/liars';
import type { Move } from '@rps-arena/shared/types';
import type { Beat } from '../components/game/sequencer';
import type { MotionDurations } from '../lib/motion';
import type { TableHand, TablePhase, TableView } from '../ags/liarsTable';

// The beats between two views of one Liar's Table (ADR 010, docs/ui-ux-overhaul/03-liars-table-choreography.md).
// Pure: the store stays the source of truth, this only says what happened between two answers so the board can show
// it in order. Seat indexes are the referee's seats, not "you" and "them".

export type Seat = 0 | 1;

export interface TableSnapshot {
  view: TableView;
  // Chips per seat to draw now. During a reveal they step from the previous hand's count to chipsAfter.
  chips: [number, number];
}

export type TableBeatKind =
  | 'seat_taken'
  | 'you_acted'
  | 'opponent_ready'
  | 'claims_open'
  | 'phase_open'
  | 'reveal_start'
  | 'cards_flip'
  | 'stamps'
  | 'stake_transfer'
  | 'call_verdict'
  | 'hand_settled'
  | 'table_finished'
  | 'table_cancelled';

export interface TableBeat extends Beat<TableSnapshot> {
  kind: TableBeatKind;
  seat?: Seat; // who acted, sat, or called
  hand?: number;
  phase?: TablePhase;
  // A chip transfer: from pays `amount` to `to`. A draw has amount 0 and no seats.
  from?: Seat;
  to?: Seat;
  amount?: number;
  right?: boolean; // call_verdict: the call was right
  mismatch?: boolean; // hand_settled: the client's replay of the hand did not match the referee; shown as is
  lied?: [boolean, boolean]; // stamps: which seats played something else than they declared
  shake?: boolean; // call_verdict: the one shake of this hand (ui-design.md section 4a: at most one per hand)
}

const other = (seat: Seat): Seat => (seat === 0 ? 1 : 0);
const chipsOf = (view: TableView): [number, number] => [view.seats[0]?.chips ?? 0, view.seats[1]?.chips ?? 0];

export function beatsBetween(prev: TableView | null, next: TableView, d: MotionDurations): TableBeat[] {
  return withHolds(rawBeats(prev, next, d), d);
}

// Reduced motion: nothing moves (durations 0), but a beat that says something stays up for the hold, so the order of
// a reveal can still be read. Instant mode has hold 0 too and stays instant.
const SPEAKS = new Set<TableBeatKind>(['claims_open', 'phase_open', 'reveal_start', 'stamps', 'stake_transfer', 'call_verdict', 'table_finished', 'table_cancelled']);
function withHolds(beats: TableBeat[], d: MotionDurations): TableBeat[] {
  return beats.map((b) => (b.ms === 0 && SPEAKS.has(b.kind) ? { ...b, ms: d.hold } : b));
}

function rawBeats(prev: TableView | null, next: TableView, d: MotionDurations): TableBeat[] {
  // A first view (reload, sign-in, adopted duel) or another table is shown as it is.
  if (!prev || prev.sessionId !== next.sessionId) return [];
  const you = next.yourSeat;
  const beats: TableBeat[] = [];
  const now: TableSnapshot = { view: next, chips: chipsOf(next) };
  const push = (beat: Omit<TableBeat, 'snapshot'> & { snapshot?: TableSnapshot }) => beats.push({ snapshot: now, ...beat });

  // Sitting down.
  for (const seat of [0, 1] as const) {
    if (!prev.seats[seat]?.seated && next.seats[seat]?.seated) push({ kind: 'seat_taken', seat, ms: d.beat });
  }

  // Actions inside the same hand: who has acted, never what (the referee does not send the opponent's lock or call).
  const sameHand = prev.status === 'ACTIVE' && next.status === 'ACTIVE' && prev.hand === next.hand && next.hands.length === prev.hands.length;
  if (sameHand) {
    for (const flag of ['hasDeclared', 'locked', 'actedCall'] as const) {
      for (const seat of [0, 1] as const) {
        if (!prev.seats[seat]?.[flag] && next.seats[seat]?.[flag]) push({ kind: seat === you ? 'you_acted' : 'opponent_ready', seat, ms: d.beat });
      }
    }
    if (prev.phase === 'DECLARE' && next.phase !== 'DECLARE') push({ kind: 'claims_open', phase: 'LOCK', hand: next.hand, ms: d.banner, blocking: true });
    if (prev.phase !== 'CALL' && next.phase === 'CALL') push({ kind: 'phase_open', phase: 'CALL', hand: next.hand, ms: d.banner, blocking: true });
  }

  // Revealed hands. When the screen fell behind by more than one, the older ones settle without a show.
  const fresh = next.hands.slice(prev.hands.length);
  fresh.forEach((hand, i) => {
    const index = prev.hands.length + i;
    const before: [number, number] = index > 0 ? toPair(next.hands[index - 1]!.chipsAfter) : [LIARS_TABLE.startChips, LIARS_TABLE.startChips];
    const settled: TableSnapshot = { view: next, chips: toPair(hand.chipsAfter) };
    if (i < fresh.length - 1) {
      push({ kind: 'hand_settled', hand: hand.number, ms: 0, blocking: true, snapshot: settled });
      return;
    }
    beats.push(...revealBeats(hand, before, next, d));
  });

  // The next phase opens: a new hand, or the table starting.
  const started = prev.status === 'WAITING' && next.status === 'ACTIVE';
  if (next.status === 'ACTIVE' && next.phase === 'DECLARE' && (started || next.hand > prev.hand)) {
    push({ kind: 'phase_open', phase: 'DECLARE', hand: next.hand, ms: d.banner, blocking: true });
  }

  if (prev.status !== 'FINISHED' && next.status === 'FINISHED') push({ kind: 'table_finished', ms: d.banner, blocking: true });
  if (prev.status !== 'CANCELLED' && next.status === 'CANCELLED') push({ kind: 'table_cancelled', ms: d.banner, blocking: true });
  return beats;
}

function toPair(chips: readonly number[]): [number, number] {
  return [chips[0] ?? 0, chips[1] ?? 0];
}

// Reveal → stamps → stake → each call in seat order → settled, in the order playHand applies them.
function revealBeats(hand: TableHand, before: [number, number], view: TableView, d: MotionDurations): TableBeat[] {
  const at = (chips: [number, number]): TableSnapshot => ({ view, chips });
  const settled: TableBeat = { kind: 'hand_settled', hand: hand.number, ms: d.beat, blocking: true, snapshot: at(toPair(hand.chipsAfter)) };
  const open: TableBeat[] = [
    { kind: 'reveal_start', hand: hand.number, ms: d.beat + d.stagger, blocking: true, snapshot: at(before) },
    { kind: 'cards_flip', hand: hand.number, ms: d.flip + d.stagger, blocking: true, snapshot: at(before) },
    { kind: 'stamps', hand: hand.number, ms: d.beat, blocking: true, snapshot: at(before), lied: [Boolean(hand.seats[0]?.lied), Boolean(hand.seats[1]?.lied)] },
  ];

  const steps = replay(hand, before, view);
  if (!steps) return [...open, { ...settled, mismatch: true }];
  const firstCall = steps.findIndex((s) => s.kind === 'call_verdict');
  const played = steps.map((s, i) => ({ ...s, hand: hand.number, blocking: true, snapshot: at(s.chips), ...(i === firstCall ? { shake: true } : {}) }) as TableBeat);
  return [...open, ...played, settled].map((b) =>
    b.kind === 'stake_transfer' ? { ...b, ms: d.travel } : b.kind === 'call_verdict' ? { ...b, ms: d.hold + d.travel } : b,
  );
}

interface Step {
  kind: 'stake_transfer' | 'call_verdict';
  chips: [number, number];
  seat?: Seat;
  from?: Seat;
  to?: Seat;
  amount: number;
  right?: boolean;
  ms: number;
}

// The hand step by step, mirroring playHand (packages/shared/src/liars.ts). null when it cannot be replayed or the
// replay disagrees with playHand or the referee's chipsAfter: the board then jumps straight to chipsAfter.
function replay(hand: TableHand, before: [number, number], view: TableView): Step[] | null {
  const seats = hand.seats;
  const a = seats[0];
  const b = seats[1];
  if (!a?.declared || !a.locked || !b?.declared || !b.locked) return null;
  const sides = [
    { declared: a.declared as Move, locked: a.locked as Move, called: a.called },
    { declared: b.declared as Move, locked: b.locked as Move, called: b.called },
  ] as const;
  const outcome = playHand(before, sides, view.houseRule);
  const final = toPair(hand.chipsAfter);
  if (outcome.chips[0] !== final[0] || outcome.chips[1] !== final[1]) return null;

  const chips: [number, number] = [before[0], before[1]];
  const steps: Step[] = [];
  const transfer = (from: Seat, amount: number): number => {
    const paid = Math.min(amount, chips[from]);
    chips[from] -= paid;
    chips[other(from)] += paid;
    return paid;
  };

  const winner = outcome.winner;
  if (winner === null) {
    steps.push({ kind: 'stake_transfer', amount: 0, chips: [chips[0], chips[1]], ms: 0 });
  } else {
    const from = other(winner);
    const amount = transfer(from, stakeFor(view.houseRule));
    steps.push({ kind: 'stake_transfer', from, to: winner, amount, chips: [chips[0], chips[1]], ms: 0 });
  }
  for (const caller of [0, 1] as const) {
    if (!sides[caller].called) continue;
    const right = outcome.lied[other(caller)];
    const payer: Seat = right ? other(caller) : caller;
    const amount = transfer(payer, LIARS_TABLE.callPenalty);
    steps.push({ kind: 'call_verdict', seat: caller, right, from: payer, to: other(payer), amount, chips: [chips[0], chips[1]], ms: 0 });
  }
  return chips[0] === final[0] && chips[1] === final[1] ? steps : null;
}

// What a beat says out loud: the banner text and the [data-role="table-beat"] live region. null: nothing to say (the
// pods already show it). SECURITY: nothing here names the opponent's lock before cards_flip, and the referee never
// sends it before the reveal anyway.
export function beatText(beat: TableBeat, you: Seat | null, them: string): string | null {
  const mine = (seat: Seat | undefined) => seat !== undefined && seat === you;
  switch (beat.kind) {
    case 'seat_taken':
      return mine(beat.seat) ? null : `${them} sat down`;
    case 'claims_open':
      return 'Claims are open';
    case 'phase_open':
      return beat.phase === 'CALL' ? 'Liar or not?' : `Hand ${beat.hand ?? ''}: declare`;
    case 'reveal_start':
      return `Hand ${beat.hand ?? ''} revealed`;
    case 'stamps': {
      if (!beat.lied || you === null) return null;
      const theirs = beat.lied[other(you)] ? `${them} bluffed` : `${them} told the truth`;
      const yours = beat.lied[you] ? 'you bluffed' : 'you told the truth';
      return `${theirs}, ${yours}`;
    }
    case 'stake_transfer':
      if (!beat.amount) return 'Draw: no chips move';
      return mine(beat.to) ? `You win the hand: +${beat.amount}` : `${them} wins the hand: +${beat.amount}`;
    case 'call_verdict': {
      const amount = beat.amount ?? 0;
      if (mine(beat.seat)) return beat.right ? `Liar! Right call: +${amount}` : `Liar! Wrong call: -${amount}`;
      return beat.right ? `Liar! ${them} caught your bluff: -${amount}` : `Liar! ${them} called wrong: +${amount}`;
    }
    case 'table_finished':
      return 'Table over';
    case 'table_cancelled':
      return 'Table cancelled';
    default:
      return null;
  }
}
