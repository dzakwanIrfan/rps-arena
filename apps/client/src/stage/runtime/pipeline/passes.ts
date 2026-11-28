import {
  BufferGeometry,
  DataTexture,
  DepthTexture,
  Float32BufferAttribute,
  Mesh,
  NearestFilter,
  NoColorSpace,
  OrthographicCamera,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  UnsignedIntType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from 'three';
import { paletteTextureData, rampIndex, type Ramp } from '../../palette';
import type { ResourceScope } from '../../resources';
import { BLIT_FRAG, COMPOSITOR_FRAG, FULLSCREEN_VERT } from './shaders';

// ADR 015, docs/threejs-immersion/03 section 3: the G-buffer and final targets, and the two full-screen passes
// (compositor at art resolution, blit to the canvas). Every GPU object goes through the scope.

export interface Targets {
  gbuffer: WebGLRenderTarget;
  depth: DepthTexture;
  final: WebGLRenderTarget;
}

// Data, not colour: nearest sampling, no mipmaps, no colour space.
const DATA = { minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false, format: RGBAFormat, type: UnsignedByteType, colorSpace: NoColorSpace } as const;

export function createTargets(scope: ResourceScope, w: number, h: number): Targets {
  const depth = scope.track(new DepthTexture(w, h, UnsignedIntType));
  depth.minFilter = NearestFilter;
  depth.magFilter = NearestFilter;
  const gbuffer = scope.track(new WebGLRenderTarget(w, h, { ...DATA, depthBuffer: true, depthTexture: depth }));
  const final = scope.track(new WebGLRenderTarget(w, h, { ...DATA, depthBuffer: false }));
  return { gbuffer, depth, final };
}

export function releaseTargets(scope: ResourceScope, t: Targets): void {
  scope.release(t.final);
  scope.release(t.gbuffer);
  scope.release(t.depth);
}

export interface Passes {
  palette: DataTexture;
  compositor: ShaderMaterial;
  blit: ShaderMaterial;
  compositeScene: Scene;
  blitScene: Scene;
  camera: OrthographicCamera;
  setRamps(ramps: readonly Ramp[]): void;
}

const srgb = (hex: string): Vector3 => {
  const n = Number.parseInt(hex.slice(1), 16);
  return new Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

export function createPasses(scope: ResourceScope, ramps: readonly Ramp[]): Passes {
  const initial = paletteTextureData(ramps);
  const palette = scope.track(new DataTexture(new Uint8Array(initial.data), initial.width, initial.height, RGBAFormat, UnsignedByteType));
  palette.minFilter = NearestFilter;
  palette.magFilter = NearestFilter;
  palette.generateMipmaps = false;
  palette.colorSpace = NoColorSpace;
  palette.needsUpdate = true;

  const triangle = scope.track(new BufferGeometry());
  triangle.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  triangle.setAttribute('uv', new Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));

  const compositor = scope.track(
    new ShaderMaterial({
      uniforms: {
        tG: { value: null },
        tDepth: { value: null },
        tPalette: { value: palette },
        uSteps: { value: initial.steps },
        uRoom: { value: rampIndex('room') },
        uInk: { value: rampIndex('ink') },
        uPaper: { value: rampIndex('paper') },
        uAsh: { value: rampIndex('ash') },
        uTerracotta: { value: rampIndex('terracotta') },
        uRing: { value: new Vector4(0, 0, 0, 1) },
        uFlash: { value: new Vector3() },
        uKento: { value: 0 },
        uRoomDim: { value: 0 },
        uTribunal: { value: 0 },
        uHalo: { value: 1 },
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITOR_FRAG,
      depthTest: false,
      depthWrite: false,
    }),
  );
  const blit = scope.track(
    new ShaderMaterial({
      uniforms: { tFinal: { value: null }, uArt: { value: new Vector2(1, 1) }, uK: { value: 1 }, uOffset: { value: new Vector2() }, uBg: { value: new Vector3() } },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLIT_FRAG,
      depthTest: false,
      depthWrite: false,
    }),
  );
  const fullscreen = (material: ShaderMaterial) => {
    const scene = new Scene();
    const mesh = new Mesh(triangle, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return scene;
  };

  const passes: Passes = {
    palette,
    compositor,
    blit,
    compositeScene: fullscreen(compositor),
    blitScene: fullscreen(blit),
    camera: new OrthographicCamera(-1, 1, 1, -1, 0, 1),
    setRamps(next) {
      const data = paletteTextureData(next);
      (palette.image.data as Uint8Array).set(data.data);
      palette.needsUpdate = true;
      compositor.uniforms.uSteps!.value = data.steps;
      (blit.uniforms.uBg!.value as Vector3).copy(srgb(next[rampIndex('room')]!.colors[0]!));
    },
  };
  passes.setRamps(ramps);
  return passes;
}
