import { describe, expect, it } from 'vitest';
import { REVEAL_DEMO, TABLE_FIXTURES } from '../../dev/tableFixtures';
import { DEFAULT_DURATIONS } from '../../lib/motion';
import { beatsBetween } from '../../table/tableBeats';
import { KOMA_MS } from './clash3d';
import {
  chipPoses,
  chipsFlying,
  chipSlot,
  flightStagger,
  FLIGHT_MS,
  flipAngle,
  incenseState,
  tableShot,
  tableSpotlight,
  TABLE_TOP,
  TRAY,
  tribunalLevel,
} from './table3d';

const near = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe('Liar\'s Table in 3D (docs/threejs-immersion/03 section 8)', () => {
  it('keeps one instance per chip, in piles of five on each tray', () => {
    const poses = chipPoses({ you: 24, them: 16 }, null, 0, 60);
    expect(poses).toHaveLength(40);
    expect(chipSlot('you', 4).y).toBeGreaterThan(chipSlot('you', 0).y);
    expect(chipSlot('you', 5).y).toBe(chipSlot('you', 0).y);
    expect(near(chipSlot('you', 0), TRAY.you)).toBeLessThan(1);
    expect(near(chipSlot('them', 0), TRAY.them)).toBeLessThan(1);
    expect(Math.min(...poses.map((p) => p.y))).toBeGreaterThan(TABLE_TOP);
  });

  it('flies exactly the amount paid, one chip per stagger, and lands them on the receiver', () => {
    const transfer = { from: 'them' as const, amount: 4, ms: 480 };
    const start = chipPoses({ you: 28, them: 12 }, transfer, 0, 60);
    expect(start).toHaveLength(40);
    // At the start of the beat the four chips still sit on the payer's tray.
    expect(start.slice(-4).every((p) => near(p, TRAY.them) < 12)).toBe(true);
    const end = chipPoses({ you: 28, them: 12 }, transfer, 2000, 60);
    const rest = chipPoses({ you: 28, them: 12 }, null, 0, 60);
    expect(new Set(end.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`))).toEqual(new Set(rest.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`)));
    // Mid-flight a chip is above both trays (the arc).
    const mid = chipPoses({ you: 28, them: 12 }, transfer, KOMA_MS * 1.5, 60);
    expect(Math.max(...mid.map((p) => p.y))).toBeGreaterThan(TABLE_TOP + 4);
    expect(chipsFlying(transfer, 0, 60)).toBe(true);
    expect(chipsFlying(transfer, 3 * 60 + FLIGHT_MS, 60)).toBe(false);
  });

  it('squeezes the stagger so the last chip lands inside the beat; nothing flies with ms 0 or amount 0', () => {
    expect(flightStagger(4, 480, 60)).toBe(60);
    expect(flightStagger(8, 480, 60) * 7 + FLIGHT_MS).toBeLessThanOrEqual(480 + 1e-6);
    expect(chipsFlying({ from: 'you', amount: 4, ms: 0 }, 0, 60)).toBe(false);
    expect(chipsFlying({ from: 'you', amount: 0, ms: 480 }, 0, 60)).toBe(false);
    expect(chipPoses({ you: 20, them: 20 }, { from: 'you', amount: 0, ms: 480 }, 0, 60)).toHaveLength(40);
  });

  it('follows the documented reveal step by step: 24/16, 28/12, 32/8, 36/4', () => {
    const beats = beatsBetween(REVEAL_DEMO.before, REVEAL_DEMO.after, DEFAULT_DURATIONS);
    const money = beats.filter((b) => b.kind === 'stake_transfer' || b.kind === 'call_verdict');
    expect(money.map((b) => b.snapshot.chips)).toEqual([
      [28, 12],
      [32, 8],
      [36, 4],
    ]);
    expect(money.map((b) => b.amount)).toEqual([4, 4, 4]);
    expect(money.map((b) => tableShot(b, REVEAL_DEMO.after, 0))).toEqual(['table_stake', 'table_tribunal_them', 'table_tribunal_you']);
    expect(beats.filter((b) => b.shake)).toHaveLength(1);
    expect(tableShot(beats.find((b) => b.kind === 'reveal_start')!, REVEAL_DEMO.after, 0)).toBe('table_reveal');
    expect(tableShot(beats.find((b) => b.kind === 'hand_settled')!, REVEAL_DEMO.after, 0)).toBe('table_settle');
  });

  it('turns a lock over in four koma steps, theirs 60 ms after yours, and jumps with ms 0', () => {
    expect(flipAngle(0, 0, 320)).toBeCloseTo((Math.PI * 3) / 4);
    expect(flipAngle(3 * KOMA_MS, 0, 320)).toBe(0);
    expect(flipAngle(30, 60, 320)).toBe(Math.PI);
    expect(flipAngle(0, 60, 0)).toBe(0);
  });

  it('steps the tribunal palette 0 -> 3 in 60 ms steps and back, at once with reduced motion', () => {
    expect([0, 59, 60, 120, 400].map((t) => tribunalLevel(0, 3, t, 60))).toEqual([1, 1, 2, 3, 3]);
    expect([0, 60, 120].map((t) => tribunalLevel(3, 0, t, 60))).toEqual([2, 1, 0]);
    expect(tribunalLevel(0, 3, 0, 0)).toBe(3);
  });

  it('burns the senko down in ten steps, with the ember urgent in the last ten seconds', () => {
    const at = (left: number) => incenseState(1_000_000, 1_000_000 - left, 30_000)!;
    expect(at(30_000).length).toBeCloseTo(14);
    expect(at(14_000).length).toBeCloseTo(7);
    expect(at(14_000).urgent).toBe(false);
    expect(at(10_000).urgent).toBe(true);
    expect(at(0).length).toBe(0);
    // The next redraw is at the next step (12 s left) or the urgent mark, never sooner.
    expect(at(14_000).nextChangeMs).toBe(2_000);
    expect(at(11_000).nextChangeMs).toBe(1_000);
    expect(at(0).nextChangeMs).toBeNull();
    expect(incenseState(null, 0, 30_000)).toBeNull();
  });

  it('lights whoever still owes the phase an action, and nobody during a blocking beat', () => {
    const lock = TABLE_FIXTURES.Lock!.view!;
    expect(tableSpotlight(lock, false)).toBe('you');
    expect(tableSpotlight(lock, true)).toBe('none');
    const declared = { ...lock, phase: 'DECLARE' as const, seats: [{ ...lock.seats[0]!, hasDeclared: true }, { ...lock.seats[1]!, hasDeclared: false, declared: null }] };
    expect(tableSpotlight(declared, false)).toBe('them');
    expect(tableShot(null, TABLE_FIXTURES.Call!.view, 0)).toBe('table_call');
    expect(tableShot(null, TABLE_FIXTURES.Finished!.view, 0)).toBe('table_finished');
  });
});
