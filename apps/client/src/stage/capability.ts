// ADR 015, docs/threejs-immersion/02 section 4.1 and 04 section 6: whether a surface draws the 3D stage or stays flat
// (today's 2D UI). Pure, so every row of the decision table is a unit test; env.ts reads the browser.

export type StageMode = '3d' | 'flat';
export type StageReason =
  | 'auto'
  | 'url'
  | 'test'
  | 'setting'
  | 'forced-colors'
  | 'save-data'
  | 'rollout'
  | 'no-webgl2'
  | 'software-renderer'
  | 'context-lost'
  // Fase 6: the tier governor saw this device draw too slowly even at the low tier (doc 04 section 3).
  | 'slow'
  | 'pending';
export type StageSurface = 'duel' | 'table' | 'gallery';
export type StageMotion = 'full' | 'calm';

// What a WebGL2 context said when the runtime made one; null before anyone asked.
export type StageProbe = null | { ok: false; why: 'no-webgl2' } | { ok: true; renderer: string };

export interface StageEnv {
  search: string; // location.search: ?stage=flat|3d
  override: StageMode | null; // globalThis.__RPS_STAGE__, injected by scripts/lib/cdp.mjs launchChrome
  setting: { enabled: boolean };
  forcedColors: boolean;
  saveData: boolean;
  rollout: Readonly<Record<'duel' | 'table', boolean>>;
  surface: StageSurface;
  probe: StageProbe;
  lostCount: number;
  // The governor gave up on this device in this session (p95 over 33 ms for 3 s at the low tier).
  slow?: boolean;
}

export interface StageDecision {
  mode: StageMode;
  reason: StageReason;
}

export function stageParam(search: string): StageMode | null {
  const value = new URLSearchParams(search).get('stage');
  return value === '3d' || value === 'flat' ? value : null;
}

// SwiftShader is what headless Chrome falls back to without a GPU (probed 2026-11-28); llvmpipe is Mesa's.
export const isSoftwareRenderer = (renderer: string): boolean => /swiftshader|llvmpipe|software|basic render/i.test(renderer);

export function decideStageMode(env: StageEnv): StageDecision {
  const fromUrl = stageParam(env.search);
  const forced = fromUrl ?? env.override;
  const forcedReason: StageReason = fromUrl ? 'url' : 'test';
  if (forced === 'flat') return { mode: 'flat', reason: forcedReason };
  if (!forced) {
    if (!env.setting.enabled) return { mode: 'flat', reason: 'setting' };
    // The canvas is not recoloured by forced colours; the 2D UI already is (ui-design.md section 4).
    if (env.forcedColors) return { mode: 'flat', reason: 'forced-colors' };
    if (env.saveData) return { mode: 'flat', reason: 'save-data' };
    if (env.surface !== 'gallery' && !env.rollout[env.surface]) return { mode: 'flat', reason: 'rollout' };
  }
  if (env.probe === null) return { mode: 'flat', reason: 'pending' };
  if (!env.probe.ok) return { mode: 'flat', reason: 'no-webgl2' };
  if (env.lostCount >= 2) return { mode: 'flat', reason: 'context-lost' };
  if (!forced && isSoftwareRenderer(env.probe.renderer)) return { mode: 'flat', reason: 'software-renderer' };
  if (!forced && env.slow) return { mode: 'flat', reason: 'slow' };
  return { mode: '3d', reason: forced ? forcedReason : 'auto' };
}

// True when the answer depends on a WebGL probe: only then is the three.js chunk worth downloading.
export const needsProbe = (env: Omit<StageEnv, 'probe'>): boolean => decideStageMode({ ...env, probe: null }).reason === 'pending';

// Doc 02 section 4.2: reduced motion and ?motion=instant always mean Calm.
export function stageMotion({ reducedMotion, instant, calm }: { reducedMotion: boolean; instant: boolean; calm: boolean }): StageMotion {
  return reducedMotion || instant || calm ? 'calm' : 'full';
}
