import type { Move } from '@rps-arena/shared/types';
import { describe, expect, it } from 'vitest';
import { createStageDirector, type DuelStage, type StageMatchView } from './director';
import type { ShotName } from './camera/shots';

function harness(initial: Partial<StageMatchView> = {}, beat = 240) {
  let view: StageMatchView = { phase: 'in_session', key: 's1#1', myMove: null, opponentMoved: false, ...initial };
  const listeners = new Set<() => void>();
  const log: { show: ('duel' | null)[]; shots: [ShotName, number][]; duel: DuelStage[] } = { show: [], shots: [], duel: [] };
  const docListeners = new Map<string, (e: Event) => void>();
  const director = createStageDirector({
    stage: { show: (v) => log.show.push(v), setShot: (n, ms) => log.shots.push([n, ms]), setDuel: (d) => log.duel.push(d) },
    match: { get: () => view, subscribe: (l) => (listeners.add(l), () => listeners.delete(l)) },
    loadout: { get: () => ({ rock: 'skin-rock-gold' }), subscribe: () => () => undefined },
    beatMs: () => beat,
    doc: { addEventListener: (t, fn) => docListeners.set(t, fn), removeEventListener: (t) => docListeners.delete(t) },
  });
  const set = (patch: Partial<StageMatchView>) => {
    view = { ...view, ...patch };
    for (const l of listeners) l();
  };
  const fire = (type: string, move: Move | null, related: Move | null = null, pointerType = 'mouse') => {
    const el = (m: Move | null) => (m ? { closest: () => ({ getAttribute: () => m, querySelector: () => null }) } : null);
    docListeners.get(type)!({ type, target: el(move), relatedTarget: el(related), pointerType } as unknown as Event);
  };
  return { log, set, fire, stop: director.stop, replay: director.replay, last: () => log.duel[log.duel.length - 1]! };
}

describe('stage director (docs/threejs-immersion/02 sections 6-8)', () => {
  it('opens a round on the establishing shot with a cut, the lamp on your seat', () => {
    const h = harness();
    expect(h.log.show).toEqual(['duel']);
    expect(h.log.shots).toEqual([['duel_establish', 0]]);
    expect(h.last()).toMatchObject({ spotlight: 'you', myCard: false, theirCard: false, hover: null });
  });

  it('leans toward whoever still owes a move, one beat per camera move', () => {
    const h = harness();
    h.set({ opponentMoved: true });
    expect(h.log.shots.at(-1)).toEqual(['duel_favor_you', 240]);
    expect(h.last()).toMatchObject({ spotlight: 'you', theirCard: true });
    h.set({ myMove: 'rock' });
    expect(h.log.shots.at(-1)).toEqual(['duel_wait', 240]);
    expect(h.last()).toMatchObject({ spotlight: 'none', myCard: true, myMove: 'rock' });
  });

  it('turns every camera move into a cut with reduced motion', () => {
    const h = harness({}, 0);
    h.set({ myMove: 'paper' });
    expect(h.log.shots.at(-1)).toEqual(['duel_favor_them', 0]);
  });

  it('raises the hovered or focused move until you choose; touch hover is ignored', () => {
    const h = harness();
    h.fire('pointerover', 'scissors', null, 'touch');
    expect(h.last().hover).toBeNull();
    h.fire('pointerover', 'scissors');
    expect(h.last().hover).toBe('scissors');
    h.fire('pointerout', 'scissors', 'rock');
    expect(h.last().hover).toBe('rock');
    h.fire('focusout', 'rock', null);
    expect(h.last().hover).toBeNull();
    h.fire('focusin', 'paper');
    expect(h.last().hover).toBe('paper');
    h.set({ myMove: 'paper' });
    expect(h.last().hover).toBeNull();
    h.fire('focusin', 'rock');
    expect(h.last().hover).toBeNull();
  });

  it('cuts to the establishing shot when a rematch round starts, and leaves when the round resolves', () => {
    const h = harness();
    h.set({ phase: 'resolved', key: 's1#1' });
    expect(h.log.show.at(-1)).toBeNull();
    h.set({ phase: 'in_session', key: 's1#2', myMove: null, opponentMoved: false });
    expect(h.log.show.at(-1)).toBe('duel');
    expect(h.log.shots.at(-1)).toEqual(['duel_establish', 0]);
  });

  it('never hands the stage anything about the opponent but whether they chose', () => {
    const h = harness();
    h.set({ opponentMoved: true });
    const sent = JSON.stringify(h.log.duel);
    expect(Object.keys(h.last()).sort()).toEqual(['hover', 'loadout', 'myCard', 'myMove', 'spotlight', 'theirCard']);
    expect(sent).not.toMatch(/opponentMove|theirMove|theirSkin/);
  });

  it('replays the current round with cuts for a runtime that came up mid-round', () => {
    const h = harness();
    h.set({ myMove: 'rock' });
    h.replay();
    expect(h.log.show.at(-1)).toBe('duel');
    expect(h.log.shots.at(-1)).toEqual(['duel_favor_them', 0]);
    expect(h.last()).toMatchObject({ myCard: true, spotlight: 'them' });
  });

  it('stops listening and hides the stage when uninstalled', () => {
    const h = harness();
    h.stop();
    expect(h.log.show.at(-1)).toBeNull();
  });
});
