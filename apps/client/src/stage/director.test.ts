import type { Move } from '@rps-arena/shared/types';
import { describe, expect, it } from 'vitest';
import { clashScript } from '../match/clashScript';
import { DEFAULT_DURATIONS } from '../lib/motion';
import { createStageDirector, type ClashStage, type DuelStage, type StageClashView, type StageImpulse, type StageMatchView } from './director';
import type { ShotName } from './camera/shots';

function harness(initial: Partial<StageMatchView> = {}, beat = 240) {
  let view: StageMatchView = { phase: 'in_session', key: 's1#1', myMove: null, opponentMoved: false, ...initial };
  const listeners = new Set<() => void>();
  const log: { show: ('duel' | null)[]; shots: [ShotName, number][]; duel: DuelStage[]; clash: (ClashStage | null)[]; impulses: StageImpulse[]; leans: number[] } = { show: [], shots: [], duel: [], clash: [], impulses: [], leans: [] };
  let clash: StageClashView = { beat: null, displayed: null, cue: null };
  const clashListeners = new Set<() => void>();
  const docListeners = new Map<string, (e: Event) => void>();
  let reward: { matchKey: string; status: string } | null = null;
  const rewardListeners = new Set<() => void>();
  const director = createStageDirector({
    stage: { show: (v) => log.show.push(v), setShot: (n, ms, lean) => (log.shots.push([n, ms]), log.leans.push(lean ?? 0)), setDuel: (d) => log.duel.push(d), setClash: (c) => log.clash.push(c), impulse: (i) => log.impulses.push(i) },
    match: { get: () => view, subscribe: (l) => (listeners.add(l), () => listeners.delete(l)) },
    clash: { get: () => clash, subscribe: (l) => (clashListeners.add(l), () => clashListeners.delete(l)) },
    clashMs: () => (beat === 0 ? { faceoff: 0, charge: 0, hitstop: 0, effect: 0, shake: 0 } : { faceoff: 160, charge: 240, hitstop: 100, effect: 560, shake: 240 }),
    loadout: { get: () => ({ rock: 'skin-rock-gold' }), subscribe: () => () => undefined },
    reward: { get: () => reward, subscribe: (l) => (rewardListeners.add(l), () => rewardListeners.delete(l)) },
    beatMs: () => beat,
    doc: { addEventListener: (t, fn) => docListeners.set(t, fn), removeEventListener: (t) => docListeners.delete(t) },
  });
  const set = (patch: Partial<StageMatchView>) => {
    view = { ...view, ...patch };
    for (const l of listeners) l();
  };
  const setClash = (patch: Partial<StageClashView>) => {
    clash = { ...clash, ...patch };
    for (const l of clashListeners) l();
  };
  const setReward = (next: typeof reward) => {
    reward = next;
    for (const l of rewardListeners) l();
  };
  const fire = (type: string, move: Move | null, related: Move | null = null, pointerType = 'mouse') => {
    const el = (m: Move | null) => (m ? { closest: () => ({ getAttribute: () => m, querySelector: () => null }) } : null);
    docListeners.get(type)!({ type, target: el(move), relatedTarget: el(related), pointerType } as unknown as Event);
  };
  return { log, set, setClash, setReward, fire, stop: director.stop, replay: director.replay, last: () => log.duel[log.duel.length - 1]! };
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

  it('keeps the stage through the result (the clash plays there), and cuts to the establishing shot for a rematch round', () => {
    const h = harness();
    h.set({ phase: 'resolved', key: 's1#1' });
    expect(h.log.show).toEqual(['duel']);
    h.set({ phase: 'idle', key: null });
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

  describe('the clash (Fase 4)', () => {
    const script = clashScript({ kind: 'smash', winner: 'you', durations: DEFAULT_DURATIONS });
    const beat = (kind: string) => script.beats.find((b) => b.kind === kind)!;
    const resolved = { phase: 'resolved', key: 's1#1', result: { mine: 'rock' as const, theirs: 'scissors' as const, mySkin: null, theirSkin: 'skin-scissors-crab', seed: 7 } };
    const cue = { key: 's1#1', kind: 'smash' as const, winner: 'you' as const, script, skipped: false };

    it('plays each beat with its shot, and one punch and shake at the impact', () => {
      const h = harness();
      h.set(resolved);
      h.setClash({ cue, beat: beat('faceoff'), displayed: 'faceoff' });
      // Each move takes its own beat (doc 02 section 6.1): --dur-faceoff, then --dur-charge.
      expect(h.log.shots.at(-1)).toEqual(['clash_faceoff', 160]);
      expect(h.log.leans.at(-1)).toBe(0);
      h.setClash({ beat: beat('charge'), displayed: 'charge' });
      expect(h.log.shots.at(-1)).toEqual(['clash_charge', 240]);
      // You win: the frame leans toward the opponent's side (+x), 6% of the shot's width.
      expect(h.log.leans.at(-1)).toBeGreaterThan(4);
      h.setClash({ beat: beat('impact'), displayed: 'impact' });
      h.setClash({ beat: beat('impact'), displayed: 'impact' });
      // The impact holds the charge's framing and lean: only the punch and the shake move the camera.
      expect(h.log.shots.at(-1)).toEqual(['clash_impact', 240]);
      expect(h.log.leans.at(-1)).toBe(h.log.leans.at(-2));
      expect(h.log.impulses).toEqual([{ punchDegrees: -3, holdMs: 100, backMs: 560, trauma: 0.6, shakeMs: 240 }]);
      expect(h.log.clash.at(-1)).toMatchObject({ kind: 'smash', theirs: 'scissors', theirSkin: 'skin-scissors-crab', atMs: 960, done: false });
    });

    it('cuts to the final frame on a Skip, with no punch', () => {
      const h = harness();
      h.set(resolved);
      h.setClash({ cue, beat: beat('faceoff'), displayed: 'faceoff' });
      h.setClash({ beat: null, displayed: 'done' });
      expect(h.log.shots.at(-1)).toEqual(['clash_settle', 0]);
      expect(h.log.clash.at(-1)).toMatchObject({ done: true, atMs: script.totalMs });
      expect(h.log.impulses).toHaveLength(0);
    });

    it('lands a coin only once the reward for this round was really received', () => {
      const h = harness();
      h.set(resolved);
      h.setClash({ cue, beat: null, displayed: 'done' });
      expect(h.log.clash.at(-1)).toMatchObject({ done: true, coin: false });
      h.setReward({ matchKey: 's1#1', status: 'pending' });
      expect(h.log.clash.at(-1)).toMatchObject({ coin: false });
      h.setReward({ matchKey: 's0#9', status: 'received' });
      expect(h.log.clash.at(-1)).toMatchObject({ coin: false });
      h.setReward({ matchKey: 's1#1', status: 'received' });
      expect(h.log.clash.at(-1)).toMatchObject({ coin: true });
    });

    it('with reduced motion gives no impulse at all', () => {
      const h = harness({}, 0);
      h.set(resolved);
      h.setClash({ cue, beat: beat('impact'), displayed: 'impact' });
      expect(h.log.impulses).toHaveLength(0);
    });

    it('never sends a result before the round is resolved', () => {
      const h = harness();
      h.set({ opponentMoved: true });
      h.setClash({ cue, beat: beat('faceoff'), displayed: 'faceoff' });
      expect(h.log.clash.filter(Boolean)).toHaveLength(0);
    });
  });

  it('stops listening and hides the stage when uninstalled', () => {
    const h = harness();
    h.stop();
    expect(h.log.show.at(-1)).toBeNull();
  });
});
