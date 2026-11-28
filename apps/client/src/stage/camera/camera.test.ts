import { describe, expect, it } from 'vitest';
import { createRig, MAX_FOV_CHANGE } from './rig';
import { duelShot, duelSpotlight, fitShot, SHOTS } from './shots';
import { omegaFor, springStep } from './spring';

describe('critically damped spring (docs/threejs-immersion/02 section 5.1)', () => {
  it('arrives within 2% of the move at T, never past the target', () => {
    const omega = omegaFor(240);
    let [x, v] = [0, 0];
    let peak = 0;
    for (let t = 0; t < 240; t += 4) {
      [x, v] = springStep(x, v, 100, omega, 0.004);
      peak = Math.max(peak, x);
    }
    expect(x).toBeGreaterThan(97.9);
    expect(peak).toBeLessThanOrEqual(100);
  });

  it('cuts when T is 0', () => {
    expect(springStep(0, 5, 100, omegaFor(0), 0.016)).toEqual([100, 0]);
  });
});

describe('shots', () => {
  it('leans toward whoever owes a move, and the lamp follows the same rule', () => {
    expect(duelShot({ fresh: true, myMove: false, opponentMoved: false })).toBe('duel_establish');
    expect(duelShot({ fresh: false, myMove: true, opponentMoved: false })).toBe('duel_favor_them');
    expect(duelShot({ fresh: false, myMove: false, opponentMoved: true })).toBe('duel_favor_you');
    expect(duelShot({ fresh: false, myMove: true, opponentMoved: true })).toBe('duel_wait');
    expect(duelSpotlight({ myMove: false, opponentMoved: false })).toBe('you');
    expect(duelSpotlight({ myMove: true, opponentMoved: false })).toBe('them');
    expect(duelSpotlight({ myMove: true, opponentMoved: true })).toBe('none');
  });

  it('fits the framing to the slot, closer on narrow slots', () => {
    const wide = fitShot(SHOTS.duel_wait, 444 / 112);
    const narrow = fitShot(SHOTS.duel_wait, 124 / 72);
    expect(wide.distance).toBeGreaterThan(0);
    // The narrow slot sees a box at most 70% as wide, so a piece keeps more art pixels.
    const seen = (d: number, aspect: number) => 2 * d * Math.tan((26 * Math.PI) / 360) * aspect;
    expect(seen(narrow.distance, 124 / 72)).toBeLessThanOrEqual(SHOTS.duel_wait.width * 0.7 + 1e-6);
  });

  it('keeps the whole clash in frame on narrow slots (a knocked-away piece lands 30 cm out)', () => {
    const narrow = fitShot(SHOTS.clash_settle, 288 / 144);
    const seen = 2 * narrow.distance * Math.tan((26 * Math.PI) / 360) * (288 / 144);
    expect(seen).toBeGreaterThanOrEqual(2 * 36);
    expect(fitShot(SHOTS.clash_settle, 1.5).distance).toBeGreaterThan(fitShot(SHOTS.duel_wait, 1.5).distance * 0.4);
  });
});

describe('camera rig', () => {
  const still = { ambient: false, pointer: null, blocking: false } as const;

  it('settles on a new shot within two beats (2% at T, still at 2T) and reports busy until then', () => {
    const rig = createRig();
    rig.setAspect(4);
    rig.setShot('duel_favor_them', 240);
    expect(rig.busy()).toBe(true);
    for (let t = 0; t < 480; t += 16) rig.update(16, still);
    expect(rig.busy()).toBe(false);
    const pose = rig.update(16, still);
    expect(pose.target[0]).toBeCloseTo(13, 0);
  });

  it('holds perfectly still in Calm, and breathes and follows the mouse only in Full', () => {
    const rig = createRig();
    rig.setShot('duel_wait', 0);
    const a = rig.update(16, still);
    for (let t = 0; t < 2000; t += 16) rig.update(16, still);
    const b = rig.update(16, still);
    expect(b).toEqual(a);
    let moved = 0;
    for (let t = 0; t < 2000; t += 16) moved = Math.max(moved, Math.abs(rig.update(16, { ambient: true, pointer: [1, 0], blocking: false }).target[0] - a.target[0]));
    expect(moved).toBeGreaterThan(0.5);
    // Parallax stays inside 1.5 degrees (plus a breath) of the shot's target.
    const fit = fitShot(SHOTS.duel_wait, 2);
    expect(moved).toBeLessThanOrEqual(Math.tan(((1.5 + 0.15) * Math.PI) / 180) * fit.distance + 1e-6);
  });

  it('leans the target and the camera together along the table, and back', () => {
    const rig = createRig();
    rig.setShot('clash_charge', 0);
    const centred = rig.update(16, still);
    rig.setShot('clash_charge', 0, 5);
    const leaned = rig.update(16, still);
    expect(leaned.target[0] - centred.target[0]).toBeCloseTo(5, 5);
    expect(leaned.position[0] - centred.position[0]).toBeCloseTo(5, 5);
    rig.setShot('clash_settle', 0);
    expect(rig.update(16, still).target[0]).toBeCloseTo(0, 5);
  });

  it('caps the FOV punch at 4 degrees and lets the shake die out', () => {
    const rig = createRig(7);
    rig.setShot('clash_impact', 0);
    const base = rig.update(16, still).fov;
    rig.punch(-10, 100, 560);
    expect(rig.update(16, still).fov).toBeCloseTo(base - MAX_FOV_CHANGE, 5);
    rig.shake(0.6, 240);
    for (let t = 0; t < 1200; t += 16) rig.update(16, still);
    expect(rig.busy()).toBe(false);
    expect(rig.update(16, still).fov).toBeCloseTo(base, 1);
  });
});
