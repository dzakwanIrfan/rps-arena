import { NoToneMapping, Timer, Vector3, Vector4, WebGLRenderer } from 'three';
import { buildRamps, hexOf, luminance, paletteSet, parseHex, rampIndex, type Ramp } from '../palette';
import { ART_CSS_PX, artGrid, type ArtGrid } from '../pixelScale';
import type { WebGLProbe } from '../probe';
import { createResourceScope } from '../resources';
import { createPasses, createTargets, releaseTargets, type Targets } from './pipeline/passes';
import { createStageLights } from './materials/stageMaterial';
import { buildCalibration } from './scene/calibration';
import { createPieceCache } from './scene/pieces';
import { buildDuel, type DuelScene } from './scene/duel';
import { buildShowcase, type ShowcaseName, type StageScene } from './scene/showcase';
import { buildTable, type TableScene } from './scene/table';
import { buildDust } from './scene/dust';
import { setLanternGlow } from './scene/showcase';
import { createGovernor, initialTier, percentile95, TIER_CONTENT, type Tier } from '../tier';
import { dustSpeed, lanternPulse } from '../audioReact';
import { isSoftwareRenderer } from '../capability';
import { drumHits } from '../../audio/music';
import type { MusicClock } from '../../audio/audioManager';
import type { TableStage3D } from '../choreo/table3d';
import type { ClashStage, DuelStage, StageImpulse } from '../director';
import type { ShotName } from '../camera/shots';

export type StageView = 'calibration' | 'duel' | 'table' | ShowcaseName;

// What the camera is doing, for data-stage-shot / -transition / -busy (docs/threejs-immersion/02 section 9.1).
export interface CameraReport {
  shot: string;
  transition: 'cut' | 'spring' | 'none';
  busy: boolean;
}

// ADR 015, docs/threejs-immersion/04: the one owner of the WebGL renderer, like audioManager.ts owns the AudioContext.
// The only module (with its pipeline and scenes) that imports three.js, loaded with import() only when a probe says
// the stage may draw. It renders on demand: a frame when something changed, nothing while the picture is still.

export type RuntimeEvent =
  | { type: 'lost' }
  | { type: 'restored' }
  | { type: 'info'; info: RuntimeInfo }
  | { type: 'camera'; camera: CameraReport }
  // Fase 6 (doc 04 section 3): the tier and the measured frame times; 'slow' when the governor gives up on 3D.
  | { type: 'perf'; perf: PerfReport }
  | { type: 'slow' };

export interface PerfReport {
  tier: Tier;
  tierFixed: boolean;
  frameP95: number | null;
  jsP95: number | null;
  // The busiest frame since the last reset, for the measurement script (scripts/measure-stage.mjs).
  peakDrawCalls: number;
  peakTriangles: number;
  samples: number;
  // Over every frame since the last resetPerf() (the measurement run), not just the governor's window of 120.
  runFrameP95: number | null;
  runJsP95: number | null;
  runFrames: number;
}

export interface RuntimeInfo {
  frames: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  artSize: string;
  live: Record<string, number>;
  // Fase 6: the lantern's pulse right now, in ramp steps (0 without music, when muted, and outside Full).
  pulse: number;
  perf: PerfReport;
}

export interface PaletteAudit {
  pixels: number;
  colors: string[];
  outside: string[];
}

export interface StageRuntime {
  dock(slot: HTMLElement | null): void;
  show(scene: StageView | null): void;
  // Clears the stage only if `scene` is the one on it: the duel and the table directors each hide only their own.
  hide(scene: StageView): void;
  // Art pixel size in CSS px (doc 03 section 1): 2, or 3 for the Fase 2 comparison.
  setArtCss(px: number): void;
  // The classic duel (Fase 3): what the director wants shown, and how the camera frames it.
  setDuel(state: DuelStage): void;
  // Routed by name: table_* shots move the table's camera, every other shot the duel's.
  setShot(name: ShotName, ms: number, lean?: number): void;
  // The clash (Fase 4): the result and the beat on screen, or null; one impulse (FOV punch, shake) at the impact.
  setClash(state: ClashStage | null): void;
  impulse(i: StageImpulse, surface?: 'duel' | 'table'): void;
  // Fase 6: where the music is (audio/audioManager.ts musicClock), for the lantern and the dust; null for none.
  setAudioClock(clock: (() => MusicClock | null) | null): void;
  // Only the production policy adapts the tier; a forced stage keeps it (doc 04 section 3).
  setAdaptive(on: boolean): void;
  // Dev hook: pins a tier (window.__rpsStageDebug.setTier) and resets the measurement.
  setTier(tier: Tier): void;
  resetPerf(): void;
  // The Liar's Table (Fase 5): what the table director wants shown, or null.
  setTable(state: TableStage3D | null): void;
  // Stage motion (doc 02 section 4.2): ambient only when Full; beatMs is --dur-beat (0 with reduced motion).
  setMotion(ambient: boolean, beatMs: number): void;
  // The mouse over the Arena, -1..1, or null (doc 02 section 5.3).
  pointer(p: readonly [number, number] | null): void;
  warmup(): Promise<number>;
  info(): RuntimeInfo;
  audit(): PaletteAudit | null;
  sceneSummary(): { scene: string | null; objects: string[] };
  loseContext(): void;
  restoreContext(): void;
  dispose(): void;
}

const readToken = (token: string): string => {
  try {
    return getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  } catch {
    return '';
  }
};

export function createStageRuntime(probe: WebGLProbe, onEvent: (event: RuntimeEvent) => void): StageRuntime {
  const canvas = probe.canvas!;
  const gl = probe.gl!;
  canvas.className = 'stage-canvas';
  // VERIFY (@types/three 0.187): the typing says WebGLRenderingContext; WebGLRenderer accepts only WebGL 2 since r163.
  const renderer = new WebGLRenderer({ canvas, context: gl as unknown as WebGLRenderingContext });
  renderer.setPixelRatio(1);
  renderer.toneMapping = NoToneMapping;
  renderer.info.autoReset = false;
  renderer.setClearColor(0x000000, 0);

  const scope = createResourceScope();
  const timer = new Timer();
  timer.connect(document);
  let ramps: Ramp[] = buildRamps(readToken);
  const passes = createPasses(scope, ramps);
  let targets: Targets | null = null;
  let grid: ArtGrid | null = null;
  let current: StageScene | null = null;
  let calibration: StageScene | null = null;
  const showcases = new Map<ShowcaseName, StageScene>();
  const lights = createStageLights();
  const pieces = createPieceCache(scope, () => ramps);
  let artCss = ART_CSS_PX;
  let lastSize: [number, number, [number, number] | null] | null = null;
  // Slate's room is near black: the lamp and the lantern light it (night); Parchment is dusk through the shoji.
  const isNight = (r: Ramp[]) => luminance(parseHex(r[rampIndex('room')]!.colors[0]!)!) < 0.05;
  lights.setNight(isNight(ramps));
  let slot: HTMLElement | null = null;
  let frames = 0;
  let lost = false;
  let visible = true;
  let dirty = false;
  let looping = false;
  let disposed = false;
  let duel: DuelScene | null = null;
  let table: TableScene | null = null;
  // The scene with a camera rig and motion of its own (the duel or the table), when it is the one on screen.
  const rigScene = (): DuelScene | TableScene | null => (current !== null && (current === duel || current === table) ? (current as DuelScene | TableScene) : null);
  let ambient = false;
  let beatMs = 240;
  let pointerAt: readonly [number, number] | null = null;
  // ---- Fase 6: tier, governor, frame times, dust, and the music's pulse. ----
  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null;
  const hardware = !isSoftwareRenderer(probe.probe?.ok ? probe.probe.renderer : '');
  let governor = createGovernor({ initial: initialTier({ deviceMemory }), mayReachHigh: hardware && (navigator.hardwareConcurrency ?? 0) >= 8, enabled: false });
  let tierFixed = true;
  let tier: Tier = governor.tier();
  const jsTimes: number[] = [];
  let lastTickAt: number | null = null;
  let peakDrawCalls = 0;
  let peakTriangles = 0;
  const runFrames: number[] = [];
  const runJs: number[] = [];
  const RUN_LIMIT = 20_000;
  let sinceReport = 0;
  let clock: (() => MusicClock | null) | null = null;
  let pulse = 0;
  const DUEL_HITS = drumHits('duel');
  const dust = buildDust({ scope, lights, pieces });
  const ambientOn = () => ambient && TIER_CONTENT[tier].ambient;
  const perfReport = (): PerfReport => ({
    tier,
    tierFixed,
    frameP95: governor.p95(),
    jsP95: percentile95(jsTimes),
    peakDrawCalls,
    peakTriangles,
    samples: jsTimes.length,
    runFrameP95: percentile95(runFrames),
    runJsP95: percentile95(runJs),
    runFrames: runFrames.length,
  });
  const applyTier = () => {
    const content = TIER_CONTENT[tier];
    passes.compositor.uniforms.uHalo!.value = content.halo ? 1 : 0;
    lights.setBlobLimit(content.blobs);
    placeDust();
    onEvent({ type: 'perf', perf: perfReport() });
    requestRender();
  };
  // The dust lives in whichever scene with a rig is on screen, only in Full and above the low tier.
  function placeDust(): void {
    const s = rigScene();
    if (s && dust.mesh.parent !== s.scene) s.scene.add(dust.mesh);
    dust.set(TIER_CONTENT[tier].dust, Boolean(s) && ambientOn());
  }
  let report: CameraReport = { shot: '', transition: 'none', busy: false };
  let sinceDraw = 0;
  const INFO_EVERY_MS = 250;
  let lastInfoAt = 0;
  let infoPending = false;
  // Ambient-only frames (breathing, parallax) are drawn at 30 fps: enough for a slow drift, half the GPU time.
  const AMBIENT_FRAME_MS = 1000 / 30;
  const reportCamera = (next: CameraReport) => {
    if (next.shot === report.shot && next.transition === report.transition && next.busy === report.busy) return;
    report = next;
    onEvent({ type: 'camera', camera: next });
  };

  const canRender = () => !disposed && !lost && slot !== null && visible && !document.hidden && targets !== null && current !== null;

  // The clash's screen effects in art pixels (doc 03 section 6): the ring and the flash are anchored to the point
  // of impact, projected through the shot's camera, and sized to the slot so they read the same at 320 and 1280.
  const projected = new Vector3();
  function applyEffects(): void {
    const u = passes.compositor.uniforms;
    const ring = u.uRing!.value as Vector4;
    const flash = u.uFlash!.value as Vector3;
    ring.set(0, 0, 0, 1);
    flash.set(0, 0, 0);
    u.uKento!.value = 0;
    // Fase 5: the room's palette state (the call phase one step darker, the tribunal 0..3).
    const room = current === table && table ? table.palette() : { dim: 0, tribunal: 0 };
    u.uRoomDim!.value = room.dim;
    u.uTribunal!.value = room.tribunal;
    const fx = current === duel ? duel?.effects() : null;
    if (!fx || !grid || !duel) return;
    const [w, h] = grid.art;
    const toArt = (world: Vector3) => {
      projected.copy(world).project(duel!.camera);
      return [Math.round((projected.x * 0.5 + 0.5) * w), Math.round((projected.y * 0.5 + 0.5) * h)] as const;
    };
    const unit = Math.max(4, Math.round(h / 10));
    if (fx.ring.step > 0) {
      const [x, y] = toArt(fx.ring.world);
      ring.set(x, y, fx.ring.step * unit, fx.ring.inward ? -1 : 1);
    }
    if (fx.flash) {
      const [x, y] = toArt(fx.flash);
      flash.set(x, y, Math.round(unit * 1.6));
    }
    u.uKento!.value = fx.kento ? 1 : 0;
  }

  function boundary(): void {
    const up = governor.boundary();
    if (up) {
      tier = up;
      applyTier();
    }
  }

    function draw(): void {
    if (!canRender() || !targets || !grid || !current) return;
    applyEffects();
    renderer.info.reset();
    renderer.setRenderTarget(targets.gbuffer);
    renderer.clear();
    renderer.render(current.scene, current.camera);
    passes.compositor.uniforms.tG!.value = targets.gbuffer.texture;
    passes.compositor.uniforms.tDepth!.value = targets.depth;
    renderer.setRenderTarget(targets.final);
    renderer.render(passes.compositeScene, passes.camera);
    passes.blit.uniforms.tFinal!.value = targets.final.texture;
    renderer.setRenderTarget(null);
    renderer.render(passes.blitScene, passes.camera);
    frames += 1;
    // Fase 6 (measured): the stage store feeds React (the Debug Drawer, every StageSlot); a report per frame re-rendered
    // the Arena 60 times a second during a clash. Four reports a second, and one when the loop stops, are enough.
    const at = performance.now();
    if (at - lastInfoAt >= INFO_EVERY_MS) {
      lastInfoAt = at;
      onEvent({ type: 'info', info: info() });
    } else infoPending = true;
  }

  // One frame of the duel's motion: objects (koma) and the camera (smooth). True while anything still moves.
  function animate(dtMs: number): boolean {
    const s = rigScene();
    if (!s) return false;
    const moving = s.step(dtMs);
    // Fase 6: the music's pulse and the dust, in Full only; the impact's flare in Full and Calm (doc 03 section 9.2).
    pulse = ambientOn() ? lanternPulse(clock?.() ?? null, DUEL_HITS, 1) : 0;
    if (ambientOn()) dust.step(performance.now(), dustSpeed(clock?.() ?? null));
    lights.setBoost(s === duel ? duel.flare() : 0, pulse);
    setLanternGlow({ scope, lights, pieces }, pulse);
    const pose = s.rig.update(dtMs, { ambient: ambientOn(), pointer: pointerAt, blocking: false });
    s.camera.position.set(...pose.position);
    s.camera.fov = pose.fov;
    s.camera.lookAt(...pose.target);
    s.camera.updateProjectionMatrix();
    const busy = moving || s.rig.busy();
    reportCamera({ shot: s.rig.shot(), transition: report.transition, busy });
    return busy;
  }

  function tick(time: number): void {
    const started = performance.now();
    timer.update(time);
    const dtMs = Math.min(100, timer.getDelta() * 1000);
    sinceDraw += dtMs;
    const busy = canRender() ? animate(dtMs) : false;
    const drift = ambientOn() && rigScene() !== null;
    let drew = false;
    if (canRender() && (dirty || busy || (drift && sinceDraw >= AMBIENT_FRAME_MS))) {
      dirty = false;
      sinceDraw = 0;
      draw();
      drew = true;
    }
    // Fase 6 (doc 04 section 3): frame intervals while the loop runs back to back, and the JS work of a drawn frame.
    if (lastTickAt !== null) {
      if (runFrames.length < RUN_LIMIT) runFrames.push(time - lastTickAt);
      const change = governor.sample(time - lastTickAt, started);
      if (change === 'flat') onEvent({ type: 'slow' });
      else if (change) {
        tier = change;
        applyTier();
      }
    }
    lastTickAt = time;
    if (drew) {
      jsTimes.push(performance.now() - started);
      if (runJs.length < RUN_LIMIT) runJs.push(jsTimes[jsTimes.length - 1]!);
      if (jsTimes.length > 120) jsTimes.shift();
      peakDrawCalls = Math.max(peakDrawCalls, renderer.info.render.calls);
      peakTriangles = Math.max(peakTriangles, renderer.info.render.triangles);
      if (++sinceReport >= 30) {
        sinceReport = 0;
        onEvent({ type: 'perf', perf: perfReport() });
      }
    }
    if (!canRender() || (!dirty && !busy && !drift)) {
      renderer.setAnimationLoop(null);
      looping = false;
      lastTickAt = null;
      onEvent({ type: 'perf', perf: perfReport() });
      if (infoPending) {
        infoPending = false;
        lastInfoAt = performance.now();
        onEvent({ type: 'info', info: info() });
      }
    }
  }

  function requestRender(): void {
    dirty = true;
    if (!looping && canRender()) {
      looping = true;
      renderer.setAnimationLoop(tick);
    }
  }

  function fitCamera(): void {
    if (!current || !grid) return;
    const aspect = grid.art[0] / grid.art[1];
    if (current.frame) current.frame(aspect);
    else {
      current.camera.aspect = aspect;
      current.camera.updateProjectionMatrix();
    }
  }

  function resize(cssW: number, cssH: number, devicePx: [number, number] | null): void {
    lastSize = [cssW, cssH, devicePx];
    const next = artGrid({ cssW, cssH, dpr: window.devicePixelRatio, devicePx, artCss });
    const sameArt = grid && grid.art[0] === next.art[0] && grid.art[1] === next.art[1];
    grid = next;
    if (!sameArt) {
      if (targets) releaseTargets(scope, targets);
      targets = createTargets(scope, next.art[0], next.art[1]);
    }
    renderer.setSize(next.device[0], next.device[1], false);
    passes.blit.uniforms.uArt!.value.set(next.art[0], next.art[1]);
    passes.blit.uniforms.uK!.value = next.k;
    passes.blit.uniforms.uOffset!.value.set(Math.floor(next.pad[0] / 2), Math.floor(next.pad[1] / 2));
    fitCamera();
    requestRender();
  }

  // The size in device pixels when the browser reports it (Chromium, Firefox); otherwise CSS px times the DPR.
  const resizeObserver = new ResizeObserver((entries) => {
    const entry = entries[entries.length - 1];
    if (!entry) return;
    const exact = entry.devicePixelContentBoxSize?.[0];
    resize(entry.contentRect.width, entry.contentRect.height, exact ? [exact.inlineSize, exact.blockSize] : null);
  });
  const intersection = new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting);
    if (visible && dirty) requestRender();
  });
  const onVisibility = () => {
    if (!document.hidden && dirty) requestRender();
  };
  document.addEventListener('visibilitychange', onVisibility);

  // A theme switch changes the room ramp (and the tokens the palette reads), never the meshes.
  const refreshPalette = () => {
    ramps = buildRamps(readToken);
    passes.setRamps(ramps);
    lights.setNight(isNight(ramps));
    requestRender();
  };
  const themeObserver = new MutationObserver(refreshPalette);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const colorScheme = matchMedia('(prefers-color-scheme: dark)');
  colorScheme.addEventListener('change', refreshPalette);

  // Docs/threejs-immersion/04 section 5. three listens too and rebuilds its own state on restore; the palette texture
  // keeps its bytes on the CPU, so it uploads again on the next frame.
  const onLost = (event: Event) => {
    event.preventDefault();
    lost = true;
    renderer.setAnimationLoop(null);
    looping = false;
    onEvent({ type: 'lost' });
  };
  const onRestored = () => {
    lost = false;
    passes.palette.needsUpdate = true;
    onEvent({ type: 'restored' });
    requestRender();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  function info(): RuntimeInfo {
    return {
      frames,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs?.length ?? 0,
      artSize: grid ? `${grid.art[0]}×${grid.art[1]} @${grid.k}` : '',
      live: scope.live(),
      pulse,
      perf: perfReport(),
    };
  }

  return {
    dock(next) {
      if (next === slot) return;
      resizeObserver.disconnect();
      intersection.disconnect();
      slot = next;
      if (!next) {
        canvas.remove();
        return;
      }
      next.append(canvas);
      try {
        resizeObserver.observe(next, { box: 'device-pixel-content-box' });
      } catch {
        resizeObserver.observe(next);
      }
      intersection.observe(next);
      requestRender();
    },
    show(name) {
      // The lamp hangs straight down except in the duel, which aims it at the seat that owes a move.
      (lights.uniforms.uLampDir!.value as { set(x: number, y: number, z: number): void }).set(0, -1, 0);
      if (name === 'duel') {
        duel ??= buildDuel({ scope, lights, pieces }, 1);
        current = duel;
      } else if (name === 'table') {
        table ??= buildTable({ scope, lights, pieces }, 2);
        current = table;
      } else if (name === 'calibration') {
        calibration ??= buildCalibration(scope);
        current = calibration;
      } else if (name) {
        let built = showcases.get(name);
        if (!built) {
          built = buildShowcase(name as ShowcaseName, { scope, lights, pieces });
          showcases.set(name, built);
        }
        current = built;
      } else {
        current = null;
      }
      lights.setBlobs(current?.blobs ?? []);
      placeDust();
      fitCamera();
      const s = rigScene();
      reportCamera(s ? { shot: s.rig.shot(), transition: 'cut', busy: s.rig.busy() } : { shot: '', transition: 'none', busy: false });
      requestRender();
    },
    hide(name) {
      if (current?.name !== name) return;
      this.show(null);
    },
    setTable(state) {
      table?.set(state, beatMs);
      // A hand settled: the only moment the tier may rise (doc 04 section 3).
      if (state?.beat.startsWith('hand_settled')) boundary();
      requestRender();
    },
    setDuel(state) {
      duel?.set(state, beatMs);
      requestRender();
    },
    setShot(name, ms, lean = 0) {
      const s = name.startsWith('table_') ? table : duel;
      if (!s) return;
      s.rig.setShot(name, ms, lean);
      if (current === s) reportCamera({ shot: name, transition: ms > 0 ? 'spring' : 'cut', busy: s.rig.busy() });
      requestRender();
    },
    setClash(state) {
      duel?.setClash(state);
      // A new round: the only moment the tier may rise.
      if (state === null) boundary();
      requestRender();
    },
    setAudioClock(next) {
      clock = next;
    },
    setAdaptive(on) {
      governor = createGovernor({ initial: tier, mayReachHigh: hardware && (navigator.hardwareConcurrency ?? 0) >= 8, enabled: on });
      tierFixed = !on;
      applyTier();
    },
    setTier(next) {
      governor.force(next);
      tier = next;
      tierFixed = true;
      jsTimes.length = 0;
      applyTier();
    },
    resetPerf() {
      jsTimes.length = 0;
      runFrames.length = 0;
      runJs.length = 0;
      peakDrawCalls = 0;
      peakTriangles = 0;
      governor = createGovernor({ initial: tier, mayReachHigh: hardware && (navigator.hardwareConcurrency ?? 0) >= 8, enabled: !tierFixed });
      onEvent({ type: 'perf', perf: perfReport() });
    },
    impulse(i, surface = 'duel') {
      const s = surface === 'table' ? table : duel;
      if (!s) return;
      if (i.punchDegrees !== 0) s.rig.punch(i.punchDegrees, i.holdMs, i.backMs);
      if (i.trauma > 0) s.rig.shake(i.trauma, i.shakeMs);
      requestRender();
    },
    setMotion(nextAmbient, nextBeat) {
      ambient = nextAmbient;
      beatMs = nextBeat;
      placeDust();
      if (!ambientOn()) {
        pulse = 0;
        lights.setBoost(0, 0);
        setLanternGlow({ scope, lights, pieces }, 0);
      }
      requestRender();
    },
    pointer(p) {
      pointerAt = p;
      if (ambient) requestRender();
    },
    setArtCss(px) {
      if (px === artCss) return;
      artCss = px;
      if (lastSize) resize(...lastSize);
    },
    async warmup() {
      const started = performance.now();
      calibration ??= buildCalibration(scope);
      // compileAsync needs KHR_parallel_shader_compile and logs a console warning without it (SwiftShader has none),
      // so fall back to the blocking compile there; either way no shader compiles in the middle of a clash.
      const parallel = gl.getExtension('KHR_parallel_shader_compile') !== null;
      for (const [scene, camera] of [
        [calibration.scene, calibration.camera],
        [passes.compositeScene, passes.camera],
        [passes.blitScene, passes.camera],
      ] as const) {
        if (parallel) await renderer.compileAsync(scene, camera);
        else renderer.compile(scene, camera);
      }
      return Math.round(performance.now() - started);
    },
    info,
    audit() {
      if (!targets || !grid || !current || lost) return null;
      dirty = false;
      const wasVisible = visible;
      visible = true;
      draw();
      visible = wasVisible;
      const [w, h] = grid.art;
      const pixels = new Uint8Array(w * h * 4);
      renderer.readRenderTargetPixels(targets.final, 0, 0, w, h, pixels);
      const seen = new Set<string>();
      for (let i = 0; i < pixels.length; i += 4) seen.add(hexOf(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!));
      const allowed = paletteSet(ramps);
      const colors = [...seen].sort();
      return { pixels: w * h, colors, outside: colors.filter((c) => !allowed.has(c)) };
    },
    sceneSummary() {
      return { scene: current?.name ?? null, objects: current?.objects ?? [] };
    },
    loseContext() {
      renderer.forceContextLoss();
    },
    restoreContext() {
      renderer.forceContextRestore();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      intersection.disconnect();
      themeObserver.disconnect();
      colorScheme.removeEventListener('change', refreshPalette);
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      timer.disconnect();
      timer.dispose();
      scope.dispose();
      renderer.dispose();
      canvas.remove();
      try {
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        // already gone
      }
    },
  };
}
