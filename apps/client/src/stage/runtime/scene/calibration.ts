import { Mesh, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial } from 'three';
import { RAMP_ORDER } from '../../palette';
import type { ResourceScope } from '../../resources';
import { CALIBRATION_FRAG, GBUFFER_VERT } from '../pipeline/shaders';

// Dev only (the #__ui gallery card "Stage 3D (dev)"): a test chart, not decoration. One board per palette ramp, the
// light level running left to right across it, in three rows at different depths, so the palette, the dither, the
// outline between objects, and the pixel scale can all be checked by eye and by the palette audit. It never reaches
// the Arena (docs/threejs-immersion/05, Fase 1 Anti-Slop Checklist).

export interface StageScene {
  name: string;
  scene: Scene;
  camera: PerspectiveCamera;
  // What the scene holds, for window.__rpsStageDebug.sceneSummary().
  objects: string[];
}

export function buildCalibration(scope: ResourceScope): StageScene {
  const scene = new Scene();
  const camera = new PerspectiveCamera(28, 2, 0.1, 50);
  camera.position.set(0, 0, 9);
  camera.lookAt(0, 0, 0);
  const board = scope.track(new PlaneGeometry(1.9, 0.9));
  const objects: string[] = [];
  RAMP_ORDER.forEach((ramp, i) => {
    const material = scope.track(
      new ShaderMaterial({
        uniforms: { uRamp: { value: i }, uObject: { value: i + 1 }, uFlags: { value: 0 } },
        vertexShader: GBUFFER_VERT,
        fragmentShader: CALIBRATION_FRAG,
      }),
    );
    const mesh = new Mesh(board, material);
    const col = i % 3;
    const row = Math.floor(i / 3);
    // Rows step back in depth, so the depth term of the outline has something to find.
    mesh.position.set((col - 1) * 2.1, (1 - row) * 1.1, -row * 0.6);
    mesh.name = `calibration:${ramp}`;
    objects.push(mesh.name);
    scene.add(mesh);
  });
  return { name: 'calibration', scene, camera, objects };
}
