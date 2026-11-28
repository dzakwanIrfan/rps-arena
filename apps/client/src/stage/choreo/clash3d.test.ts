import { describe, expect, it } from 'vitest';
import { clashScript, type ClashKind, type ClashWinner } from '../../match/clashScript';
import { DEFAULT_DURATIONS, REDUCED_DURATIONS } from '../../lib/motion';
import { ANCHOR_X, clashPose, clashShot, FLARE, KOMA_MS, lampFlare, lanternAt, ofudaGlow, TABLE_Y, TRAUMA } from './clash3d';

const input = (kind: ClashKind, winner: ClashWinner, reduced = false) => ({
  kind,
  winner,
  script: clashScript({ kind, winner, durations: reduced ? REDUCED_DURATIONS : DEFAULT_DURATIONS }),
  seed: 1234,
  defender: (kind === 'slash' ? 'paper' : kind === 'smash' ? 'scissors' : kind === 'seal' ? 'rock' : 'rock') as 'paper' | 'scissors' | 'rock',
});

describe('3D clash poses (docs/threejs-immersion/03 section 7)', () => {
  it('keeps the 2D budget: impact at 960 ms, the end at 2420 ms', () => {
    const i = input('slash', 'you');
    expect(i.script.beats.find((b) => b.kind === 'impact')!.atMs).toBe(960);
    expect(clashPose(i, 959).flash).toBe(false);
    expect(clashPose(i, 960).flash).toBe(true);
    expect(clashPose(i, 1020).flash).toBe(false);
    expect(clashPose(i, 2419).done).toBe(false);
    expect(clashPose(i, 2420).done).toBe(true);
  });

  it('shows card backs until the reveal turns them over', () => {
    const i = input('smash', 'them');
    expect(clashPose(i, 0).you.face).toBe('card');
    expect(clashPose(i, 700).you.face).toBe('piece');
    expect(clashPose(i, 700).them.face).toBe('piece');
  });

  it('moves the winner at the loser and freezes during the hit-stop (you on the left)', () => {
    const win = input('slash', 'you');
    const end = clashPose(win, 959).you.x;
    expect(end).toBeGreaterThan(0);
    expect(clashPose(win, 1000).you.x).toBe(end);
    const lose = input('slash', 'them');
    expect(clashPose(lose, 959).them.x).toBeLessThan(0);
  });

  it('ends on the still frames of the storyboard', () => {
    const slash = clashPose(input('slash', 'you'), 5000);
    expect(slash.them.visible).toBe(false);
    expect(slash.cutA.visible && slash.cutB.visible).toBe(true);
    expect(slash.you.frame).toBe('base');
    const smash = clashPose(input('smash', 'you'), 5000);
    expect(smash.them.frame).toBe('broken');
    expect(smash.them.ash).toBe(true);
    expect(smash.you.x).toBe(ANCHOR_X);
    expect(smash.them.x).toBeCloseTo(ANCHOR_X + 12);
    const seal = clashPose(input('seal', 'them'), 5000);
    expect(seal.you.frame).toBe('sealed');
    expect(seal.them.visible).toBe(false);
    expect(seal.ofuda).toEqual([1, 1]);
    const draw = clashPose(input('recoil', 'none'), 5000);
    expect(draw.you.ash || draw.them.ash).toBe(false);
    expect(draw.side).toBe('none');
  });

  it('seals quietly: no shake, no flash, no particles', () => {
    const i = input('seal', 'you');
    expect(TRAUMA.seal).toBe(0);
    for (let t = 0; t <= 2420; t += 10) expect(clashPose(i, t).flash).toBe(false);
    expect(clashPose(i, 1500).particles).toHaveLength(0);
  });

  it('flies at most 24 voxels, the same burst on both screens, on koma steps', () => {
    for (const kind of ['slash', 'smash', 'recoil'] as const) {
      const a = clashPose(input(kind, kind === 'recoil' ? 'none' : 'you'), 1300);
      const b = clashPose(input(kind, kind === 'recoil' ? 'none' : 'you'), 1300);
      expect(a.particles.length).toBeLessThanOrEqual(24);
      expect(a.particles).toEqual(b.particles);
    }
    const i = input('smash', 'you');
    // Two times inside the same koma step give the same pose.
    expect(clashPose(i, 720 + KOMA_MS - 5).you.x).toBe(clashPose(i, 721).you.x);
  });

  it('with reduced motion shows the final still at once', () => {
    const i = input('smash', 'you', true);
    const first = clashPose(i, 0);
    expect(first.them.frame).toBe('broken');
    expect(first.flash).toBe(false);
    expect(first.lantern).toBe(0);
    expect(first.particles.every((p) => !p.visible)).toBe(true);
    expect(first.you.y).toBe(TABLE_Y);
  });

  it('lets the lantern come to rest past the end of the script (the stage stops drawing)', () => {
    const i = input('smash', 'you');
    expect(lanternAt(i, 1100)).not.toBe(0);
    expect(lanternAt(i, 960 + 3000)).toBe(0);
    expect(lanternAt(input('slash', 'you'), 1100)).toBe(0);
    expect(lanternAt(input('smash', 'you', true), 1100)).toBe(0);
  });

  it('frames each beat', () => {
    expect(clashShot('faceoff')).toBe('clash_faceoff');
    expect(clashShot('charge')).toBe('clash_charge');
    expect(clashShot('impact')).toBe('clash_impact');
    expect(clashShot('verdict')).toBe('clash_settle');
    expect(clashShot('done')).toBe('clash_settle');
  });

  it('flares the lamp 30% at the impact and fades it over the effect; never with reduced motion (Fase 6)', () => {
    const script = clashScript({ kind: 'smash', winner: 'you', durations: DEFAULT_DURATIONS });
    expect(lampFlare({ script }, 950)).toBe(0);
    expect(lampFlare({ script }, 961)).toBeCloseTo(FLARE);
    expect(lampFlare({ script }, 1300)).toBeLessThan(FLARE);
    expect(lampFlare({ script }, 960 + 100 + 560 + KOMA_MS)).toBe(0);
    const reduced = clashScript({ kind: 'smash', winner: 'you', durations: REDUCED_DURATIONS });
    expect(lampFlare({ script: reduced }, 2000)).toBe(0);
  });

  it('lets the ofuda glow one step only while a seal wraps', () => {
    const seal = clashScript({ kind: 'seal', winner: 'you', durations: DEFAULT_DURATIONS });
    const effect = seal.beats.find((b) => b.kind === 'effect')!;
    expect(ofudaGlow({ kind: 'seal', script: seal }, effect.atMs + 10)).toBe(1);
    expect(ofudaGlow({ kind: 'seal', script: seal }, effect.atMs + effect.ms + 10)).toBe(0);
    expect(ofudaGlow({ kind: 'smash', script: seal }, effect.atMs + 10)).toBe(0);
  });
});
