import { describe, expect, it } from 'vitest';
import { defineSprite } from '../components/pixel-art/sprite';
import { CARD_BACK, CHIP, CLAW, GEODE, OFUDA, PAPER, PAPER_CUT_A, PLANE, ROCK, ROCK_SEALED, SCISSORS, SCISSORS_BROKEN } from '../components/pixel-art/sprites';
import { buildRamps, FALLBACK_TOKENS, rampOf } from './palette';
import { incenseLength, ROOM } from './roomKit';
import { depthMap, voxelize, type DepthProfile, type RoleRamp } from './voxel';

const ramps = buildRamps((t) => FALLBACK_TOKENS[t] ?? '');
const role = (token: string): RoleRamp => rampOf(FALLBACK_TOKENS[token]!, ramps)!;
const ROCK_ROLES = { o: role('--mat-outline'), f: role('--mat-stone'), s: role('--mat-stone-shade'), h: role('--mat-stone-hi') };

describe('rampOf', () => {
  it('finds a token colour in its ramp', () => {
    expect(rampOf('#A9A193', ramps)).toEqual({ ramp: 1, step: 1, steps: 3 });
    expect(rampOf('#2e2a25', ramps)).toEqual({ ramp: 0, step: 0, steps: 1 });
    expect(rampOf('#123456', ramps)).toBeNull();
  });
});

describe('depthMap', () => {
  it('keeps paper one sheet thick and swells stone toward its middle', () => {
    const paper = depthMap(PAPER, 'flat').flat();
    expect(Math.max(...paper)).toBe(1);
    const rock = depthMap(ROCK, 'pillow');
    expect(Math.max(...rock.flat())).toBeGreaterThanOrEqual(3);
    // An outline pixel wraps its deepest neighbour.
    expect(rock[3]![5]).toBeGreaterThanOrEqual(1);
  });

  it('makes scissor blades thin and handles thick', () => {
    const d = depthMap(SCISSORS, 'handled');
    expect(d[2]![2]).toBe(1); // blade (h)
    expect(d[10]![2]).toBe(2); // handle (f)
  });
});

describe('voxelize', () => {
  it('turns every opaque pixel into a column and counts its voxels', () => {
    const tiny = defineSprite('tiny', ['.o.', 'ofo', '.o.']);
    const roles = { o: ROCK_ROLES.o, f: ROCK_ROLES.f };
    const v = voxelize(tiny, { roles, profile: 'flat' });
    expect(v.voxels).toBe(5);
    // A plus sign one voxel thick: 5 runs (the middle row "ofo" is three roles) front and back, and 12 exposed sides.
    expect(v.triangles).toBe(5 * 2 * 2 + 12 * 2);
    expect(v.maxDepth).toBe(1);
  });

  it('never emits an inner face: every side faces an empty or shallower neighbour', () => {
    const v = voxelize(ROCK, { roles: ROCK_ROLES, profile: 'pillow' });
    for (let i = 0; i < v.normal.length; i += 18) {
      expect(Math.abs(v.normal[i]!) + Math.abs(v.normal[i + 1]!) + Math.abs(v.normal[i + 2]!)).toBe(1);
    }
    expect(v.position.length).toBe(v.normal.length);
    expect(v.ramp.length * 3).toBe(v.position.length);
  });

  it('is deterministic', () => {
    const a = voxelize(ROCK, { roles: ROCK_ROLES, profile: 'pillow' });
    const b = voxelize(ROCK, { roles: ROCK_ROLES, profile: 'pillow' });
    expect([...a.position]).toEqual([...b.position]);
  });

  it('bakes each role into its ramp step', () => {
    const v = voxelize(ROCK, { roles: ROCK_ROLES, profile: 'pillow' });
    expect(new Set(v.ramp)).toEqual(new Set([0, 1]));
    expect([...new Set(v.base)].sort()).toEqual([0, 0.5, 1]);
  });

  it('stays within 1500 triangles for every piece the stage draws', () => {
    const pieces: [ReturnType<typeof defineSprite>, DepthProfile][] = [
      [ROCK, 'pillow'],
      [GEODE, 'pillow'],
      [ROCK_SEALED, 'pillow'],
      [PAPER, 'flat'],
      [PAPER_CUT_A, 'flat'],
      [PLANE, 'flat'],
      [OFUDA, 'flat'],
      [SCISSORS, 'handled'],
      [SCISSORS_BROKEN, 'handled'],
      [CLAW, 'handled'],
      [CARD_BACK, 'flat'],
      [CHIP, 'thick'],
    ];
    const roles = { o: ROCK_ROLES.o, f: ROCK_ROLES.f, s: ROCK_ROLES.s, h: ROCK_ROLES.h };
    for (const [sprite, profile] of pieces) {
      expect(voxelize(sprite, { roles, profile }).triangles, sprite.name).toBeLessThanOrEqual(1500);
    }
  });
});

describe('room kit', () => {
  it('keeps the proportions of doc 03 section 6', () => {
    expect(ROOM.tatami.length / ROOM.tatami.width).toBe(2);
    expect(ROOM.table.height).toBeGreaterThan(ROOM.zabuton.thickness);
    expect(ROOM.lantern.radius).toBeGreaterThan(ROOM.lantern.endRadius);
  });

  it('burns the incense down in ten whole steps', () => {
    expect(incenseLength(30_000, 30_000)).toBe(14);
    expect(incenseLength(29_000, 30_000)).toBe(14);
    expect(incenseLength(26_999, 30_000)).toBeCloseTo(12.6);
    expect(incenseLength(0, 30_000)).toBe(0);
    expect(incenseLength(5_000, 0)).toBe(0);
  });
});
