import { motionMode } from '../lib/motion';
import { stageMotion, type StageEnv, type StageMode, type StageMotion, type StageSurface } from './capability';
import { STAGE_ROLLOUT } from './rollout';
import { loadStageSettings, type StageSettings } from './settings';

// The browser half of the stage decision (capability.ts is the pure half). Every read is guarded, so it also runs in
// Vitest's node environment and in browsers without these APIs.

declare global {
  // Injected by scripts/lib/cdp.mjs launchChrome before the app's first line (docs/threejs-immersion/04 section 7.1).
  var __RPS_STAGE__: unknown;
}

function safe<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

export const stageOverride = (): StageMode | null =>
  safe(() => (globalThis.__RPS_STAGE__ === '3d' || globalThis.__RPS_STAGE__ === 'flat' ? (globalThis.__RPS_STAGE__ as StageMode) : null), null);

const media = (query: string): boolean => safe(() => typeof matchMedia === 'function' && matchMedia(query).matches, false);

export const currentSettings = (): StageSettings => loadStageSettings(safe(() => (typeof localStorage === 'undefined' ? undefined : localStorage), undefined));

export function stageEnv(surface: StageSurface, lostCount: number, slow = false): Omit<StageEnv, 'probe'> {
  return {
    search: safe(() => (typeof location === 'undefined' ? '' : location.search), ''),
    override: stageOverride(),
    setting: { enabled: currentSettings().enabled },
    forcedColors: media('(forced-colors: active)'),
    saveData: safe(() => Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData), false),
    rollout: STAGE_ROLLOUT,
    surface,
    lostCount,
    slow,
  };
}

export function currentMotion(): StageMotion {
  const mode = motionMode();
  return stageMotion({ reducedMotion: mode === 'reduced', instant: mode === 'instant', calm: currentSettings().calm });
}
