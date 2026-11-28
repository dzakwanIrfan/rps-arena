import type { Move } from '@rps-arena/shared/types';
import { Group, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three';
import { skinArtFor } from '../../../components/pixel-art/skins';
import { CARD_BACK } from '../../../components/pixel-art/sprites';
import { createRig, type Rig } from '../../camera/rig';
import type { ClashStage, DuelStage, Spotlight } from '../../director';
import { ROOM } from '../../roomKit';
import { buildClashLayer, type ClashEffects } from './clashLayer';
import { lying, MOVE, sharedParts, standing, type ShowcaseKit, type StageScene } from './showcase';
import { TABLE_TOP } from './room';

// ADR 015, docs/threejs-immersion/02 sections 6.1 and 7: the classic duel while the round is on. The lamp's pool
// lights the seat that still owes a move; a chosen move becomes a face-down card that slides to its owner's slot; the
// move under your mouse or keyboard focus rises from your side. Objects move on koma (12 poses a second), the camera
// smoothly. Everything here comes from the director, which never knows the opponent's move.

const KOMA_MS = 1000 / 12;
const SEAT_X = 30;
const CARD_Z = 16;
const RISE_CM = 1.5;
const AIM: Record<Spotlight, number> = { you: -SEAT_X, them: SEAT_X, none: 0 };

export interface DuelScene extends StageScene {
  rig: Rig;
  set(state: DuelStage, beatMs: number): void;
  // The clash (Fase 4): null leaves it and goes back to the round on the table.
  setClash(state: ClashStage | null): void;
  // The screen effects of the clash for the compositor, in world space; null outside a clash.
  effects(): ClashEffects | null;
  // Advances the motion by dt and returns true while something still moves (the loop keeps running).
  step(dtMs: number): boolean;
  // Fase 6: the lamp's flare at the clash's impact (0..0.3).
  flare(): number;
}

interface Tween {
  from: number;
  to: number;
  start: number;
  ms: number;
}

// Where a tween is at `now`, on whole koma steps; ms 0 is a jump.
function at(t: Tween, now: number): number {
  if (t.ms <= 0) return t.to;
  const elapsed = Math.floor((now - t.start) / KOMA_MS) * KOMA_MS;
  const k = Math.min(1, Math.max(0, elapsed / t.ms));
  return t.from + (t.to - t.from) * k;
}
const done = (t: Tween, now: number) => t.ms <= 0 || now - t.start >= t.ms;

export function buildDuel(kit: ShowcaseKit, seed: number): DuelScene {
  const scene = new Scene();
  const camera = new PerspectiveCamera(26, 2, 5, 2000);
  const rig = createRig(seed);
  const { room, lamp, lantern } = sharedParts(kit);
  const back = { sprite: CARD_BACK, className: 'px-card-back', profile: 'flat' } as const;
  const myCard = lying(kit, back, -SEAT_X, TABLE_TOP, CARD_Z, 0.5);
  const theirCard = lying(kit, back, SEAT_X, TABLE_TOP, CARD_Z, 0.5);
  myCard.name = 'card:you';
  theirCard.name = 'card:them';
  myCard.visible = false;
  theirCard.visible = false;
  // The lantern swings from the top of its cord (smash), so it hangs from a pivot there.
  const cordTop = ROOM.lantern.height + 60;
  const lanternPivot = new Group();
  lanternPivot.position.copy(lantern.position).add(new Vector3(0, cordTop, 0));
  lantern.position.set(0, -cordTop, 0);
  lanternPivot.add(lantern);
  const clash = buildClashLayer(kit);
  scene.add(room, lamp, lanternPivot, myCard, theirCard, clash.group);

  // Your hover pieces, built on first use with your own skin for that move (loadout); never anyone else's.
  const pieces = new Map<string, Mesh>();
  let shownPiece: Mesh | null = null;
  const pieceFor = (move: Move, sku: string | undefined): Mesh => {
    const art = skinArtFor(move, sku);
    const base = MOVE[move];
    const spec = art?.sprite ? { sprite: art.sprite, className: art.className, profile: base.profile } : { ...base, className: art ? `${base.className} ${art.className}` : base.className };
    const key = `${spec.sprite.name}|${spec.className}`;
    let mesh = pieces.get(key);
    if (!mesh) {
      mesh = standing(kit, spec, -SEAT_X, TABLE_TOP, 2);
      mesh.userData.restY = mesh.position.y;
      mesh.name = `piece:you|${spec.className}`;
      mesh.visible = false;
      scene.add(mesh);
      pieces.set(key, mesh);
    }
    return mesh;
  };

  let now = 0;
  let restY = 0;
  let aim: Tween = { from: 0, to: AIM.you, start: 0, ms: 0 };
  let rise: Tween = { from: 0, to: 0, start: 0, ms: 0 };
  const slide = { you: { from: -SEAT_X, to: -SEAT_X, start: 0, ms: 0 } as Tween, them: { from: SEAT_X, to: SEAT_X, start: 0, ms: 0 } as Tween };
  let state: DuelStage | null = null;
  const lampPos = new Vector3();
  const lampAim = new Vector3();

  const apply = () => {
    const inClash = clash.active();
    const x = inClash ? (clash.lampAim() ?? at(aim, now)) : at(aim, now);
    lampPos.copy(kit.lights.uniforms.uLampPos!.value as Vector3);
    lampAim.set(x, TABLE_TOP, 2).sub(lampPos).normalize();
    (kit.lights.uniforms.uLampDir!.value as Vector3).copy(lampAim);
    lanternPivot.rotation.z = inClash ? clash.lantern() : 0;
    // During the clash the cards stand up in the middle of the table (clashLayer.ts); the hover piece is gone.
    myCard.visible = !inClash && Boolean(state?.myCard);
    theirCard.visible = !inClash && Boolean(state?.theirCard);
    if (shownPiece) shownPiece.visible = !inClash;
    myCard.position.x = at(slide.you, now);
    theirCard.position.x = at(slide.them, now);
    if (shownPiece) shownPiece.position.y = restY + at(rise, now);
    const blobs: [number, number, number][] = [];
    if (inClash) blobs.push(...clash.shadows());
    if (shownPiece?.visible) blobs.push([-SEAT_X, 2, 7]);
    if (myCard.visible) blobs.push([myCard.position.x, CARD_Z, 4]);
    if (theirCard.visible) blobs.push([theirCard.position.x, CARD_Z, 4]);
    kit.lights.setBlobs(blobs);
  };

  const duel: DuelScene = {
    name: 'duel',
    scene,
    camera,
    rig,
    get objects() {
      const names: string[] = [];
      scene.traverse((o) => {
        if (o.name && o.visible) names.push(o.name);
      });
      return names;
    },
    frame(aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      rig.setAspect(aspect);
    },
    set(next, beatMs) {
      const before = state;
      state = next;
      // The pool moves to whoever owes the move, over one beat (stepped, like the 2D spotlight).
      if (!before || before.spotlight !== next.spotlight) aim = { from: at(aim, now), to: AIM[next.spotlight], start: now, ms: before ? beatMs : 0 };
      // A chosen move: its face-down card slides in from the owner's seat.
      if (next.myCard && !myCard.visible) {
        myCard.visible = true;
        slide.you = { from: -SEAT_X - 40, to: -SEAT_X, start: now, ms: beatMs };
      } else if (!next.myCard) myCard.visible = false;
      if (next.theirCard && !theirCard.visible) {
        theirCard.visible = true;
        slide.them = { from: SEAT_X + 40, to: SEAT_X, start: now, ms: beatMs };
      } else if (!next.theirCard) theirCard.visible = false;
      // The hovered move rises; any other piece goes away.
      const wanted = next.hover ? pieceFor(next.hover, next.loadout[next.hover]) : null;
      if (wanted !== shownPiece) {
        if (shownPiece) shownPiece.visible = false;
        shownPiece = wanted;
        if (shownPiece) {
          shownPiece.visible = true;
          restY = shownPiece.userData.restY as number;
          rise = { from: 0, to: RISE_CM, start: now, ms: beatMs };
        }
      }
      apply();
    },
    setClash(next) {
      clash.set(next, now);
      apply();
    },
    effects: () => (clash.active() ? clash.effects() : null),
    flare: () => (clash.active() ? clash.flare() : 0),
    step(dtMs) {
      now += dtMs;
      const clashMoving = clash.step(now);
      apply();
      return clashMoving || !(done(aim, now) && done(rise, now) && done(slide.you, now) && done(slide.them, now));
    },
  };
  return duel;
}
