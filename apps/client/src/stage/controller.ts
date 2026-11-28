import { decideStageMode, needsProbe, type StageReason, type StageSurface } from './capability';
import { currentMotion, stageEnv } from './env';
import { probeWebGL, releaseProbe } from './probe';
import type { ShotName } from './camera/shots';
import type { ClashStage, DuelStage, StageCommands, StageImpulse } from './director';
import type { TableStageCommands } from './tableDirector';
import type { PaletteAudit, PerfReport, RuntimeEvent, RuntimeInfo, StageRuntime, StageView } from './runtime/StageRuntime';
import type { MusicClock } from '../audio/audioManager';
import type { Tier } from './tier';
import { activeSlotElement, activeSlotName, subscribeSlots } from './slots';
import { getStage, resetStage, setStage } from './stageStore';

// ADR 015, docs/threejs-immersion/04 sections 5 and 6: decides whether a surface draws in 3D, downloads the runtime
// only when it may, docks the canvas into the active slot, and falls back to flat on a context loss. The app
// (installStage.ts) and the #__ui gallery both drive it; they never run in the same page.

let runtime: StageRuntime | null = null;
let surface: StageSurface | null = null;
let starting: Promise<void> | null = null;
let lostCount = 0;
let reason3d: StageReason = 'auto';
let generation = 0;
// Fase 6: the tier governor gave up on this device (p95 over 33 ms for 3 s at low); flat until a reload.
let slow = false;
let audioClock: (() => MusicClock | null) | null = null;

export interface StageDebug {
  audit(): PaletteAudit | null;
  info(): RuntimeInfo | null;
  sceneSummary(): { scene: string | null; objects: string[] };
  loseContext(): void;
  restoreContext(): void;
  // Fase 6: pin a tier (stops adapting), and read or reset the frame measurement (scripts/measure-stage.mjs).
  setTier(tier: Tier): void;
  perf(): PerfReport | null;
  resetPerf(): void;
}

declare global {
  // Dev builds only: the E2E scripts and the gallery read the stage through this (docs/threejs-immersion/02 9.3).
  var __rpsStageDebug: StageDebug | undefined;
}

function exposeDebug(): void {
  if (!import.meta.env.DEV) return;
  globalThis.__rpsStageDebug = {
    audit: () => runtime?.audit() ?? null,
    info: () => runtime?.info() ?? null,
    sceneSummary: () => runtime?.sceneSummary() ?? { scene: null, objects: [] },
    loseContext: () => runtime?.loseContext(),
    restoreContext: () => runtime?.restoreContext(),
    setTier: (tier) => runtime?.setTier(tier),
    perf: () => runtime?.info().perf ?? null,
    resetPerf: () => runtime?.resetPerf(),
  };
}

function onRuntime(event: RuntimeEvent): void {
  if (event.type === 'info') {
    const i = event.info;
    setStage({ frames: i.frames, drawCalls: i.drawCalls, geometries: i.geometries, textures: i.textures, programs: i.programs, artSize: i.artSize });
    return;
  }
  if (event.type === 'camera') {
    setStage({ shot: event.camera.shot, transition: event.camera.transition, busy: event.camera.busy });
    return;
  }
  if (event.type === 'perf') {
    const p = event.perf;
    const round = (v: number | null, d: number) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d);
    setStage({ tier: p.tier, tierFixed: p.tierFixed, frameP95: round(p.frameP95, 1), jsP95: round(p.jsP95, 2) });
    return;
  }
  if (event.type === 'slow') {
    // Doc 04 section 3: too slow even at the low tier. The 2D UI is already there; stay flat for this session.
    slow = true;
    runtime?.dispose();
    runtime = null;
    setStage({ mode: 'flat', reason: 'slow', state: 'off', slot: null });
    return;
  }
  if (event.type === 'lost') {
    lostCount += 1;
    // A second loss in one session: give the GPU back and stay flat until a reload.
    if (lostCount >= 2) {
      runtime?.dispose();
      runtime = null;
      setStage({ mode: 'flat', reason: 'context-lost', state: 'off', losses: lostCount, slot: null });
      return;
    }
    setStage({ mode: 'flat', reason: 'context-lost', state: 'lost', losses: lostCount });
    return;
  }
  if (runtime) setStage({ mode: '3d', reason: reason3d, state: 'running' });
}

subscribeSlots(() => {
  runtime?.dock(activeSlotElement());
  if (runtime) setStage({ slot: activeSlotElement() ? activeSlotName() : null });
});

// Idempotent for the same surface, so a StrictMode double call or a second click starts nothing twice. Moving between
// the duel and the table keeps a running runtime (and its WebGL context) when the new surface may draw in 3D too.
export function startStage(next: StageSurface): Promise<void> {
  if (surface === next && (runtime || starting)) return starting ?? Promise.resolve();
  if (runtime && surface !== null && surface !== 'gallery' && next !== 'gallery') {
    const d = decideStageMode({ ...stageEnv(next, lostCount, slow), probe: { ok: true, renderer: getStage().renderer } });
    if (d.mode === '3d') {
      surface = next;
      reason3d = d.reason;
      runtime.setAdaptive(d.reason === 'auto');
      setStage({ mode: '3d', reason: d.reason, state: 'running', slot: activeSlotElement() ? activeSlotName() : null });
      return Promise.resolve();
    }
  }
  stopStage();
  surface = next;
  const env = stageEnv(next, lostCount, slow);
  const motion = currentMotion();
  if (!needsProbe(env)) {
    const d = decideStageMode({ ...env, probe: null });
    setStage({ mode: d.mode, reason: d.reason, state: 'off', motion });
    return Promise.resolve();
  }
  const probe = probeWebGL();
  const decision = decideStageMode({ ...env, probe: probe.probe });
  const renderer = probe.probe?.ok ? probe.probe.renderer : '';
  if (decision.mode === 'flat') {
    releaseProbe(probe);
    setStage({ mode: 'flat', reason: decision.reason, state: 'off', motion, renderer });
    return Promise.resolve();
  }
  reason3d = decision.reason;
  setStage({ mode: 'flat', reason: 'pending', state: 'loading', motion, renderer });
  const mine = ++generation;
  starting = import('./runtime/StageRuntime')
    .then(({ createStageRuntime }) => {
      if (mine !== generation) {
        releaseProbe(probe);
        return;
      }
      runtime = createStageRuntime(probe, onRuntime);
      runtime.setAudioClock(audioClock);
      // Only the production policy adapts the tier; a forced stage (?stage=3d, the E2E override) keeps it fixed.
      runtime.setAdaptive(reason3d === 'auto');
      exposeDebug();
      const el = activeSlotElement();
      runtime.dock(el);
      setStage({ mode: '3d', reason: reason3d, state: 'running', slot: el ? activeSlotName() : null });
      return runtime.warmup().then((ms) => {
        if (mine === generation) setStage({ warmupMs: ms });
      });
    })
    .catch(() => {
      // The chunk did not load or the renderer could not start: the 2D UI is already there.
      if (mine === generation) setStage({ mode: 'flat', reason: 'no-webgl2', state: 'off' });
    })
    .finally(() => {
      if (mine === generation) starting = null;
    });
  return starting;
}

export function stopStage(): void {
  generation += 1;
  starting = null;
  runtime?.dispose();
  runtime = null;
  surface = null;
  if (import.meta.env.DEV) globalThis.__rpsStageDebug = undefined;
  if (getStage().state !== 'off' || getStage().mode !== 'flat') resetStage();
}

// The gallery's views (dev only): the test chart and the Fase 2 approval scenes.
export function showStageView(view: StageView): void {
  runtime?.show(view);
}

// The art pixel size to compare in the gallery (2 or 3 CSS px, decided with the user in Fase 2).
export function setStageArtCss(px: number): void {
  runtime?.setArtCss(px);
}

export const stageRunning = (): boolean => runtime !== null;

// What the stage director (director.ts) drives; every call is a no-op while the stage is flat.
export const stageCommands: StageCommands = {
  show: (view) => (view ? runtime?.show(view) : runtime?.hide('duel')),
  setShot: (name: ShotName, ms: number, lean?: number) => runtime?.setShot(name, ms, lean),
  setDuel: (state: DuelStage) => runtime?.setDuel(state),
  setClash: (state: ClashStage | null) => runtime?.setClash(state),
  impulse: (i: StageImpulse) => runtime?.impulse(i),
};

// What the table director (tableDirector.ts) drives (Fase 5); a no-op while the stage is flat.
export const tableCommands: TableStageCommands = {
  show: (view) => (view ? runtime?.show(view) : runtime?.hide('table')),
  setShot: (name: ShotName, ms: number, lean?: number) => runtime?.setShot(name, ms, lean),
  setTable: (state) => runtime?.setTable(state),
  impulse: (i: StageImpulse) => runtime?.impulse(i, 'table'),
};

// Stage motion (docs/threejs-immersion/02 section 4.2) and the --dur-beat camera moves use.
export function setStageMotion(ambient: boolean, beatMs: number): void {
  runtime?.setMotion(ambient, beatMs);
  setStage({ motion: ambient ? 'full' : 'calm' });
}

// Fase 6: where the music is, for the lantern's pulse and the dust (audio/audioManager.ts musicClock).
export function setStageAudioClock(clock: (() => MusicClock | null) | null): void {
  audioClock = clock;
  runtime?.setAudioClock(clock);
}

export function setStagePointer(p: readonly [number, number] | null): void {
  runtime?.pointer(p);
}
