import { describe, expect, it } from 'vitest';
import { parseTableView, type TableSeat, type TableView } from '../ags/liarsTable';
import { LIARS_TABLE } from '@rps-arena/shared/liars';
import { handLine, houseRuleText, newerView, seatStatus, tableHeadline, tableHint, tableRules, tableStep, type TableStep } from './tableMachine';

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
  sessionId: 's-1',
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

describe('parseTableView', () => {
  it('reads the grpc-gateway JSON, including int64 as a string and zero values', () => {
    const parsed = parseTableView({
      sessionId: 's-1',
      status: 'ACTIVE',
      houseRule: 'BANNED_MOVE',
      bannedMove: 'rock',
      hand: 2,
      phase: 'LOCK',
      phaseDeadlineMs: '1764200000000',
      yourSeat: 1,
      seats: [
        { userId: 'a', seated: true, chips: 16, declared: 'paper', locked: true, lockedMove: '', actedCall: false, hasDeclared: true },
        { userId: 'b', seated: true, chips: 24, declared: 'scissors', locked: false, lockedMove: '', actedCall: false, hasDeclared: true },
      ],
      hands: [{ number: 1, seats: [{ declared: 'rock', locked: 'rock', called: false, lied: false }, { declared: 'paper', locked: 'paper', called: true, lied: false }], winner: 1, chipsAfter: [16, 24] }],
      buyIn: 20,
      handsTotal: 5,
    });
    expect(parsed.phaseDeadline).toBe(1764200000000);
    expect(parsed.yourSeat).toBe(1);
    expect(parsed.bannedMove).toBe('rock');
    expect(parsed.seats[0]?.lockedMove).toBeNull();
    expect(parsed.hands[0]?.winner).toBe(1);
  });

  it('maps a draw (-1), an unknown rule, and a missing deadline safely', () => {
    const parsed = parseTableView({ sessionId: 's', status: 'FINISHED', houseRule: 'MYSTERY', phase: 'DONE', phaseDeadlineMs: '0', yourSeat: -1, hands: [{ number: 1, winner: -1, seats: [], chipsAfter: [] }] });
    expect(parsed.houseRule).toBe('NONE');
    expect(parsed.phaseDeadline).toBeNull();
    expect(parsed.yourSeat).toBeNull();
    expect(parsed.hands[0]?.winner).toBeNull();
  });

  it('refuses an answer that is not a table', () => {
    expect(() => parseTableView({ code: 5, message: 'not found' })).toThrow();
  });
});

describe('tableStep', () => {
  it('asks to sit until this player is seated, then waits for the other seat', () => {
    expect(tableStep(null)).toEqual({ kind: 'sit' });
    expect(tableStep(view({ status: 'WAITING', seats: [seat({ seated: false }), seat()] }))).toEqual({ kind: 'sit' });
    expect(tableStep(view({ status: 'WAITING', seats: [seat(), seat({ seated: false })] }))).toEqual({ kind: 'wait_for_opponent' });
  });

  it('walks declare, lock, and call for this seat', () => {
    expect(tableStep(view())).toEqual({ kind: 'declare' });
    expect(tableStep(view({ seats: [seat({ hasDeclared: true, declared: 'rock' }), seat()] }))).toEqual({ kind: 'declared', move: 'rock' });
    expect(tableStep(view({ phase: 'LOCK', seats: [seat(), seat({ declared: 'paper' })] }))).toEqual({ kind: 'lock', theirs: 'paper' });
    expect(tableStep(view({ phase: 'LOCK', seats: [seat({ locked: true, lockedMove: 'scissors' }), seat()] }))).toEqual({ kind: 'locked', move: 'scissors' });
    expect(tableStep(view({ phase: 'CALL', seats: [seat(), seat({ declared: 'paper' })] }))).toEqual({ kind: 'call', theirs: 'paper' });
    expect(tableStep(view({ phase: 'CALL', seats: [seat({ actedCall: true }), seat()] }))).toEqual({ kind: 'called' });
  });

  it('reads the result from chips, from this seat', () => {
    const done = view({ status: 'FINISHED', phase: 'DONE', yourSeat: 1, seats: [seat({ chips: 12 }), seat({ chips: 28 })] });
    expect(tableStep(done)).toEqual({ kind: 'finished', outcome: 'win', mine: 28, theirs: 12 });
    expect(tableStep({ ...done, yourSeat: 0 })).toMatchObject({ outcome: 'lose' });
    expect(tableStep(view({ status: 'FINISHED', seats: [seat(), seat()] }))).toMatchObject({ outcome: 'draw' });
  });

  it('tells a cancelled table and a stranger apart', () => {
    expect(tableStep(view({ status: 'CANCELLED', seats: [seat(), seat({ seated: false })] }))).toEqual({ kind: 'cancelled', wasSeated: true });
    expect(tableStep(view({ yourSeat: null }))).toEqual({ kind: 'not_a_player' });
  });
});

describe('newerView', () => {
  it('keeps the newer view when an old poll lands after an action', () => {
    const before = view();
    const after = view({ seats: [seat({ hasDeclared: true, declared: 'rock' }), seat()] });
    expect(newerView(after, before)).toBe(after);
    expect(newerView(before, after)).toBe(after);
    const nextPhase = view({ phase: 'LOCK' });
    expect(newerView(nextPhase, after)).toBe(nextPhase);
    const nextHand = view({ hand: 2, hands: [{ number: 1, seats: [], winner: null, chipsAfter: [20, 20] }] });
    expect(newerView(nextHand, nextPhase)).toBe(nextHand);
    expect(newerView(view({ status: 'FINISHED' }), nextHand)).toMatchObject({ status: 'FINISHED' });
  });

  it('replaces a view of another table, and takes an equal one', () => {
    const other = view({ sessionId: 's-2' });
    expect(newerView(view({ hand: 4 }), other)).toBe(other);
    const same = view();
    expect(newerView(view(), same)).toBe(same);
  });
});

describe('copy', () => {
  it('never names a move in the headline', () => {
    const v = view({ phase: 'LOCK', seats: [seat(), seat({ declared: 'paper' })] });
    const line = tableHeadline(tableStep(v), v);
    expect(line).toBe('Hand 1 of 5: lock your real move');
    expect(line).not.toMatch(/rock|paper|scissors/);
  });

  it('names the banned move in the house rule', () => {
    expect(houseRuleText(view({ houseRule: 'BANNED_MOVE', bannedMove: 'scissors' }))).toBe('Banned move: scissors');
    expect(houseRuleText(view({ houseRule: 'DOUBLE_STAKES' }))).toBe('Double stakes: 8 chips a hand');
    expect(houseRuleText(null)).toBe('Shown when you sit');
  });

  it('describes a revealed hand from this seat', () => {
    const hand = { number: 2, winner: 1 as const, chipsAfter: [12, 28], seats: [{ declared: 'rock' as const, locked: 'scissors' as const, called: false, lied: true }, { declared: 'paper' as const, locked: 'rock' as const, called: true, lied: true }] };
    expect(handLine(hand, 1)).toEqual({
      title: 'Hand 2: you won',
      detail: 'You said paper, played rock (bluff). They said rock, played scissors (bluff). You called: right.',
      chips: '28 to 12',
    });
  });
});

describe('tableHint and tableRules', () => {
  const STEPS: TableStep[] = [
    { kind: 'sit' },
    { kind: 'wait_for_opponent' },
    { kind: 'declare' },
    { kind: 'declared', move: 'rock' },
    { kind: 'lock', theirs: 'paper' },
    { kind: 'locked', move: 'rock' },
    { kind: 'call', theirs: 'paper' },
    { kind: 'called' },
    { kind: 'finished', outcome: 'win', mine: 24, theirs: 16 },
    { kind: 'cancelled', wasSeated: true },
    { kind: 'cancelled', wasSeated: false },
    { kind: 'not_a_player' },
  ];

  it('keeps the hint to one short line with no numbers and no developer words', () => {
    for (const step of STEPS) {
      const hint = tableHint(step);
      expect(hint).not.toMatch(/\d|referee|AMS|Lobby|HTTP|session ID/i);
      expect(hint.length).toBeLessThanOrEqual(60);
    }
  });

  it('spells out the real numbers and the active house rule in the rules', () => {
    expect(tableRules({ kind: 'sit' }, null)).toContain(`${LIARS_TABLE.buyIn} RPSC`);
    const call = tableRules({ kind: 'call', theirs: 'paper' }, { ...view(), houseRule: 'DOUBLE_STAKES' });
    expect(call).toContain(`pay you ${LIARS_TABLE.callPenalty} chips`);
    expect(call).toContain('takes 8 chips');
    expect(call).toContain('Double stakes');
    expect(tableRules({ kind: 'lock', theirs: null }, view())).not.toContain('Double stakes');
  });
});

describe('seatStatus', () => {
  it('puts the spotlight on you while you still owe the phase an action', () => {
    const v = view();
    expect(seatStatus(v, 0)).toEqual({ state: 'acting', label: 'Your move', spotlight: true });
    expect(seatStatus(v, 1)).toEqual({ state: 'acting', label: 'Thinking', spotlight: false });
  });

  it('moves it to the opponent once you acted, and drops it when both did', () => {
    const youDeclared = view({ seats: [seat({ userId: 'me', hasDeclared: true, declared: 'rock' }), seat({ userId: 'them' })] });
    expect(seatStatus(youDeclared, 0)).toMatchObject({ state: 'ready', label: 'Ready', spotlight: false });
    expect(seatStatus(youDeclared, 1)).toMatchObject({ state: 'acting', label: 'Thinking', spotlight: true });
    const both = view({ phase: 'LOCK', seats: [seat({ userId: 'me', locked: true }), seat({ userId: 'them', locked: true })] });
    expect([seatStatus(both, 0).spotlight, seatStatus(both, 1).spotlight]).toEqual([false, false]);
  });

  it('shows who sat while waiting, and nothing once the table is over', () => {
    const waiting = view({ status: 'WAITING', seats: [seat({ userId: 'me' }), seat({ userId: 'them', seated: false })] });
    expect(seatStatus(waiting, 0)).toMatchObject({ state: 'ready', label: 'Seated' });
    expect(seatStatus(waiting, 1)).toMatchObject({ state: 'absent', label: 'Not seated', spotlight: true });
    expect(seatStatus(null, 0)).toMatchObject({ state: 'absent' });
    expect(seatStatus(view({ status: 'FINISHED', phase: 'DONE' }), 0)).toMatchObject({ state: 'idle', spotlight: false });
  });
});
