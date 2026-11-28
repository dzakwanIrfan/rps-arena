import { InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { KOMA_MS } from '../../choreo/clash3d';
import { ROOM } from '../../roomKit';
import { createStageMaterial } from '../materials/stageMaterial';
import { DOT } from './clashLayer';
import type { ShowcaseKit } from './showcase';

// ADR 015, docs/threejs-immersion/03 section 9 and 04 section 3, Fase 6: dust drifting in the hanging lamp's light.
// Ambient life, so Stage motion Full only (Calm, reduced motion, and the low tier hide it); how many motes comes from
// the tier (high 128, medium 64). One InstancedMesh (one draw call) of single paper voxels, the same geometry as the
// clash's paper flecks, so it costs no geometry of its own. Motes move on koma steps, like every object on the stage.

export const DUST_LIMIT = 128;
const CONE_RADIUS = 34;
const LOW = ROOM.table.height + 10;
const HIGH = ROOM.table.height + ROOM.lamp.above - 6;
const MOTE_CM = 0.45;

export interface Dust {
  mesh: InstancedMesh;
  // How many motes, and whether they show at all (Full and not the low tier).
  set(count: number, visible: boolean): void;
  // Places the motes at `nowMs`; speed 1 is the room's own drift (1.1 while the duel's taiko plays).
  step(nowMs: number, speed: number): void;
}

// A small seeded hash: every mote has its own place in the cone and its own slow orbit.
const rand = (i: number, k: number) => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export function buildDust(kit: ShowcaseKit): Dust {
  const spec = { sprite: DOT, className: 'px-paper', profile: 'flat' as const };
  const mesh = new InstancedMesh(kit.pieces.geometry(spec), createStageMaterial(kit.scope, kit.lights, { object: 62 }), DUST_LIMIT);
  mesh.name = 'fx:dust';
  mesh.count = 0;
  mesh.visible = false;
  mesh.frustumCulled = false;
  const m = new Matrix4();
  const p = new Vector3();
  const q = new Quaternion();
  const s = new Vector3(MOTE_CM, MOTE_CM, MOTE_CM);
  let drift = 0;
  let last: number | null = null;
  return {
    mesh,
    set(count, visible) {
      mesh.count = Math.max(0, Math.min(DUST_LIMIT, count));
      mesh.visible = visible && mesh.count > 0;
    },
    step(nowMs, speed) {
      if (!mesh.visible) {
        last = null;
        return;
      }
      // The piece cache is an LRU: ask it again, so the mesh never keeps an evicted geometry.
      mesh.geometry = kit.pieces.geometry(spec);
      // Drift time advances with the speed, on whole koma steps.
      if (last !== null) drift += (nowMs - last) * speed;
      last = nowMs;
      const t = Math.floor(drift / KOMA_MS) * KOMA_MS;
      for (let i = 0; i < mesh.count; i++) {
        const r = CONE_RADIUS * Math.sqrt(rand(i, 1)) * (0.6 + 0.4 * ((HIGH - (LOW + (HIGH - LOW) * rand(i, 2))) / (HIGH - LOW)));
        const a = rand(i, 3) * Math.PI * 2 + t * 0.00004 * (0.5 + rand(i, 4));
        // Rising slowly, looping back to the bottom of the cone.
        const y = LOW + (((rand(i, 2) * (HIGH - LOW)) + t * 0.0012 * (0.4 + rand(i, 5))) % (HIGH - LOW));
        p.set(Math.cos(a) * r, y, Math.sin(a) * r);
        m.compose(p, q, s);
        mesh.setMatrixAt(i, m);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
