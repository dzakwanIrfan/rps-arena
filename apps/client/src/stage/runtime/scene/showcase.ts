import { BufferGeometry, ExtrudeGeometry, InstancedMesh, Matrix4, Mesh, Object3D, PerspectiveCamera, Quaternion, Scene, ShaderMaterial, Shape, Vector3 } from 'three';
import { CARD_BACK, CHIP, CLAW, COIN, GEODE, LOCK, OFUDA, PAPER, PAPER_CUT_A, PAPER_CUT_B, PLANE, ROCK, ROCK_SEALED, SCISSORS, SCISSORS_BROKEN, SCISSORS_CLOSED } from '../../../components/pixel-art/sprites';
import { rampIndex } from '../../palette';
import { ROOM, VOXEL_CM } from '../../roomKit';
import { createStageMaterial, paint } from '../materials/stageMaterial';
import type { PieceCache, PieceSpec } from './pieces';
import { buildIncense, buildLamp, buildLantern, buildRoom, incenseStepLength, TABLE_TOP, type Kit } from './room';

// ADR 015, Fase 2 (docs/threejs-immersion/05): the still scenes of the gallery card "Stage 3D (pending approval)",
// for the user to approve every 3D asset (R-23) before any of it reaches the Arena. No motion: the choreography is
// Fase 3 and 4. Every object stands in the room, on the table or the floor; nothing floats in a void.

export type ShowcaseName = 'room' | 'pieces' | 'props';

export interface StageScene {
  name: string;
  scene: Scene;
  camera: PerspectiveCamera;
  objects: string[];
  // Refits the camera to the slot's shape, so the subject fills it at any width.
  frame?(aspect: number): void;
  blobs?: [number, number, number][];
}

export interface ShowcaseKit extends Kit {
  pieces: PieceCache;
}

// The moves and their skins, as styles/pixel-art.css and components/pixel-art/skins.ts paint them.
export const MOVE: Record<'rock' | 'paper' | 'scissors', PieceSpec> = {
  rock: { sprite: ROCK, className: 'px-rock', profile: 'pillow' },
  paper: { sprite: PAPER, className: 'px-paper', profile: 'flat' },
  scissors: { sprite: SCISSORS, className: 'px-scissors', profile: 'handled' },
};
const ROWS: PieceSpec[][] = [
  [
    MOVE.rock,
    { sprite: ROCK, className: 'px-rock px-skin-gold', profile: 'pillow' },
    { sprite: ROCK, className: 'px-rock px-skin-moss', profile: 'pillow' },
    { sprite: GEODE, className: 'px-skin-geode', profile: 'pillow' },
    { sprite: ROCK_SEALED, className: 'px-rock px-rock-sealed', profile: 'pillow' },
    { sprite: OFUDA, className: 'px-ofuda', profile: 'flat' },
  ],
  [
    MOVE.paper,
    { sprite: PAPER, className: 'px-paper px-skin-map', profile: 'flat' },
    { sprite: PAPER, className: 'px-paper px-skin-leaf', profile: 'flat' },
    { sprite: PLANE, className: 'px-skin-plane', profile: 'flat' },
    { sprite: PAPER_CUT_A, className: 'px-paper', profile: 'flat' },
    { sprite: PAPER_CUT_B, className: 'px-paper', profile: 'flat' },
  ],
  [
    MOVE.scissors,
    { sprite: SCISSORS, className: 'px-scissors px-skin-garden', profile: 'handled' },
    { sprite: SCISSORS, className: 'px-scissors px-skin-gold-scissors', profile: 'handled' },
    { sprite: CLAW, className: 'px-skin-crab', profile: 'handled' },
    { sprite: SCISSORS_CLOSED, className: 'px-scissors', profile: 'handled' },
    { sprite: SCISSORS_BROKEN, className: 'px-scissors', profile: 'handled' },
  ],
];

let nextId = 20;
const id = () => {
  nextId = nextId >= 99 ? 20 : nextId + 1;
  return nextId;
};

// A sprite piece standing on a surface at height y (its empty bottom rows do not lift it), facing the camera.
export function standing(kit: ShowcaseKit, spec: PieceSpec, x: number, y: number, z: number, cm = VOXEL_CM): Mesh {
  const g = kit.pieces.geometry(spec);
  if (!g.boundingBox) g.computeBoundingBox();
  const m = new Mesh(g, createStageMaterial(kit.scope, kit.lights, { object: id() }));
  m.scale.setScalar(cm);
  m.position.set(x, y - g.boundingBox!.min.y * cm, z);
  m.name = `piece:${spec.sprite.name}|${spec.className}`;
  return m;
}

// A sprite lying flat on a surface (a card, a chip), its top toward the camera's side of the table.
export function lying(kit: ShowcaseKit, spec: PieceSpec, x: number, y: number, z: number, cm: number): Mesh {
  const g = kit.pieces.geometry(spec);
  if (!g.boundingBox) g.computeBoundingBox();
  const m = new Mesh(g, createStageMaterial(kit.scope, kit.lights, { object: id() }));
  m.scale.setScalar(cm);
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y + g.boundingBox!.max.z * cm, z);
  m.name = `card:${spec.sprite.name}|${spec.className}`;
  return m;
}

// A face-up card: a washi slab with the move in relief on it.
function faceCard(kit: ShowcaseKit, spec: PieceSpec, x: number, z: number): Object3D {
  const c = ROOM.card;
  const s = new Shape();
  s.moveTo(-c.width / 2, -c.height / 2);
  s.lineTo(c.width / 2, -c.height / 2);
  s.lineTo(c.width / 2, c.height / 2);
  s.lineTo(-c.width / 2, c.height / 2);
  const slabGeometry = new ExtrudeGeometry(s, { depth: c.thickness, bevelEnabled: false });
  slabGeometry.rotateX(-Math.PI / 2);
  const slab = new Mesh(kit.scope.track(paint(slabGeometry, rampIndex('paper'), 1)), createStageMaterial(kit.scope, kit.lights, { object: id() }));
  slab.position.set(x, TABLE_TOP, z);
  slab.name = `card:face|${spec.className}`;
  slab.add(lying(kit, spec, 0, c.thickness, 0, 0.3));
  return slab;
}

// A stack of chips: one InstancedMesh, one draw call, one instance per chip.
function chipStack(kit: ShowcaseKit, count: number, x: number, z: number): InstancedMesh {
  const g: BufferGeometry = kit.pieces.geometry({ sprite: CHIP, className: 'px-chip', profile: 'thick' });
  const stack = new InstancedMesh(g, createStageMaterial(kit.scope, kit.lights, { object: id() }), count);
  const cm = ROOM.chip.diameter / CHIP.w;
  const flat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
  const m = new Matrix4();
  for (let i = 0; i < count; i++) {
    // Each chip a little off the one below, the way a hand stacks them.
    m.compose(new Vector3(x + ((i * 7) % 3) * 0.15 - 0.15, TABLE_TOP + 0.5 * (i + 1), z + ((i * 5) % 3) * 0.15 - 0.15), flat, new Vector3(cm, cm, cm));
    stack.setMatrixAt(i, m);
  }
  stack.instanceMatrix.needsUpdate = true;
  stack.computeBoundingSphere();
  stack.name = `chips:${count}`;
  return stack;
}

// Chips the way a player keeps them: short piles of five, side by side, not one tall column.
function chipPiles(kit: ShowcaseKit, count: number, x: number, z: number): InstancedMesh[] {
  const piles: InstancedMesh[] = [];
  for (let i = 0; i * 5 < count; i++) piles.push(chipStack(kit, Math.min(5, count - i * 5), x + (i % 2) * 3.6, z + Math.floor(i / 2) * 3.6));
  return piles;
}

function fitCamera(camera: PerspectiveCamera, target: Vector3, dir: Vector3, width: number, height: number, aspect: number): void {
  const half = Math.tan((camera.fov * Math.PI) / 360);
  const distance = Math.max(height / 2 / half, width / 2 / (half * aspect));
  camera.aspect = aspect;
  camera.position.copy(target).addScaledVector(dir, distance);
  camera.lookAt(target);
  camera.updateProjectionMatrix();
}

function scene(name: string, objects: Object3D[], camera: PerspectiveCamera, frame: StageScene['frame'], blobs: StageScene['blobs']): StageScene {
  const s = new Scene();
  s.add(...objects);
  const names: string[] = [];
  s.traverse((o) => {
    if (o.name) names.push(o.name);
  });
  return { name, scene: s, camera, objects: names, frame, blobs };
}

// The room, the lamp, and the lantern are built once per kit; each scene gets clones that share their geometry and
// materials, so three scenes cost one room's GPU memory.
const shared = new WeakMap<PieceCache, { room: Object3D; lamp: Mesh; lantern: Mesh }>();
export function sharedParts(kit: ShowcaseKit) {
  let parts = shared.get(kit.pieces);
  if (!parts) {
    const lantern = buildLantern(kit, 16);
    // Hanging at the back corner of the table, inside every frame.
    lantern.position.set(78, TABLE_TOP + 14, -46);
    parts = { room: buildRoom(kit), lamp: buildLamp(kit, 15), lantern };
    shared.set(kit.pieces, parts);
  }
  return { room: parts.room.clone(), lamp: parts.lamp.clone(), lantern: parts.lantern.clone() };
}

// Fase 6: the chochin's pulse on the taiko, in ramp steps. Every scene's lantern is a clone sharing one material.
export function setLanternGlow(kit: ShowcaseKit, steps: number): void {
  const lantern = shared.get(kit.pieces)?.lantern;
  if (lantern) (lantern.material as ShaderMaterial).uniforms.uGlow!.value = steps * 0.17;
}

export function buildShowcase(name: ShowcaseName, kit: ShowcaseKit): StageScene {
  const camera = new PerspectiveCamera(26, 2, 5, 2000);
  const { room, lamp, lantern } = sharedParts(kit);

  if (name === 'room') {
    // The duel seen from the side, the way the classic duel will play it: you on the left, the opponent on the right.
    const you = standing(kit, MOVE.rock, -30, TABLE_TOP, 4);
    const them = standing(kit, MOVE.scissors, 30, TABLE_TOP, 4);
    const back = lying(kit, { sprite: CARD_BACK, className: 'px-card-back', profile: 'flat' }, 30, TABLE_TOP, 22, 0.5);
    const face = faceCard(kit, MOVE.rock, -30, 22);
    const incense = buildIncense(kit, 17);
    incense.position.set(0, TABLE_TOP, -24);
    // Framed on the table, not the whole room, so the pieces stay big enough to read (doc 03 section 1).
    const target = new Vector3(0, TABLE_TOP + 8, 0);
    const dir = new Vector3(0, 0.36, 1).normalize();
    return scene(
      'room',
      [room, lamp, lantern, you, them, back, face, incense, ...chipPiles(kit, 20, -50, 12), ...chipPiles(kit, 20, 46, 12)],
      camera,
      (aspect) => fitCamera(camera, target, dir, aspect >= 2 ? 190 : 110, aspect >= 2 ? 64 : 48, aspect),
      [
        [-30, 4, 7],
        [30, 4, 7],
        [-46, 12, 6],
        [50, 12, 6],
      ],
    );
  }

  if (name === 'pieces') {
    // Every piece and skin on the table top, three rows: rock, paper, scissors; clash frames at the end of each row.
    const objects: Object3D[] = [room, lamp];
    const target = new Vector3(0, TABLE_TOP + 6, 0);
    const dir = new Vector3(0, 0.9, 1).normalize();
    // A display, not play: each piece leans back to face the camera, so its sprite face is read whole.
    const lean = -Math.atan2(dir.y, dir.z);
    ROWS.forEach((row, r) =>
      row.forEach((spec, c) => {
        const piece = standing(kit, spec, (c - (row.length - 1) / 2) * 17, TABLE_TOP, (r - 1) * 19);
        piece.rotation.x = lean;
        objects.push(piece);
      }),
    );
    return scene('pieces', objects, camera, (aspect) => fitCamera(camera, target, dir, 112, 62, aspect), []);
  }

  // props: the phase clock at its ten lengths, the cards, the lock, the chips, and a coin; the lantern behind.
  const objects: Object3D[] = [room, lamp, lantern];
  for (let step = 10; step >= 1; step--) {
    const koro = buildIncense(kit, 30 + step, incenseStepLength(step));
    koro.position.set((10 - step - 4.5) * 11.5, TABLE_TOP, -22);
    objects.push(koro);
  }
  objects.push(lying(kit, { sprite: CARD_BACK, className: 'px-card-back', profile: 'flat' }, -36, TABLE_TOP, 4, 0.5));
  (['rock', 'paper', 'scissors'] as const).forEach((move, i) => objects.push(faceCard(kit, MOVE[move], -22 + i * 11, 4)));
  objects.push(standing(kit, { sprite: LOCK, className: 'px-lock', profile: 'thick' }, 22, TABLE_TOP, 4, 0.5));
  objects.push(...chipPiles(kit, 12, 32, 18));
  objects.push(standing(kit, { sprite: COIN, className: 'px-coin', profile: 'thick' }, 40, TABLE_TOP, 6, 0.3));
  const target = new Vector3(0, TABLE_TOP + 8, -4);
  const dir = new Vector3(0, 0.75, 1).normalize();
  return scene('props', objects, camera, (aspect) => fitCamera(camera, target, dir, 124, 70, aspect), [[36, 18, 6]]);
}
