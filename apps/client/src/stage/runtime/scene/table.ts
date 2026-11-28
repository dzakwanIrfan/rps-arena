import type { Move } from '@rps-arena/shared/types';
import { BoxGeometry, BufferGeometry, ExtrudeGeometry, Group, InstancedMesh, Matrix4, Mesh, Object3D, PerspectiveCamera, Quaternion, Scene, ShaderMaterial, Shape, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CARD_BACK, CHIP, COIN } from '../../../components/pixel-art/sprites';
import { createRig, type Rig } from '../../camera/rig';
import { KOMA_MS } from '../../choreo/clash3d';
import {
  CARD_SCALE,
  cardAt,
  chipPoses,
  chipsFlying,
  CHIP_LIMIT,
  FLIP_DONE_MS,
  flipAngle,
  INCENSE_AT,
  SEAT_Z,
  TRAY,
  TRIBUNAL_MAX,
  TRIBUNAL_STEP_MS,
  tribunalLevel,
  type Side,
  type TableStage3D,
} from '../../choreo/table3d';
import { rampIndex } from '../../palette';
import { ROOM } from '../../roomKit';
import { createStageMaterial, paint } from '../materials/stageMaterial';
import type { PieceSpec } from './pieces';
import { buildIncenseClock, TABLE_TOP } from './room';
import { MOVE, sharedParts, type ShowcaseKit, type StageScene } from './showcase';

// ADR 015, docs/threejs-immersion/02 sections 6.2 and 7 and 03 section 8: the Liar's Table, seen from behind your seat.
// Every piece is an approved asset (Fase 2): the washi cards with the move sprites, the card back, the terracotta
// chips (one instance each), the koro as the phase clock, and the coin. What is shown comes from the table director,
// which follows the DOM board's own rules (table/tableCards.ts); objects move on koma (12 poses a second).

const FLAG_MINE = 2;
const FLAG_ASH = 4;
const SIDES: readonly Side[] = ['you', 'them'];
const SLOTS = ['claim', 'lock'] as const;
type Slot = (typeof SLOTS)[number];

export interface TableScene extends StageScene {
  rig: Rig;
  set(state: TableStage3D | null, beatMs: number): void;
  // The room's palette state for the compositor: steps darker (dim) and the tribunal level 0..3.
  palette(): { dim: number; tribunal: number };
  step(dtMs: number): boolean;
}

interface Tween {
  from: number;
  to: number;
  start: number;
  ms: number;
}
function at(t: Tween, now: number): number {
  if (t.ms <= 0) return t.to;
  const k = Math.min(1, Math.max(0, (Math.floor((now - t.start) / KOMA_MS) * KOMA_MS) / t.ms));
  return t.from + (t.to - t.from) * k;
}
const tweenDone = (t: Tween, now: number) => t.ms <= 0 || now - t.start >= t.ms;

let ids = 60;
const nextId = () => (ids = ids >= 99 ? 60 : ids + 1);

export function buildTable(kit: ShowcaseKit, seed: number): TableScene {
  const scene = new Scene();
  const camera = new PerspectiveCamera(26, 2, 5, 2000);
  const rig = createRig(seed);
  const { room, lamp, lantern } = sharedParts(kit);
  // The two players sit across the table's long sides here (the duel seats them at its ends): the same cushions,
  // turned a quarter and moved in to the table's depth.
  const z = ROOM.zabuton;
  const across = ROOM.table.depth / 2 + z.gap + z.depth / 2;
  const atEnd = ROOM.table.width / 2 + z.gap + z.width / 2;
  room.traverse((o) => {
    if (o.name === 'room:zabuton-you' || o.name === 'room:zabuton-them') {
      o.rotation.y = Math.PI / 2;
      o.position.z = o.name.endsWith('you') ? across - atEnd : atEnd - across;
    }
  });
  scene.add(room, lamp, lantern);

  // ---- Cards: one washi slab geometry for all four; the move sprites and the card back from the piece cache. ----
  const c = ROOM.card;
  const slabShape = new Shape();
  slabShape.moveTo(-c.width / 2, -c.height / 2);
  slabShape.lineTo(c.width / 2, -c.height / 2);
  slabShape.lineTo(c.width / 2, c.height / 2);
  slabShape.lineTo(-c.width / 2, c.height / 2);
  const slabGeometry = new ExtrudeGeometry(slabShape, { depth: c.thickness, bevelEnabled: false });
  slabGeometry.rotateX(-Math.PI / 2);
  const slab = kit.scope.track(paint(slabGeometry, rampIndex('paper'), 1));
  // A thin frame around a claim: sage for HONEST, ochre for BLUFF, paper for the rim light on their claim.
  const frameOf = (ramp: number, base: number): BufferGeometry => {
    const w = c.width + 0.8;
    const h = c.height + 0.8;
    const bar = (bw: number, bd: number, x: number, zz: number) => new BoxGeometry(bw, 0.2, bd).translate(x, c.thickness + 0.1, zz);
    const parts = [bar(w, 0.4, 0, -h / 2), bar(w, 0.4, 0, h / 2), bar(0.4, h, -w / 2, 0), bar(0.4, h, w / 2, 0)].map((g) => paint(g, ramp, base));
    return kit.scope.track(mergeGeometries(parts)!);
  };
  const frames = { honest: frameOf(rampIndex('sage'), 1), bluff: frameOf(rampIndex('ochre'), 1), rim: frameOf(rampIndex('paper'), 1) };
  const material = (flags = 0) => createStageMaterial(kit.scope, kit.lights, { object: nextId(), flags });
  const flags = (o: Object3D, value: number) =>
    o.traverse((m) => {
      if ((m as Mesh).isMesh) ((m as Mesh).material as ShaderMaterial).uniforms.uFlags!.value = value;
    });

  const SPRITE_CM = 0.3;
  const BACK_SPEC: PieceSpec = { sprite: CARD_BACK, className: 'px-card-back', profile: 'flat' };
  // The piece cache is an LRU: a sprite mesh asks it again on every use, so it never keeps an evicted geometry.
  const spriteMesh = (spec: PieceSpec, name: string): Mesh => {
    const g = kit.pieces.geometry(spec);
    if (!g.boundingBox) g.computeBoundingBox();
    const m = new Mesh(g, material());
    m.scale.setScalar(SPRITE_CM);
    m.rotation.x = -Math.PI / 2;
    m.userData.spec = spec;
    m.name = name;
    return m;
  };
  const refresh = (m: Mesh) => {
    m.geometry = kit.pieces.geometry(m.userData.spec as PieceSpec);
  };

  interface CardSlot {
    root: Group;
    flipper: Group;
    back: Mesh;
    faces: Map<Move, Mesh>;
    stamps: Record<'honest' | 'bluff' | 'rim', Mesh>;
    flipFrom: number | null;
    shown: string;
  }
  const slots = new Map<string, CardSlot>();
  for (const side of SIDES) {
    for (const which of SLOTS) {
      const root = new Group();
      const p = cardAt(side, which);
      root.position.set(p.x, TABLE_TOP, p.z);
      root.scale.setScalar(CARD_SCALE);
      const flipper = new Group();
      const paperSlab = new Mesh(slab, material());
      flipper.add(paperSlab);
      // The back faces the table while the card lies face up; turning the card over shows it.
      const back = spriteMesh(BACK_SPEC, `card:${side}-${which}-back`);
      // Turned +90 degrees about x the sprite's front faces down; its top sits just under the slab.
      back.rotation.x = Math.PI / 2;
      back.scale.setScalar(c.width / CARD_BACK.w);
      back.position.y = back.geometry.boundingBox!.min.z * back.scale.x - 0.01;
      flipper.add(back);
      root.add(flipper);
      const stamps = {
        honest: new Mesh(frames.honest, material()),
        bluff: new Mesh(frames.bluff, material()),
        rim: new Mesh(frames.rim, material()),
      };
      for (const s of Object.values(stamps)) {
        s.visible = false;
        root.add(s);
      }
      root.visible = false;
      scene.add(root);
      slots.set(`${side}-${which}`, { root, flipper, back, faces: new Map(), stamps, flipFrom: null, shown: '' });
    }
  }
  // A face is built the first time that move is shown in that slot: never before the director may show it.
  const faceFor = (slot: CardSlot, side: Side, which: Slot, move: Move): Mesh => {
    let m = slot.faces.get(move);
    if (!m) {
      m = spriteMesh(MOVE[move], `card:${side}-${which}-${move}`);
      m.position.y = c.thickness - m.geometry.boundingBox!.min.z * SPRITE_CM + 0.01;
      slot.flipper.add(m);
      slot.faces.set(move, m);
    } else refresh(m);
    return m;
  };

  // ---- Chips: one InstancedMesh, one draw call, one instance per chip. ----
  const chipGeometry = kit.pieces.geometry({ sprite: CHIP, className: 'px-chip', profile: 'thick' });
  const chips = new InstancedMesh(chipGeometry, material(), CHIP_LIMIT);
  chips.count = 0;
  chips.frustumCulled = false;
  const chipCm = ROOM.chip.diameter / CHIP.w;
  const chipFlat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
  const chipScale = new Vector3(chipCm, chipCm, chipCm);
  const matrix = new Matrix4();
  const position = new Vector3();
  scene.add(chips);

  // ---- The phase clock and the coin. ----
  const incense = buildIncenseClock(kit, 30);
  incense.group.position.set(INCENSE_AT.x, TABLE_TOP, INCENSE_AT.z);
  incense.group.visible = false;
  scene.add(incense.group);
  const coin = spriteMesh({ sprite: COIN, className: 'px-coin', profile: 'thick' }, 'coin');
  coin.rotation.x = 0;
  coin.visible = false;
  scene.add(coin);

  let now = 0;
  let beatMs = 240;
  let state: TableStage3D | null = null;
  let beatStart = 0;
  let aim: Tween = { from: SEAT_Z.you, to: SEAT_Z.you, start: 0, ms: 0 };
  let aimX: Tween = { from: 0, to: 0, start: 0, ms: 0 };
  let tribunal = { from: 0, to: 0, since: 0 };
  let coinSince: number | null = null;
  const lampPos = new Vector3();
  const lampDir = new Vector3();

  const placeCards = () => {
    for (const side of SIDES) {
      const cards = state?.cards[side] ?? null;
      for (const which of SLOTS) {
        const slot = slots.get(`${side}-${which}`)!;
        const card = cards?.[which] ?? null;
        slot.root.visible = Boolean(card && card.state !== 'empty');
        if (!card || card.state === 'empty') continue;
        refresh(slot.back);
        const move = card.state === 'up' ? card.move : null;
        for (const [m, mesh] of slot.faces) mesh.visible = m === move;
        if (move) faceFor(slot, side, which, move).visible = true;
        // A lock turning over (cards_flip): yours first, theirs 60 ms later; otherwise the card lies as it is.
        const flipping = which === 'lock' && slot.flipFrom !== null;
        slot.flipper.rotation.z = flipping ? flipAngle(now - slot.flipFrom!, side === 'you' ? 0 : 60, beatMs) : move ? 0 : Math.PI;
        const stamp = which === 'claim' ? card.stamp : null;
        slot.stamps.honest.visible = stamp === 'honest';
        slot.stamps.bluff.visible = stamp === 'bluff';
        slot.stamps.rim.visible = side === 'them' && which === 'claim' && Boolean(state?.rim) && !stamp;
        const lost = state?.outcome === (side === 'you' ? 'lose' : 'win');
        flags(slot.root, (side === 'you' ? FLAG_MINE : 0) + (lost ? FLAG_ASH : 0));
      }
    }
  };

  const placeChips = () => {
    chips.geometry = kit.pieces.geometry({ sprite: CHIP, className: 'px-chip', profile: 'thick' });
    const poses = state ? chipPoses(state.chips, state.transfer, now - beatStart, 60) : [];
    chips.count = poses.length;
    poses.forEach((p, i) => {
      matrix.compose(position.set(p.x, p.y, p.z), chipFlat, chipScale);
      chips.setMatrixAt(i, matrix);
    });
    chips.instanceMatrix.needsUpdate = true;
    chips.name = state ? `chips:${state.chips.you}-${state.chips.them}` : 'chips:none';
  };

  const apply = () => {
    placeCards();
    placeChips();
    incense.group.visible = Boolean(state?.incense);
    if (state?.incense) incense.set(state.incense.length, state.incense.urgent);
    coin.visible = coinSince !== null;
    if (coinSince !== null) {
      const steps = Math.min(4, Math.floor((now - coinSince) / KOMA_MS));
      const g = coin.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      coin.position.set(TRAY.you.x - 9, TABLE_TOP - g.boundingBox!.min.y * SPRITE_CM + 8 * (1 - steps / 4), TRAY.you.z);
    }
    lampPos.copy(kit.lights.uniforms.uLampPos!.value as Vector3);
    lampDir.set(at(aimX, now), TABLE_TOP, at(aim, now)).sub(lampPos).normalize();
    (kit.lights.uniforms.uLampDir!.value as Vector3).copy(lampDir);
    const blobs: [number, number, number][] = [];
    for (const slot of slots.values()) if (slot.root.visible) blobs.push([slot.root.position.x, slot.root.position.z, 6]);
    if (state && state.chips.you > 0) blobs.push([TRAY.you.x, TRAY.you.z, 5]);
    if (state && state.chips.them > 0) blobs.push([TRAY.them.x, TRAY.them.z, 5]);
    if (incense.group.visible) blobs.push([INCENSE_AT.x, INCENSE_AT.z, 4]);
    kit.lights.setBlobs(blobs);
  };

  // Where the lamp's pool goes: the accused claim in a tribunal, their claim while you decide on it, the winner at
  // the end, otherwise whoever still owes this phase an action (the middle when nobody does).
  const aimFor = (s: TableStage3D): [number, number] => {
    if (s.tribunal) {
      const p = cardAt(s.tribunal, 'claim');
      return [p.x, p.z];
    }
    if (s.outcome) return [0, s.outcome === 'win' ? SEAT_Z.you : s.outcome === 'lose' ? SEAT_Z.them : 0];
    if (s.dim && s.cards.them) {
      const p = cardAt('them', 'claim');
      return [p.x, p.z];
    }
    return [0, SEAT_Z[s.spotlight]];
  };

  const tribunalNow = () => tribunalLevel(tribunal.from, tribunal.to, now - tribunal.since, beatMs > 0 ? TRIBUNAL_STEP_MS : 0);

  const table: TableScene = {
    name: 'table',
    scene,
    camera,
    rig,
    get objects() {
      const names: string[] = [];
      scene.traverseVisible((o) => {
        if (o.name) names.push(o.name);
      });
      return names;
    },
    frame(aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      rig.setAspect(aspect);
    },
    set(next, ms) {
      const before = state;
      beatMs = ms;
      state = next;
      if (!next) {
        coinSince = null;
        tribunal = { from: 0, to: 0, since: now };
        apply();
        return;
      }
      const newBeat = !before || before.beat !== next.beat || before.key !== next.key;
      if (newBeat) {
        beatStart = now;
        for (const side of SIDES) slots.get(`${side}-lock`)!.flipFrom = next.flip && beatMs > 0 ? now : null;
      }
      const [x, zz] = aimFor(next);
      if (aim.to !== zz || aimX.to !== x) {
        aim = { from: at(aim, now), to: zz, start: now, ms: before ? beatMs : 0 };
        aimX = { from: at(aimX, now), to: x, start: now, ms: before ? beatMs : 0 };
      }
      const wanted = next.tribunal ? TRIBUNAL_MAX : 0;
      if (wanted !== tribunal.to) tribunal = { from: tribunalNow(), to: wanted, since: now };
      // The coin drops 8 cm in 4 koma once; with reduced motion it simply lies there.
      const keepCoin = next.coin && before?.coin && before.key === next.key;
      if (!keepCoin) coinSince = next.coin ? (beatMs > 0 ? now : now - 1000) : null;
      apply();
    },
    palette: () => ({ dim: state?.dim && !state.tribunal ? 1 : 0, tribunal: tribunalNow() }),
    step(dtMs) {
      now += dtMs;
      apply();
      const flipping = [...slots.values()].some((s) => s.flipFrom !== null && now - s.flipFrom < FLIP_DONE_MS(60) + 1);
      const coinFalling = coinSince !== null && now - coinSince < 4 * KOMA_MS;
      const flying = state ? chipsFlying(state.transfer, now - beatStart, 60) : false;
      return flipping || coinFalling || flying || tribunalNow() !== tribunal.to || !(tweenDone(aim, now) && tweenDone(aimX, now));
    },
  };
  return table;
}
