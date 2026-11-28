// ADR 015, docs/threejs-immersion/02 section 6: the camera's framings, in cm around the table (y up, you on -x).
// A shot frames a box `width` x `height` around `target`, seen from `dir`; the rig fits it to the slot's shape.

export type Vec3 = readonly [number, number, number];

export interface Shot {
  target: Vec3;
  dir: Vec3;
  width: number;
  height: number;
  // The width is what must stay in frame (the clash: a knocked-away piece), so narrow slots do not tighten it.
  keepWidth?: boolean;
  fov: number;
}

export type ShotName =
  | 'duel_establish'
  | 'duel_wait'
  | 'duel_favor_you'
  | 'duel_favor_them'
  | 'duel_sweep'
  | 'clash_faceoff'
  | 'clash_charge'
  | 'clash_impact'
  | 'clash_settle'
  | 'table_establish'
  | 'table_pov'
  | 'table_claims'
  | 'table_call'
  | 'table_reveal'
  | 'table_stake'
  | 'table_tribunal_them'
  | 'table_tribunal_you'
  | 'table_settle'
  | 'table_finished';

// The table top is at 33 cm; pieces stand 12 cm on it.
const SIDE: Vec3 = [0, 0.36, 1];
const TABLE: Vec3 = [0, 41, 0];

export const SHOTS: Readonly<Record<ShotName, Shot>> = {
  // The whole duel: both cushions, the lamp, the shoji behind.
  duel_establish: { target: TABLE, dir: SIDE, width: 230, height: 80, fov: 26 },
  duel_wait: { target: TABLE, dir: SIDE, width: 170, height: 60, fov: 26 },
  // The target leans 13 cm (about 8% of the framing) toward the seat that still owes a move.
  duel_favor_you: { target: [-13, 41, 0], dir: SIDE, width: 170, height: 60, fov: 26 },
  duel_favor_them: { target: [13, 41, 0], dir: SIDE, width: 170, height: 60, fov: 26 },
  duel_sweep: { target: TABLE, dir: SIDE, width: 170, height: 60, fov: 26 },
  // Fase 4: the clash, close on the middle of the table: both pieces (anchors 18 cm either side, a knocked-away piece
  // at 30) fill the slot's height at desktop widths, and the width keeps them in frame at 320 px. The impact pushes in
  // a little and leans 6% toward the attack; the impact holds that framing (only the FOV punch and the shake move it,
  // doc 02 section 6.1); settle eases back out to the middle.
  clash_faceoff: { target: [0, 37, 0], dir: [0, 0.3, 1], keepWidth: true, width: 86, height: 22, fov: 26 },
  clash_charge: { target: [0, 37, 0], dir: [0, 0.3, 1], keepWidth: true, width: 82, height: 21, fov: 26 },
  clash_impact: { target: [0, 37, 0], dir: [0, 0.3, 1], keepWidth: true, width: 82, height: 21, fov: 26 },
  clash_settle: { target: [0, 37, 0], dir: [0, 0.3, 1], keepWidth: true, width: 86, height: 22, fov: 26 },
  // Fase 5, Liar's Table (doc 02 section 6.2): seen from behind your seat (+z), the opponent across the table (-z).
  // The POV frames both seats' cards and chip trays; claims_open pushes in 6%, the call phase 10% toward their claim.
  table_establish: { target: [0, 36, 4], dir: [0, 0.6, 1], width: 200, height: 90, fov: 26 },
  table_pov: { target: [0, 33, 4], dir: [0, 0.85, 1], keepWidth: true, width: 118, height: 60, fov: 26 },
  table_claims: { target: [0, 33, 3], dir: [0, 0.85, 1], keepWidth: true, width: 111, height: 56, fov: 26 },
  table_call: { target: [3, 33, 0], dir: [0, 0.85, 1], keepWidth: true, width: 106, height: 54, fov: 26 },
  // The reveal and the stake: about 60 degrees overhead, all four cards and both trays, still so the chips can be counted.
  table_reveal: { target: [0, 33, 2], dir: [0, 1.73, 1], keepWidth: true, width: 100, height: 64, fov: 26 },
  table_stake: { target: [0, 33, 2], dir: [0, 1.73, 1], keepWidth: true, width: 100, height: 64, fov: 26 },
  // The tribunal whips to the accused claim card; the target sits just behind it, so the card lands in the lower half
  // of the frame, clear of the banner at the top of the slot.
  table_tribunal_them: { target: [9, 33, -26], dir: [0, 1.2, 1], width: 80, height: 40, fov: 26 },
  table_tribunal_you: { target: [-9, 33, 10], dir: [0, 1.2, 1], width: 80, height: 40, fov: 26 },
  table_settle: { target: [0, 33, 4], dir: [0, 0.85, 1], keepWidth: true, width: 118, height: 60, fov: 26 },
  table_finished: { target: [0, 34, 4], dir: [0, 0.7, 1], keepWidth: true, width: 150, height: 70, fov: 26 },
};

export interface DuelShotView {
  // A new round on screen (the establishing shot), or the same round moving on.
  fresh: boolean;
  myMove: boolean;
  opponentMoved: boolean;
}

// Doc 02 section 6.1: the side view that leans toward whoever still owes a move.
export function duelShot(v: DuelShotView): ShotName {
  if (v.fresh) return 'duel_establish';
  if (v.myMove && !v.opponentMoved) return 'duel_favor_them';
  if (!v.myMove && v.opponentMoved) return 'duel_favor_you';
  return 'duel_wait';
}

// Doc 02 section 7: the lamp's pool lights the seat that still owes an action; when both do, yours (the only one you
// can change); when nobody does, it rests on the middle of the table.
export function duelSpotlight(v: { myMove: boolean; opponentMoved: boolean }): 'you' | 'them' | 'none' {
  if (!v.myMove) return 'you';
  if (!v.opponentMoved) return 'them';
  return 'none';
}

// Fits a shot to a slot of this aspect: the distance at which both the width and the height fit. Narrow slots
// (phones) frame 30% tighter, so a 16-voxel piece keeps enough art pixels (doc 03 section 1), except a shot that
// must keep its width.
export function fitShot(shot: Shot, aspect: number): { position: Vec3; target: Vec3; fov: number; distance: number } {
  const half = Math.tan((shot.fov * Math.PI) / 360);
  const width = aspect < 2 && !shot.keepWidth ? shot.width * 0.7 : shot.width;
  const height = aspect < 2 ? shot.height * 0.85 : shot.height;
  const distance = Math.max(height / 2 / half, width / 2 / (half * Math.max(aspect, 0.1)));
  const len = Math.hypot(...shot.dir);
  const position: Vec3 = [shot.target[0] + (shot.dir[0] / len) * distance, shot.target[1] + (shot.dir[1] / len) * distance, shot.target[2] + (shot.dir[2] / len) * distance];
  return { position, target: shot.target, fov: shot.fov, distance };
}
