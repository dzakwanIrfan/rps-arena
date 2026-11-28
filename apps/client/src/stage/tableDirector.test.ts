import { describe, expect, it } from 'vitest';
import type { TableView } from '../ags/liarsTable';
import { createSequencer } from '../components/game/sequencer';
import { REVEAL_DEMO, TABLE_FIXTURES } from '../dev/tableFixtures';
import { DEFAULT_DURATIONS } from '../lib/motion';
import { beatsBetween, type TableBeat, type TableSnapshot } from '../table/tableBeats';
import type { ShotName } from './camera/shots';
import type { TableStage3D } from './choreo/table3d';
import type { StageImpulse } from './director';
import { createTableDirector } from './tableDirector';

const snap = (view: TableView): TableSnapshot => ({ view, chips: [view.seats[0]!.chips, view.seats[1]!.chips] });

function harness(initial: TableView | null, opts: { reduced?: boolean; settled?: boolean } = {}) {
  const log: { show: ('table' | null)[]; shots: [ShotName, number, number][]; table: (TableStage3D | null)[]; impulses: StageImpulse[] } = { show: [], shots: [], table: [], impulses: [] };
  let active = true;
  let store = { view: initial, settled: opts.settled ?? false };
  const activeL = new Set<() => void>();
  const storeL = new Set<() => void>();
  // A hand-driven queue: run() plays the next beat now.
  const pending: (() => void)[] = [];
  const seq = createSequencer<TableSnapshot | null, TableBeat>(initial ? snap(initial) : null, { schedule: (run) => (pending.push(run), () => undefined) });
  let now = 1_000_000;
  const timers: { at: number; run: () => void }[] = [];
  const doc = new Map<string, (e: Event) => void>();
  const d = opts.reduced ? { beat: 0, banner: 0, stagger: 0, shake: 0 } : { beat: 240, banner: 900, stagger: 60, shake: 240 };
  const director = createTableDirector({
    stage: { show: (v) => log.show.push(v), setShot: (n, ms, lean) => log.shots.push([n, ms, lean ?? 0]), setTable: (s) => log.table.push(s), impulse: (i) => log.impulses.push(i) },
    active: { get: () => active, subscribe: (l) => (activeL.add(l), () => activeL.delete(l)) },
    table: { get: () => store, subscribe: (l) => (storeL.add(l), () => storeL.delete(l)) },
    sequencer: { get: seq.getState, subscribe: seq.subscribe },
    ms: () => d,
    now: () => now,
    timer: {
      set: (run, ms) => {
        const t = { at: now + ms, run };
        timers.push(t);
        return () => timers.splice(timers.indexOf(t), 1);
      },
    },
    doc: { addEventListener: (t, fn) => doc.set(t, fn), removeEventListener: (t) => doc.delete(t) },
  });
  return {
    log,
    seq,
    last: () => log.table.at(-1)!,
    setStore(patch: Partial<typeof store>) {
      store = { ...store, ...patch };
      for (const l of storeL) l();
    },
    setActive(v: boolean) {
      active = v;
      for (const l of activeL) l();
    },
    next() {
      pending.shift()?.();
    },
    advance(ms: number) {
      now += ms;
      for (const t of [...timers].filter((t) => t.at <= now)) t.run();
    },
    fire(type: string, action: string | null, related: string | null = null, pointerType = 'mouse') {
      const el = (a: string | null) => (a ? { closest: () => ({ getAttribute: () => a }) } : null);
      doc.get(type)!({ type, target: el(action), relatedTarget: el(related), pointerType } as unknown as Event);
    },
    timers,
    stop: director.stop,
  };
}

const reveal = (h: ReturnType<typeof harness>, d = DEFAULT_DURATIONS) => {
  h.setStore({ view: REVEAL_DEMO.after });
  h.seq.push(beatsBetween(REVEAL_DEMO.before, REVEAL_DEMO.after, d), snap(REVEAL_DEMO.after));
};

describe('table stage director (docs/threejs-immersion/02 sections 6.2 and 7)', () => {
  it('opens the table on the establishing shot with a cut', () => {
    const h = harness(TABLE_FIXTURES.Lock!.view);
    expect(h.log.show).toEqual(['table']);
    expect(h.log.shots[0]).toEqual(['table_establish', 0, 0]);
    expect(h.last()).toMatchObject({ spotlight: 'you', chips: { you: 24, them: 16 } });
  });

  it('never hands the stage their lock before the reveal; their claim only once the referee sent it', () => {
    const h = harness(TABLE_FIXTURES.Call!.view);
    const them = h.last().cards.them!;
    expect(them.lock).toEqual({ move: null, state: 'down' });
    expect(them.claim).toMatchObject({ move: 'paper', state: 'up' });
    const declare = harness(TABLE_FIXTURES.Declare!.view);
    expect(declare.last().cards.them!.claim).toEqual({ move: null, state: 'down' });
    // Your own lock is yours to see.
    expect(h.last().cards.you!.lock).toEqual({ move: 'paper', state: 'up' });
  });

  it('plays the documented reveal: whip overhead, 4 chips per payment, the tribunal on the accused, one jolt', () => {
    const h = harness(REVEAL_DEMO.before);
    reveal(h);
    const seen: { shot: string; chips: string; transfer: number | null; tribunal: string | null }[] = [];
    for (let i = 0; i < 12 && h.seq.getState().playing; i++) {
      const t = h.last();
      seen.push({ shot: h.log.shots.at(-1)![0], chips: `${t.chips.you}/${t.chips.them}`, transfer: t.transfer?.amount ?? null, tribunal: t.tribunal });
      h.next();
    }
    const shots = [...new Set(seen.map((s) => s.shot))];
    expect(shots).toEqual(['table_reveal', 'table_stake', 'table_tribunal_them', 'table_tribunal_you', 'table_settle', 'table_pov']);
    expect(seen.filter((s) => s.transfer).map((s) => s.chips)).toEqual(['28/12', '32/8', '36/4']);
    expect(seen.filter((s) => s.transfer).every((s) => s.transfer === 4)).toBe(true);
    expect(seen.filter((s) => s.tribunal).map((s) => s.tribunal)).toEqual(['them', 'you']);
    expect(h.log.impulses).toEqual([{ punchDegrees: 0, holdMs: 0, backMs: 0, trauma: 0.5, shakeMs: 240 }]);
    // The opponent's lock shows its move during the reveal only (the referee sent it with the hand).
    expect(h.log.table.some((t) => t?.cards.them?.lock.move === 'scissors')).toBe(true);
  });

  it('cuts to where the table is on a Skip', () => {
    const h = harness(REVEAL_DEMO.before);
    reveal(h);
    h.seq.skip();
    expect(h.log.shots.at(-1)).toEqual(['table_pov', 0, 0]);
    expect(h.last()).toMatchObject({ transfer: null, tribunal: null, chips: { you: 36, them: 4 } });
  });

  it('with reduced motion moves nothing: cuts, no flight, no jolt', () => {
    const h = harness(REVEAL_DEMO.before, { reduced: true });
    reveal(h, { ...DEFAULT_DURATIONS, beat: 0, flip: 0, travel: 0, banner: 0, stagger: 0, shake: 0, hold: 300 });
    for (let i = 0; i < 12 && h.seq.getState().playing; i++) h.next();
    expect(h.log.shots.slice(1).every(([, ms]) => ms === 0)).toBe(true);
    expect(h.log.table.every((t) => !t?.transfer || t.transfer.ms === 0)).toBe(true);
    expect(h.log.impulses).toHaveLength(0);
  });

  it('burns the senko from the store clock, redrawing only at each step', () => {
    const view = { ...TABLE_FIXTURES.Lock!.view!, phaseDeadline: 1_000_000 + 14_000 };
    const h = harness(view);
    expect(h.last().incense).toMatchObject({ urgent: false });
    expect(h.timers).toHaveLength(1);
    const before = h.log.table.length;
    h.advance(1_999);
    expect(h.log.table.length).toBe(before);
    h.advance(1);
    expect(h.log.table.length).toBe(before + 1);
    h.advance(2_000);
    expect(h.last().incense).toMatchObject({ urgent: true });
    expect(h.timers).toHaveLength(1);
  });

  it('dims the room in the call phase and lights their claim while "Call the bluff" has the pointer or focus', () => {
    const h = harness(TABLE_FIXTURES.Call!.view);
    expect(h.last()).toMatchObject({ dim: true, rim: false });
    h.fire('pointerover', 'call', null, 'touch');
    expect(h.last().rim).toBe(false);
    h.fire('focusin', 'call');
    expect(h.last().rim).toBe(true);
    expect(h.log.shots.at(-1)![2]).toBeGreaterThan(0);
    h.fire('focusout', 'call', 'pass');
    expect(h.last().rim).toBe(false);
  });

  it('lands a coin only once the payout was reported', () => {
    const h = harness(TABLE_FIXTURES.Finished!.view);
    expect(h.last()).toMatchObject({ outcome: 'win', coin: false });
    h.setStore({ settled: true });
    expect(h.last()).toMatchObject({ outcome: 'win', coin: true });
    expect(h.log.shots.at(-1)![0]).toBe('table_finished');
  });

  it('hides the stage when the Arena leaves the table, and on stop', () => {
    const h = harness(TABLE_FIXTURES.Lock!.view);
    h.setActive(false);
    expect(h.log.show.at(-1)).toBeNull();
    expect(h.log.table.at(-1)).toBeNull();
    h.setActive(true);
    expect(h.log.shots.at(-1)).toEqual(['table_establish', 0, 0]);
    h.stop();
    expect(h.log.show.at(-1)).toBeNull();
  });
});
