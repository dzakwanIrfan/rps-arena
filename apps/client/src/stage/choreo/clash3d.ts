import type { Move } from '@rps-arena/shared/types';
import { clashParticles, type ClashBeatKind, type ClashKind, type ClashScript, type ClashWinner, type ParticlePiece } from '../../match/clashScript';
import type { ShotName } from '../camera/shots';

// ADR 015, docs/threejs-immersion/03 section 7: the classic duel's clash in 3D, as data. The same nine beats and the
// same budget as the 2D stage (match/clashScript.ts, 2420 ms, controls at 2180); only depth and weight are added. The
// perspective grammar is the 2D one: you on the left, the winner moves at the loser, the loser turns ash at impact.
// Pure: a pose is a function of the time since the result, so every storyboard row is a unit test.

export const KOMA_MS = 1000 / 12;
// cm, on the table top (y = 33) around its middle; you at -x.
export const TABLE_Y = 33;
// Close enough that the knocked-away piece (12 cm further) stays inside the clash shots at every width.
export const ANCHOR_X = 18;
// The 2D particles are given in CSS px at sprite scale 3: one sprite pixel (a voxel, 0.75 cm) is 3 px.
const CM_PER_PX = 0.75 / 3;

export type ActorFrame = 'base' | 'closed' | 'cut' | 'broken' | 'sealed';

export interface ActorPose {
  x: number;
  y: number;
  // Turning over during the reveal: 0 shows the card back, PI the piece.
  turn: number;
  face: 'card' | 'piece';
  frame: ActorFrame;
  ash: boolean;
  visible: boolean;
}

export interface PiecePose {
  x: number;
  y: number;
  roll: number;
  visible: boolean;
}

export interface ParticlePose {
  piece: ParticlePiece;
  x: number;
  y: number;
  z: number;
  visible: boolean;
}

export interface ClashPose {
  you: ActorPose;
  them: ActorPose;
  // The two halves of cut paper (slash), in the defender's place.
  cutA: PiecePose;
  cutB: PiecePose;
  // The slash line, 3 (full) to 0 (gone); the shockwave ring 0-3 and whether it presses in (seal).
  ribbon: number;
  ring: { step: number; x: number; inward: boolean };
  // The one local flash and the kento slip of this clash, both 60 ms at the impact.
  flash: boolean;
  kento: boolean;
  // How far each ofuda has wrapped the rock, 0..1 (seal).
  ofuda: [number, number];
  particles: ParticlePose[];
  // The lantern's swing in radians (smash), damped to rest.
  lantern: number;
  // The verdict lights the winner's side and dims the loser's.
  side: ClashWinner | null;
  done: boolean;
}

export interface ClashInput {
  kind: ClashKind;
  winner: ClashWinner;
  script: ClashScript;
  seed: number;
  // The move that is hit (the loser's; for a draw, the shared move), for the particles' material.
  defender: Move;
}

// Shot and impulses per beat (docs/threejs-immersion/02 sections 5.2 and 6.1).
export const TRAUMA: Record<ClashKind, number> = { slash: 0.35, smash: 0.6, seal: 0, recoil: 0.35 };
export const PUNCH_DEGREES = -3;
// Charge and impact lean 6% of the framing toward the attack: the winner runs at the loser's side (a draw stays put).
export const LEAN_SHARE = 0.06;
export function clashLean(beat: ClashBeatKind | 'done', winner: ClashWinner, width: number): number {
  if (beat !== 'charge' && beat !== 'impact' && beat !== 'effect') return 0;
  return winner === 'you' ? LEAN_SHARE * width : winner === 'them' ? -LEAN_SHARE * width : 0;
}

export function clashShot(beat: ClashBeatKind | 'done'): ShotName {
  switch (beat) {
    case 'faceoff':
    case 'reveal':
    case 'ma':
      return 'clash_faceoff';
    case 'charge':
      return 'clash_charge';
    case 'impact':
    case 'effect':
      return 'clash_impact';
    default:
      return 'clash_settle';
  }
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

// The lantern swings 6 degrees after a smash and comes to rest in under 3 s. It keeps its own time past the end of the
// script (the final still is frozen, the lantern is not), so the caller passes the time since the result, unclamped.
export function lanternAt({ kind, script }: Pick<ClashInput, 'kind' | 'script'>, tMs: number): number {
  const impact = script.beats.find((b) => b.kind === 'impact')!;
  const since = tMs - impact.atMs;
  if (kind !== 'smash' || since <= 0 || impact.ms <= 0) return 0;
  // At rest once the envelope (not a zero crossing) is under 0.1 degree: it never starts again after that.
  const envelope = 0.105 * Math.exp(-since / 600);
  return envelope < 0.002 ? 0 : envelope * Math.sin(since / 140);
}

// Fase 6 (doc 03 section 9.2): the hanging lamp flares 30% at the impact and fades over the effect beat, on koma
// steps. It follows what happens on the table, not the sound, so it shows in Calm too; reduced motion (an impact of
// 0 ms) has none.
export const FLARE = 0.3;
export function lampFlare({ script }: Pick<ClashInput, 'script'>, tMs: number): number {
  const impact = script.beats.find((b) => b.kind === 'impact')!;
  const effect = script.beats.find((b) => b.kind === 'effect')!;
  const since = tMs - impact.atMs;
  if (since < 0 || impact.ms <= 0 || effect.ms <= 0) return 0;
  const k = (Math.floor(since / KOMA_MS) * KOMA_MS) / (impact.ms + effect.ms);
  return k >= 1 ? 0 : FLARE * (1 - k);
}

// The ofuda glows one step brighter while it wraps the rock (a seal's effect beat).
export function ofudaGlow({ kind, script }: Pick<ClashInput, 'kind' | 'script'>, tMs: number): number {
  const effect = script.beats.find((b) => b.kind === 'effect')!;
  if (kind !== 'seal' || effect.ms <= 0) return 0;
  return tMs >= effect.atMs && tMs < effect.atMs + effect.ms ? 1 : 0;
}

export function clashPose(input: ClashInput, tMs: number): ClashPose {
  const { kind, winner, script } = input;
  const start = (k: ClashBeatKind) => script.beats.find((b) => b.kind === k)!.atMs;
  const length = (k: ClashBeatKind) => script.beats.find((b) => b.kind === k)!.ms;
  // Progress through a beat in whole koma steps, like CSS steps(n, start): the first step lands at once and the last
  // one before the beat ends, so a charge has arrived when the impact freezes it. 0 before, 1 after; 0 ms is a jump.
  const k = (beat: ClashBeatKind, from = 0, span?: number) => {
    const s = start(beat) + from;
    const ms = span ?? length(beat) - from;
    if (tMs <= s) return ms <= 0 && tMs >= s ? 1 : 0;
    if (ms <= 0) return 1;
    const n = Math.max(1, Math.round(ms / KOMA_MS));
    return clamp01(Math.ceil(((tMs - s) / ms) * n) / n);
  };
  const after = (beat: ClashBeatKind, ms = 0) => tMs >= start(beat) + ms;
  const done = tMs >= script.totalMs;

  const draw = winner === 'none';
  const attacker: 'you' | 'them' | null = draw ? null : winner;
  const toward = (side: 'you' | 'them') => (side === 'you' ? 1 : -1);
  const anchor = (side: 'you' | 'them') => (side === 'you' ? -ANCHOR_X : ANCHOR_X);

  const actor = (side: 'you' | 'them'): ActorPose => {
    // Reveal: the card turns over in 4 koma steps, the opponent's 60 ms after yours (03 section 5).
    const reveal = side === 'them' ? k('reveal', Math.min(60, length('reveal'))) : k('reveal');
    const turn = Math.PI * reveal;
    // toward(side) points at the middle of the table; away from it is -toward(side).
    let x = anchor(side);
    let y = TABLE_Y;
    const charge = k('charge');
    const other = side === 'you' ? 'them' : 'you';
    const isAttacker = attacker === side || draw;
    const defender = !draw && attacker !== side;
    if (draw) {
      // Both meet 6 cm short of the middle, freeze, then are thrown back 9 cm with a 1.5 cm rebound.
      const meet = -toward(side) * 6;
      const back = k('effect');
      x = anchor(side) + (meet - anchor(side)) * charge - toward(side) * (9 * back - (back >= 1 ? 1.5 : 0));
    } else if (isAttacker) {
      // The winner stops 6 cm short of the loser; a rock hops 9 cm and lands on the scissors' spot.
      const stop = anchor(other) - toward(side) * 6;
      x = anchor(side) + (stop - anchor(side)) * charge;
      // After a cut the blade steps back 10 cm while the halves settle, so it never stands on them.
      if (kind === 'slash') x -= toward(side) * 10 * k('settle');
      if (kind === 'smash') {
        y = TABLE_Y + (charge < 1 ? 9 * Math.sin(Math.PI * charge) : 0);
        if (after('impact')) x = anchor(other);
      }
      // Paper glides with two small sways.
      if (kind === 'seal') y = TABLE_Y + 1.5 * Math.abs(Math.sin(charge * Math.PI * 2));
    } else if (defender && kind === 'smash') {
      // Broken scissors knocked 12 cm away in 4 koma steps.
      x = anchor(side) - toward(side) * 12 * k('effect', 0, 4 * KOMA_MS);
    }
    let frame: ActorFrame = 'base';
    let visible = true;
    if (after('impact')) {
      if (isAttacker && kind === 'slash' && !after('settle')) frame = 'closed';
      if (defender && kind === 'slash') visible = false;
      if (defender && kind === 'smash') frame = 'broken';
      if (defender && kind === 'seal' && after('effect', 340)) frame = 'sealed';
      if (isAttacker && kind === 'seal' && !draw && after('effect')) visible = false;
    }
    return { x, y, turn, face: reveal >= 0.5 ? 'piece' : 'card', frame, ash: defender && after('impact'), visible };
  };

  const loser: 'you' | 'them' | null = attacker === 'you' ? 'them' : attacker === 'them' ? 'you' : null;
  const at = loser ? anchor(loser) : 0;
  const fx = k('effect');

  // The cut halves (slash): A rises 3 cm and falls back in place, B slides 3 cm away from the blade, 6 koma steps; both
  // rest on the table, clear of the winner.
  const cutShown = kind === 'slash' && loser !== null && after('impact');
  const fall = k('effect', 0, 6 * KOMA_MS);
  const away = loser === 'them' ? 1 : -1;
  const cutA: PiecePose = { x: at + away * (0.5 + fall), y: TABLE_Y + 3 * Math.sin(Math.PI * Math.min(1, fall * 2)) * (fall < 0.5 ? 1 : 0), roll: 0.5 * fall, visible: cutShown };
  const cutB: PiecePose = { x: at + away * (2 + fall * 3), y: TABLE_Y, roll: -0.4 * fall, visible: cutShown };

  // The slash line fades in three steps until 1300 ms (03 section 6.1).
  const ribbon = kind === 'slash' && after('impact') ? 3 - Math.min(3, Math.floor((tMs - start('impact')) / ((1300 - 960) / 3))) : 0;

  // Rings: out from the smash (1060-1300), in toward the sealed rock (1220-1540), one ring at the middle of a draw.
  let ring = { step: 0, x: at, inward: false };
  if (kind === 'smash' && after('impact') && !after('effect', 240)) ring = { step: 1 + Math.min(2, Math.floor((tMs - start('impact')) / 120)), x: at, inward: false };
  if (kind === 'seal' && after('effect', 160) && !after('effect', 480)) ring = { step: 3 - Math.min(2, Math.floor((tMs - start('effect') - 160) / 120)), x: at, inward: true };
  if (kind === 'recoil' && after('impact') && !after('effect')) ring = { step: 1, x: 0, inward: false };

  // One local flash and one kento slip, 60 ms from the impact; a seal presses in quietly (03 section 6.3).
  const flashMs = Math.max(1, Math.min(60, length('impact')));
  const flash = kind !== 'seal' && length('impact') > 0 && after('impact') && !after('impact', flashMs);
  const kento = flash;

  // Ofuda wrap 3 koma each, the second 120 ms later (seal).
  const wrap = (delay: number) => (kind === 'seal' ? k('effect', delay, 3 * KOMA_MS) : 0);
  const ofuda: [number, number] = [wrap(0), wrap(120)];

  // Particles: the same seeded burst as 2D, mapped from px to cm; they fly 420 ms in 6 steps. Sparks go out, chips and
  // flecks settle on the table and stay until the next round.
  const particles = clashParticles(kind, input.defender, input.seed).map((p, i): ParticlePose => {
    const launch = start('effect') + p.delayMs;
    const flight = tMs < launch ? 0 : clamp01((Math.floor((tMs - launch) / (420 / 6)) * (420 / 6)) / 420);
    const dx = p.dx * CM_PER_PX * (loser === 'you' ? -1 : 1);
    const up = -p.dy * CM_PER_PX;
    const landed = flight >= 1;
    const spark = p.piece === 'spark-s' || p.piece === 'spark-l';
    return {
      piece: p.piece,
      x: at + dx * flight,
      y: landed ? TABLE_Y + 0.3 : TABLE_Y + 4 + up * Math.sin(Math.PI * flight),
      z: ((i % 3) - 1) * 1.2,
      visible: tMs >= launch && length('effect') > 0 && !(spark && landed),
    };
  });

  const lantern = lanternAt(input, tMs);

  return {
    you: actor('you'),
    them: actor('them'),
    cutA,
    cutB,
    ribbon,
    ring,
    flash,
    kento,
    ofuda,
    particles,
    lantern,
    side: after('verdict') ? winner : null,
    done,
  };
}
