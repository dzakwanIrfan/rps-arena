import type { Move } from '@rps-arena/shared/types';
import { BufferGeometry, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, Quaternion, ShaderMaterial, Vector3 } from 'three';
import { skinArtFor } from '../../../components/pixel-art/skins';
import { defineSprite, type Sprite } from '../../../components/pixel-art/sprite';
import { CARD_BACK, COIN, OFUDA, PAPER_CUT_A, PAPER_CUT_B, ROCK_SEALED, SCISSORS_BROKEN, SCISSORS_CLOSED } from '../../../components/pixel-art/sprites';
import { ANCHOR_X, clashPose, KOMA_MS, lampFlare, lanternAt, ofudaGlow, TABLE_Y, type ActorFrame, type ClashPose } from '../../choreo/clash3d';
import type { ClashStage } from '../../director';
import { rampIndex } from '../../palette';
import { VOXEL_CM } from '../../roomKit';
import { createStageMaterial, paint } from '../materials/stageMaterial';
import type { PieceSpec } from './pieces';
import { MOVE, type ShowcaseKit } from './showcase';

// ADR 015, docs/threejs-immersion/03 section 7: the clash on the 3D table. Poses come from choreo/clash3d.ts (pure,
// the same beats as the 2D stage); this layer only places voxel meshes and reports the screen effects (ring, flash,
// kento) for the compositor. Pieces are the approved sprites; skins with a drawing of their own keep it and show the
// result with overlays only (03 section 5.2). Your piece wears the terracotta outline (flag 2); the loser turns ash
// (flag 4).

const FLAG_MINE = 2;
const FLAG_ASH = 4;
// One voxel: the particles (a single approved pixel, not a new drawing).
export const DOT = defineSprite('dot', ['f']);
const FRAME_SPRITES: Record<Move, Partial<Record<ActorFrame, Sprite>>> = {
  paper: {},
  scissors: { closed: SCISSORS_CLOSED, broken: SCISSORS_BROKEN },
  rock: { sealed: ROCK_SEALED },
};

export interface ClashEffects {
  ring: { step: number; world: Vector3; inward: boolean };
  flash: Vector3 | null;
  kento: boolean;
}

export interface ClashLayer {
  group: Group;
  set(state: ClashStage | null, now: number): void;
  // Places everything for `now`; returns true while anything still moves.
  step(now: number): boolean;
  effects(): ClashEffects;
  // Where the lamp's pool goes at the verdict (on the winner, wherever it stands; the middle for a draw), or null.
  lampAim(): number | null;
  // Contact shadows under what stands on the table now: [x, z, radius] in cm.
  shadows(): [number, number, number][];
  lantern(): number;
  // Fase 6: the lamp's flare at the impact (0..0.3), on the layer's clock.
  flare(): number;
  active(): boolean;
}

export function buildClashLayer(kit: ShowcaseKit): ClashLayer {
  const group = new Group();
  group.name = 'clash';
  const meshes = new Map<string, Mesh>();
  let state: ClashStage | null = null;
  let start = 0;
  let pose: ClashPose | null = null;
  let swing = 0;
  let flare = 0;

  const specFor = (move: Move, skin: string | null, frame: ActorFrame | 'cut-a' | 'cut-b'): PieceSpec => {
    const art = skinArtFor(move, skin);
    const base = MOVE[move];
    if (art?.sprite) return { sprite: art.sprite, className: art.className, profile: base.profile };
    const className = art ? `${base.className} ${art.className}` : base.className;
    const sprite = frame === 'cut-a' ? PAPER_CUT_A : frame === 'cut-b' ? PAPER_CUT_B : (FRAME_SPRITES[move][frame as ActorFrame] ?? base.sprite);
    return { sprite, className: sprite === ROCK_SEALED ? `${className} px-rock-sealed` : className, profile: base.profile };
  };
  // The piece cache is an LRU (pieces.ts): ask it on every use, so a mesh never keeps a geometry it evicted.
  const mesh = (key: string, spec: PieceSpec, cm = VOXEL_CM): Mesh => {
    let m = meshes.get(key);
    if (m) m.geometry = kit.pieces.geometry(spec);
    else {
      const g = kit.pieces.geometry(spec);
      if (!g.boundingBox) g.computeBoundingBox();
      m = new Mesh(g, createStageMaterial(kit.scope, kit.lights, { object: 40 + meshes.size }));
      m.scale.setScalar(cm);
      m.userData.lift = -g.boundingBox!.min.y * cm;
      m.name = `piece:${key}`;
      m.visible = false;
      group.add(m);
      meshes.set(key, m);
    }
    return m;
  };
  const flags = (m: Mesh, value: number) => {
    (m.material as ShaderMaterial).uniforms.uFlags!.value = value;
  };

  // The slash line: a steel strip on the diagonal of the SLASH sprite, thinner at each of its three fade steps.
  const ribbonGeometry = new BufferGeometry();
  ribbonGeometry.setAttribute('position', new Float32BufferAttribute([-7, -0.6, 0, 7, -0.6, 0, 7, 0.6, 0, -7, -0.6, 0, 7, 0.6, 0, -7, 0.6, 0], 3));
  ribbonGeometry.setAttribute('normal', new Float32BufferAttribute(Array.from({ length: 6 }, () => [0, 0, 1]).flat(), 3));
  const ribbonStrip = new Mesh(kit.scope.track(paint(ribbonGeometry, rampIndex('steel'), 1)), createStageMaterial(kit.scope, kit.lights, { object: 60 }));
  const ribbon = new Group();
  ribbon.name = 'fx:slash';
  ribbon.rotation.z = -0.8;
  ribbon.add(ribbonStrip);
  group.add(ribbon);

  // The two ofuda (approved sprite) crossing the sealed rock.
  const OFUDA_SPEC: PieceSpec = { sprite: OFUDA, className: 'px-ofuda', profile: 'flat' };
  [0, 1].forEach((i) => {
    const m = mesh(`ofuda-${i}`, OFUDA_SPEC, 0.5);
    m.rotation.z = i === 0 ? -0.6 : 0.6;
  });

  // Particle pools: metal sparks, stone chips, paper flecks, 24 each, one draw call each.
  // Named by what flies, not by the palette class, so a scene summary never spells a move (e2e-duel checks for one).
  const pool = (className: string, label: string): InstancedMesh => {
    const m = new InstancedMesh(kit.pieces.geometry({ sprite: DOT, className, profile: 'flat' }), createStageMaterial(kit.scope, kit.lights, { object: 61 }), 24);
    m.count = 0;
    m.frustumCulled = false;
    m.name = `fx:particles-${label}`;
    m.userData.className = className;
    group.add(m);
    return m;
  };
  const pools = { spark: pool('px-spark', 'spark'), shard: pool('px-shard', 'shard'), fleck: pool('px-paper', 'fleck') };
  // The coin (approved sprite) that lands by your piece once the reward was really credited: it drops 8 cm in 4 koma
  // steps, from the moment the wallet answered (R-38).
  const COIN_SPEC: PieceSpec = { sprite: COIN, className: 'px-coin', profile: 'thick' };
  const COIN_CM = 0.3;
  let coinSince: number | null = null;
  mesh('coin', COIN_SPEC, COIN_CM);
  const ringWorld = new Vector3();
  const flashWorld = new Vector3();
  const mtx = new Matrix4();
  const q = new Quaternion();
  const scale = new Vector3(0.6, 0.6, 0.6);
  const at3 = new Vector3();

  const hideAll = () => {
    for (const m of meshes.values()) m.visible = false;
    ribbon.visible = false;
    for (const p of Object.values(pools)) p.count = 0;
  };

  const placeActor = (side: 'you' | 'them', move: Move, skin: string | null, a: ClashPose['you']) => {
    const z = 0;
    const card = mesh(`card-${side}`, { sprite: CARD_BACK, className: 'px-card-back', profile: 'flat' });
    card.visible = a.visible && a.face === 'card';
    card.position.set(a.x, TABLE_Y + (card.userData.lift as number), z);
    card.rotation.y = a.turn;
    const ownDrawing = Boolean(skinArtFor(move, skin)?.sprite);
    const frame: ActorFrame = ownDrawing ? 'base' : a.frame;
    for (const f of ['base', 'closed', 'broken', 'sealed'] as const) {
      const key = `${side}-${move}-${skin ?? ''}-${f}`;
      if (f !== 'base' && !FRAME_SPRITES[move][f]) continue;
      const m = mesh(key, specFor(move, skin, f));
      m.visible = a.visible && a.face === 'piece' && f === frame;
      m.position.set(a.x, a.y + (m.userData.lift as number), z);
      m.rotation.y = a.turn - Math.PI;
      flags(m, (side === 'you' ? FLAG_MINE : 0) + (a.ash ? FLAG_ASH : 0));
    }
    return ownDrawing;
  };

  const layer: ClashLayer = {
    group,
    set(next, now) {
      if (!next) {
        state = null;
        pose = null;
        hideAll();
        return;
      }
      // The picture is `atMs` into the script now; the layer keeps its own clock from there until the next beat.
      if (!state || state.key !== next.key || next.atMs !== state.atMs || next.done !== state.done) start = now - (next.done ? next.script.totalMs : next.atMs);
      if (!next.coin || state?.key !== next.key) coinSince = null;
      // With reduced motion (no impact beat) the coin is simply there.
      if (next.coin && coinSince === null) coinSince = next.script.beats.find((b) => b.kind === 'impact')?.ms ? now : now - 1000;
      state = next;
    },
    step(now) {
      if (!state) return false;
      const t = state.done ? state.script.totalMs : now - start;
      const defenderMove = state.winner === 'you' ? state.theirs : state.winner === 'them' ? state.mine : state.mine;
      pose = clashPose({ kind: state.kind, winner: state.winner, script: state.script, seed: state.seed, defender: defenderMove }, t);
      // The still is frozen at the end; the lantern keeps swinging on the layer's clock until it rests.
      const lantern = lanternAt(state, now - start);
      // A Skip (or a clash nobody watched) has no flare; one that ends on its own has long faded by then.
      flare = state.done ? 0 : lampFlare(state, now - start);
      // One ramp step brighter on the paper ramp while it wraps (Fase 6).
      const glow = ofudaGlow(state, t) * 0.34;
      for (const i of [0, 1]) {
        const o = meshes.get(`ofuda-${i}`);
        if (o) (o.material as ShaderMaterial).uniforms.uGlow!.value = glow;
      }
      hideAll();
      const youOwn = placeActor('you', state.mine, state.mySkin, pose.you);
      const themOwn = placeActor('them', state.theirs, state.theirSkin, pose.them);
      // Cut paper: the loser's two halves, unless that skin has a drawing of its own (it stays whole, overlays only).
      const loser = state.winner === 'you' ? 'them' : state.winner === 'them' ? 'you' : null;
      if (loser && state.kind === 'slash') {
        const own = loser === 'you' ? youOwn : themOwn;
        const move = loser === 'you' ? state.mine : state.theirs;
        const skin = loser === 'you' ? state.mySkin : state.theirSkin;
        if (own) {
          const whole = meshes.get(`${loser}-${move}-${skin ?? ''}-base`);
          if (whole && pose.cutA.visible) whole.visible = true;
        } else {
          for (const [half, p] of [
            ['cut-a', pose.cutA],
            ['cut-b', pose.cutB],
          ] as const) {
            const m = mesh(`${loser}-${half}-${skin ?? ''}`, specFor(move, skin, half));
            m.visible = p.visible;
            m.position.set(p.x, p.y + (m.userData.lift as number), 0);
            m.rotation.z = p.roll;
            flags(m, (loser === 'you' ? FLAG_MINE : 0) + FLAG_ASH);
          }
        }
      }
      const at = loser === 'you' ? -ANCHOR_X : loser === 'them' ? ANCHOR_X : 0;
      ribbon.visible = pose.ribbon > 0;
      ribbon.position.set(at, TABLE_Y + 7, 3);
      ribbonStrip.scale.y = pose.ribbon / 3;
      pose.ofuda.forEach((w, i) => {
        const m = mesh(`ofuda-${i}`, OFUDA_SPEC, 0.5);
        m.visible = w > 0;
        m.scale.set(0.5, 0.5 * w, 0.5);
        m.position.set(at, TABLE_Y + 2, 3 + i * 0.4);
      });
      const coin = mesh('coin', COIN_SPEC, COIN_CM);
      coin.visible = coinSince !== null;
      let coinFalling = false;
      if (coinSince !== null) {
        const steps = Math.min(4, Math.floor((now - coinSince) / KOMA_MS));
        coinFalling = steps < 4;
        coin.position.set(pose.you.x - 7, TABLE_Y + 8 * (1 - steps / 4) + (coin.userData.lift as number), 2);
      }
      const counts = { spark: 0, shard: 0, fleck: 0 };
      for (const p of pose.particles) {
        if (!p.visible) continue;
        const kind = p.piece === 'shard' ? 'shard' : p.piece === 'paper-fleck' ? 'fleck' : 'spark';
        mtx.compose(at3.set(p.x, p.y, p.z), q, scale);
        pools[kind].setMatrixAt(counts[kind]++, mtx);
      }
      for (const k of ['spark', 'shard', 'fleck'] as const) {
        if (counts[k] > 0) pools[k].geometry = kit.pieces.geometry({ sprite: DOT, className: pools[k].userData.className as string, profile: 'flat' });
        pools[k].count = counts[k];
        pools[k].instanceMatrix.needsUpdate = true;
      }
      swing = lantern;
      return coinFalling || !pose.done || lantern !== 0 || flare !== 0 || pose.particles.some((p) => p.visible && p.y > TABLE_Y + 0.31);
    },
    effects() {
      const loser = state?.winner === 'you' ? 'them' : state?.winner === 'them' ? 'you' : null;
      ringWorld.set(pose?.ring.x ?? 0, TABLE_Y + 5, 0);
      flashWorld.set(loser === 'you' ? -ANCHOR_X : loser === 'them' ? ANCHOR_X : 0, TABLE_Y + 5, 0);
      return {
        ring: { step: pose?.ring.step ?? 0, world: ringWorld, inward: pose?.ring.inward ?? false },
        flash: pose?.flash ? flashWorld : null,
        kento: pose?.kento ?? false,
      };
    },
    lampAim() {
      if (!pose?.side) return null;
      return pose.side === 'you' ? pose.you.x : pose.side === 'them' ? pose.them.x : 0;
    },
    shadows() {
      if (!pose) return [];
      const out: [number, number, number][] = [];
      for (const a of [pose.you, pose.them]) if (a.visible && a.y < TABLE_Y + 3) out.push([a.x, 0, 5]);
      for (const c of [pose.cutA, pose.cutB]) if (c.visible) out.push([c.x, 0, 3]);
      if (coinSince !== null) out.push([pose.you.x - 7, 2, 2]);
      return out;
    },
    lantern: () => (state ? swing : 0),
    flare: () => (state ? flare : 0),
    active: () => state !== null,
  };
  return layer;
}
