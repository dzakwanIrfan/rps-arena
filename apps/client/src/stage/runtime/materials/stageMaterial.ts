import { BufferAttribute, BufferGeometry, ShaderMaterial, Vector3, type IUniform } from 'three';
import type { ResourceScope } from '../../resources';
import { STAGE_FRAG, STAGE_VERT } from '../pipeline/shaders';

// ADR 015, docs/threejs-immersion/03 section 4: one shader for every scene object. The light uniforms are shared
// objects, so one theme switch relights the whole room. No shadow map (PCFSoftShadowMap is deprecated and warns):
// up to eight blob shadows on the surfaces that receive them.

export const FLAG_EMISSIVE = 1;
export const MAX_BLOBS = 8;

export interface StageLights {
  uniforms: Record<string, IUniform>;
  // Parchment is dusk light through the shoji; Slate is night, lit by the hanging lamp and the lantern.
  setNight(night: boolean): void;
  // Blob shadows as [x, z, radius] in cm; at most `max` of them (the quality tier: 8, 6, or 4).
  setBlobs(blobs: readonly [number, number, number][]): void;
  setBlobLimit(max: number): void;
  // Fase 6: the lamp's flare at an impact (0.3 = +30%) and the lantern's pulse in ramp steps (doc 03 section 9.2).
  setBoost(lamp: number, lantern: number): void;
}

export function createStageLights(): StageLights {
  const blobs = Array.from({ length: MAX_BLOBS }, () => new Vector3());
  const uniforms: Record<string, IUniform> = {
    uAmbient: { value: 0.6 },
    uSky: { value: 0.3 },
    uSkyDir: { value: new Vector3(0.25, 0.85, 0.45).normalize() },
    uLampPos: { value: new Vector3(0, 123, 0) },
    uLampDir: { value: new Vector3(0, -1, 0) },
    // cos of the inner and outer half angles of the lamp's pool.
    uLampCos: { value: [Math.cos(0.32), Math.cos(0.5)] },
    uLamp: { value: 0.35 },
    uLanternPos: { value: new Vector3(95, 110, -60) },
    uLantern: { value: 0.15 },
    uLanternRadius: { value: 160 },
    uBlobs: { value: blobs },
    uBlobCount: { value: 0 },
    uMid: { value: 0.62 },
    uContrast: { value: 0.9 },
  };
  let lampBase = 0.35;
  let lanternBase = 0.15;
  let boost = { lamp: 0, lantern: 0 };
  let blobLimit = MAX_BLOBS;
  const applyBoost = () => {
    uniforms.uLamp!.value = lampBase * (1 + boost.lamp);
    uniforms.uLantern!.value = Math.max(0, lanternBase * (1 + 0.3 * boost.lantern));
  };
  return {
    uniforms,
    setNight(night) {
      uniforms.uAmbient!.value = night ? 0.3 : 0.62;
      uniforms.uSky!.value = night ? 0.06 : 0.3;
      lampBase = night ? 0.8 : 0.35;
      lanternBase = night ? 0.45 : 0.15;
      applyBoost();
    },
    setBlobs(list) {
      const max = Math.min(MAX_BLOBS, blobLimit);
      list.slice(0, max).forEach(([x, z, r], i) => blobs[i]!.set(x, z, r));
      uniforms.uBlobCount!.value = Math.min(list.length, max);
    },
    setBlobLimit(max) {
      blobLimit = max;
    },
    setBoost(lamp, lantern) {
      if (lamp === boost.lamp && lantern === boost.lantern) return;
      boost = { lamp, lantern };
      applyBoost();
    },
  };
}

export interface MaterialOptions {
  object: number;
  flags?: number;
  receive?: boolean;
  weave?: number;
}

export function createStageMaterial(scope: ResourceScope, lights: StageLights, { object, flags = 0, receive = false, weave = 0 }: MaterialOptions): ShaderMaterial {
  return scope.track(
    new ShaderMaterial({
      uniforms: { ...lights.uniforms, uObject: { value: object }, uFlags: { value: flags }, uGlow: { value: 0 }, uReceive: { value: receive ? 1 : 0 }, uWeave: { value: weave } },
      vertexShader: STAGE_VERT,
      fragmentShader: STAGE_FRAG,
    }),
  );
}

// Gives a built three.js geometry the stage attributes: one ramp, and a base step that may vary per vertex (baked
// ambient occlusion). Indexed geometry is expanded so every builder merges with every other.
export function paint(geometry: BufferGeometry, ramp: number, base: number | ((x: number, y: number, z: number) => number)): BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  g.deleteAttribute('uv');
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const p = g.getAttribute('position');
  const ramps = new Float32Array(p.count).fill(ramp);
  const bases = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) bases[i] = typeof base === 'number' ? base : base(p.getX(i), p.getY(i), p.getZ(i));
  g.setAttribute('aRamp', new BufferAttribute(ramps, 1));
  g.setAttribute('aBase', new BufferAttribute(bases, 1));
  return g;
}
