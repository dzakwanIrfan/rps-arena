import { describe, expect, it } from 'vitest';
import type { TableHand, TableSeat, TableView } from '../ags/liarsTable';
import { DEFAULT_DURATIONS as D, INSTANT_DURATIONS } from '../lib/motion';
import { beatsBetween, beatText, type TableBeat } from './tableBeats';

const seat = (patch: Partial<TableSeat> = {}): TableSeat => ({
  userId: 'u',
  seated: true,
  chips: 20,
  declared: null,
  hasDeclared: false,
  locked: false,
  lockedMove: null,
  actedCall: false,
  ...patch,
});

const view = (patch: Partial<TableView> = {}): TableView => ({
  sessionId: 's1',
  status: 'ACTIVE',
  houseRule: 'NONE',
  bannedMove: null,
  hand: 1,
  phase: 'DECLARE',
  phaseDeadline: null,
  yourSeat: 0,
  seats: [seat({ userId: 'me' }), seat({ userId: 'them' })],
  hands: [],
  buyIn: 20,
  handsTotal: 5,
  ...patch,
});

// The hand from docs/ui-ux-overhaul/03-liars-table-choreography.md section 4: 24 to 16 before; you say and play
// rock; they say paper and play scissors; both call. playHand gives 36 to 4.
const handThree: TableHand = {
  number: 3,
  winner: 0,
  chipsAfter: [36, 4],
  seats: [
    { declared: 'rock', locked: 'rock', called: true, lied: false },
    { declared: 'paper', locked: 'scissors', called: true, lied: true },
  ],
};
const earlier = (n: number, chipsAfter: [number, number]): TableHand => ({
  number: n,
  winner: null,
  chipsAfter,
  seats: [
    { declared: 'rock', locked: 'rock', called: false, lied: false },
    { declared: 'rock', locked: 'rock', called: false, lied: false },
  ],
});

const kinds = (beats: TableBeat[]) => beats.map((b) => b.kind);

describe('beatsBetween', () => {
  it('shows a first view or another table without beats', () => {
    expect(beatsBetween(null, view(), D)).toEqual([]);
    expect(beatsBetween(view({ sessionId: 'old' }), view({ hand: 3 }), D)).toEqual([]);
  });

  it('gives no beats for the same view twice', () => {
    const v = view({ phase: 'LOCK', hand: 2 });
    expect(beatsBetween(v, { ...v }, D)).toEqual([]);
  });

  it('tells who acted, never what, and whose action it was', () => {
    const before = view();
    const after = view({ seats: [seat({ userId: 'me', hasDeclared: true, declared: 'rock' }), seat({ userId: 'them', hasDeclared: true })] });
    const beats = beatsBetween(before, after, D);
    expect(beats.map((b) => [b.kind, b.seat])).toEqual([
      ['you_acted', 0],
      ['opponent_ready', 1],
    ]);
    expect(beats.every((b) => !b.blocking)).toBe(true);
  });

  it('opens the claims when DECLARE moves to LOCK, and the call phase after LOCK', () => {
    expect(kinds(beatsBetween(view(), view({ phase: 'LOCK' }), D))).toEqual(['claims_open']);
    expect(kinds(beatsBetween(view({ phase: 'LOCK' }), view({ phase: 'CALL' }), D))).toEqual(['phase_open']);
    // A poll that missed LOCK entirely still shows both openings, in order.
    expect(kinds(beatsBetween(view(), view({ phase: 'CALL' }), D))).toEqual(['claims_open', 'phase_open']);
  });

  it('replays the reveal of the documented hand step by step', () => {
    const before = view({ hand: 3, phase: 'CALL', hands: [earlier(1, [20, 20]), earlier(2, [24, 16])], seats: [seat({ chips: 24 }), seat({ chips: 16 })] });
    const after = view({ hand: 4, phase: 'DECLARE', hands: [...before.hands, handThree], seats: [seat({ chips: 36 }), seat({ chips: 4 })] });
    const beats = beatsBetween(before, after, D);
    expect(kinds(beats)).toEqual(['reveal_start', 'cards_flip', 'stamps', 'stake_transfer', 'call_verdict', 'call_verdict', 'hand_settled', 'phase_open']);
    expect(beats.map((b) => b.snapshot.chips)).toEqual([
      [24, 16],
      [24, 16],
      [24, 16],
      [28, 12],
      [32, 8],
      [36, 4],
      [36, 4],
      [36, 4],
    ]);
    const [, , , stake, yours, theirs] = beats;
    expect(stake).toMatchObject({ from: 1, to: 0, amount: 4 });
    expect(yours).toMatchObject({ seat: 0, right: true, from: 1, amount: 4 });
    expect(theirs).toMatchObject({ seat: 1, right: false, from: 1, amount: 4 });
    expect(beats.every((b) => b.blocking)).toBe(true);
    // The whole reveal stays inside the 4 s budget before the next hand's banner.
    const reveal = beats.slice(0, -1).reduce((ms, b) => ms + b.ms, 0);
    expect(reveal).toBeLessThanOrEqual(4_000);
  });

  it('shows a draw without chips moving and skips calls nobody made', () => {
    const before = view({ phase: 'CALL' });
    const after = view({ hand: 2, hands: [earlier(1, [20, 20])] });
    const beats = beatsBetween(before, after, D);
    expect(kinds(beats)).toEqual(['reveal_start', 'cards_flip', 'stamps', 'stake_transfer', 'hand_settled', 'phase_open']);
    expect(beats[3]).toMatchObject({ amount: 0 });
    expect(beats[3]?.from).toBeUndefined();
  });

  it('doubles the stake under DOUBLE_STAKES', () => {
    const hand: TableHand = { ...handThree, number: 1, chipsAfter: [28, 12], seats: handThree.seats.map((s) => ({ ...s, called: false })) };
    const beats = beatsBetween(view({ houseRule: 'DOUBLE_STAKES', phase: 'CALL' }), view({ houseRule: 'DOUBLE_STAKES', hand: 2, hands: [hand] }), D);
    expect(beats.find((b) => b.kind === 'stake_transfer')).toMatchObject({ amount: 8, snapshot: { chips: [28, 12] } });
  });

  it('settles older hands without a show when the screen fell two hands behind', () => {
    const before = view({ hand: 2, phase: 'LOCK', hands: [earlier(1, [20, 20])] });
    const after = view({ hand: 4, hands: [earlier(1, [20, 20]), earlier(2, [20, 20]), { ...handThree, chipsAfter: [32, 8], seats: handThree.seats.map((s, i) => ({ ...s, called: i === 0 })) }] });
    const hand3 = { ...after.hands[2]!, number: 3 };
    after.hands[2] = hand3;
    // Hand 3 replays from hand 2's 20 to 20: stake 4, your right call 4, so 28 to 12, not the referee's 32 to 8.
    const beats = beatsBetween(before, after, D);
    expect(beats[0]).toMatchObject({ kind: 'hand_settled', hand: 2, ms: 0 });
    expect(beats.find((b) => b.kind === 'hand_settled' && b.hand === 3)).toMatchObject({ mismatch: true, snapshot: { chips: [32, 8] } });
  });

  it('starts the table, then finishes or cancels it', () => {
    const waiting = view({ status: 'WAITING', seats: [seat({ seated: true }), seat({ seated: false })] });
    expect(kinds(beatsBetween(waiting, view(), D))).toEqual(['seat_taken', 'phase_open']);
    expect(kinds(beatsBetween(waiting, view({ status: 'CANCELLED', seats: waiting.seats }), D))).toEqual(['table_cancelled']);
    const last = view({ hand: 5, phase: 'CALL', hands: [1, 2, 3, 4].map((n) => earlier(n, [20, 20])) });
    const done = view({ status: 'FINISHED', hand: 5, phase: 'DONE', hands: [...last.hands, earlier(5, [20, 20])] });
    expect(kinds(beatsBetween(last, done, D))).toEqual(['reveal_start', 'cards_flip', 'stamps', 'stake_transfer', 'hand_settled', 'table_finished']);
  });

  it('keeps the order and drops the time in instant mode', () => {
    const before = view({ phase: 'CALL' });
    const after = view({ hand: 2, hands: [earlier(1, [20, 20])] });
    const beats = beatsBetween(before, after, INSTANT_DURATIONS);
    expect(kinds(beats)).toEqual(kinds(beatsBetween(before, after, D)));
    expect(beats.every((b) => b.ms === 0)).toBe(true);
  });
});

describe('beat details for the board', () => {
  const before = view({ hand: 3, phase: 'CALL', hands: [earlier(1, [20, 20]), earlier(2, [24, 16])], seats: [seat({ chips: 24 }), seat({ chips: 16 })] });
  const after = view({ hand: 4, phase: 'DECLARE', hands: [...before.hands, handThree], seats: [seat({ chips: 36 }), seat({ chips: 4 })] });
  const beats = beatsBetween(before, after, D);

  it('stamps who lied and shakes only on the first call verdict of the hand', () => {
    expect(beats.find((b) => b.kind === 'stamps')?.lied).toEqual([false, true]);
    expect(beats.filter((b) => b.kind === 'call_verdict').map((b) => Boolean(b.shake))).toEqual([true, false]);
  });

  it('words each beat from your side, with the amounts that really moved', () => {
    const text = beats.map((b) => beatText(b, 0, 'RPS Tester 2'));
    expect(text).toEqual([
      'Hand 3 revealed',
      null,
      'RPS Tester 2 bluffed, you told the truth',
      'You win the hand: +4',
      'Liar! Right call: +4',
      'Liar! RPS Tester 2 called wrong: +4',
      null,
      'Hand 4: declare',
    ]);
    // The other seat hears the mirror image.
    expect(beatText(beats[4]!, 1, 'RPS Tester 1')).toBe('Liar! RPS Tester 1 caught your bluff: -4');
  });

  it('never names a move before the cards are up', () => {
    const lockPhase = beatsBetween(view(), view({ phase: 'LOCK', seats: [seat({ declared: 'rock', hasDeclared: true }), seat({ declared: 'paper', hasDeclared: true })] }), D);
    for (const b of lockPhase) expect(beatText(b, 0, 'Them') ?? '').not.toMatch(/rock|paper|scissors/);
  });
});

describe('reduced motion', () => {
  it('holds each speaking beat for the hold when nothing moves, and stays instant in instant mode', () => {
    const before = view({ phase: 'CALL' });
    const after = view({ hand: 2, hands: [earlier(1, [20, 20])] });
    const reduced = beatsBetween(before, after, { ...INSTANT_DURATIONS, hold: 300 });
    expect(reduced.map((b) => [b.kind, b.ms])).toEqual([
      ['reveal_start', 300],
      ['cards_flip', 0],
      ['stamps', 300],
      ['stake_transfer', 300],
      ['hand_settled', 0],
      ['phase_open', 300],
    ]);
    expect(beatsBetween(before, after, INSTANT_DURATIONS).every((b) => b.ms === 0)).toBe(true);
  });
});
