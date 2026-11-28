import { describe, expect, it } from 'vitest';
import { decideStageMode, isSoftwareRenderer, needsProbe, stageMotion, stageParam, type StageEnv } from './capability';

const GPU = { ok: true as const, renderer: 'ANGLE (AMD, AMD Radeon Graphics (radeonsi renoir ACO), OpenGL ES 3.2)' };
const SWIFTSHADER = { ok: true as const, renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)' };

const env = (over: Partial<StageEnv> = {}): StageEnv => ({
  search: '',
  override: null,
  setting: { enabled: true },
  forcedColors: false,
  saveData: false,
  rollout: { duel: true, table: true },
  surface: 'duel',
  probe: GPU,
  lostCount: 0,
  ...over,
});

// docs/threejs-immersion/02 section 4.1, one test per row.
describe('decideStageMode', () => {
  it('1. the URL forces either mode', () => {
    expect(decideStageMode(env({ search: '?stage=flat' }))).toEqual({ mode: 'flat', reason: 'url' });
    expect(decideStageMode(env({ search: '?stage=3d', rollout: { duel: false, table: false } }))).toEqual({ mode: '3d', reason: 'url' });
  });

  it('2. the E2E override forces either mode, and the URL wins over it', () => {
    expect(decideStageMode(env({ override: 'flat' }))).toEqual({ mode: 'flat', reason: 'test' });
    expect(decideStageMode(env({ override: '3d', setting: { enabled: false } }))).toEqual({ mode: '3d', reason: 'test' });
    expect(decideStageMode(env({ override: 'flat', search: '?stage=3d' }))).toEqual({ mode: '3d', reason: 'url' });
  });

  it('3-6. the setting, forced colours, Save-Data, and the rollout keep it flat', () => {
    expect(decideStageMode(env({ setting: { enabled: false } }))).toEqual({ mode: 'flat', reason: 'setting' });
    expect(decideStageMode(env({ forcedColors: true }))).toEqual({ mode: 'flat', reason: 'forced-colors' });
    expect(decideStageMode(env({ saveData: true }))).toEqual({ mode: 'flat', reason: 'save-data' });
    expect(decideStageMode(env({ rollout: { duel: false, table: true } }))).toEqual({ mode: 'flat', reason: 'rollout' });
    // The gallery is not a player surface.
    expect(decideStageMode(env({ surface: 'gallery', rollout: { duel: false, table: false } }))).toEqual({ mode: '3d', reason: 'auto' });
  });

  it('7. no WebGL2 context, and no probe yet', () => {
    expect(decideStageMode(env({ probe: { ok: false, why: 'no-webgl2' } }))).toEqual({ mode: 'flat', reason: 'no-webgl2' });
    expect(decideStageMode(env({ probe: null }))).toEqual({ mode: 'flat', reason: 'pending' });
    expect(decideStageMode(env({ search: '?stage=3d', probe: { ok: false, why: 'no-webgl2' } }))).toEqual({ mode: 'flat', reason: 'no-webgl2' });
  });

  it('8. a software renderer stays flat unless forced', () => {
    expect(decideStageMode(env({ probe: SWIFTSHADER }))).toEqual({ mode: 'flat', reason: 'software-renderer' });
    expect(decideStageMode(env({ probe: SWIFTSHADER, override: '3d' }))).toEqual({ mode: '3d', reason: 'test' });
  });

  it('9. two context losses keep it flat even when forced', () => {
    expect(decideStageMode(env({ lostCount: 1 }))).toEqual({ mode: '3d', reason: 'auto' });
    expect(decideStageMode(env({ lostCount: 2, override: '3d' }))).toEqual({ mode: 'flat', reason: 'context-lost' });
    // Fase 6: a device the governor found too slow stays flat for the session, unless the stage is forced.
    expect(decideStageMode(env({ slow: true }))).toEqual({ mode: 'flat', reason: 'slow' });
    expect(decideStageMode(env({ slow: true, override: '3d' }))).toEqual({ mode: '3d', reason: 'test' });
  });

  it('10. otherwise 3D', () => {
    expect(decideStageMode(env())).toEqual({ mode: '3d', reason: 'auto' });
  });
});

describe('needsProbe', () => {
  it('only asks for WebGL (and the three.js chunk) when the answer depends on it', () => {
    const base = env();
    expect(needsProbe({ ...base, rollout: { duel: false, table: false } })).toBe(false);
    expect(needsProbe({ ...base, override: 'flat' })).toBe(false);
    expect(needsProbe({ ...base, rollout: { duel: false, table: false }, search: '?stage=3d' })).toBe(true);
    expect(needsProbe(base)).toBe(true);
  });
});

describe('helpers', () => {
  it('reads ?stage= and recognises software renderers', () => {
    expect(stageParam('?stage=3d&debug=1')).toBe('3d');
    expect(stageParam('?stage=wireframe')).toBeNull();
    expect(isSoftwareRenderer(SWIFTSHADER.renderer)).toBe(true);
    expect(isSoftwareRenderer('llvmpipe (LLVM 17.0.6, 256 bits)')).toBe(true);
    expect(isSoftwareRenderer('Microsoft Basic Render Driver')).toBe(true);
    expect(isSoftwareRenderer(GPU.renderer)).toBe(false);
  });

  it('reduced motion, instant, and the Calm setting all mean calm', () => {
    expect(stageMotion({ reducedMotion: false, instant: false, calm: false })).toBe('full');
    expect(stageMotion({ reducedMotion: true, instant: false, calm: false })).toBe('calm');
    expect(stageMotion({ reducedMotion: false, instant: true, calm: false })).toBe('calm');
    expect(stageMotion({ reducedMotion: false, instant: false, calm: true })).toBe('calm');
  });
});
