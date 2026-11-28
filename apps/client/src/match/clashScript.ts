import { resolveMatch } from '@rps-arena/shared/rules';
import type { MatchResult, Move } from '@rps-arena/shared/types';
import type { Beat } from '../components/game/sequencer';
import type { MotionDurations } from '../lib/motion';

// ADR 013: the classic duel's clash as data (docs/rematch-clash-audio/03 §5-6). Pure, so the order and the time budget
// of every beat are unit tests; the stage draws the beats and the audio director (phase 10) reads the cues.

// What the winning move does: scissors cut paper, rock smashes scissors, paper seals rock; equal moves recoil.
export type ClashKind = 'slash' | 'smash' | 'seal' | 'recoil';
// Seen from this player's screen: who attacks.
export type ClashWinner = 'you' | 'them' | 'none';

export type ClashBeatKind = 'faceoff' | 'reveal' | 'ma' | 'charge' | 'impact' | 'effect' | 'settle' | 'verdict' | 'reward';

export const CLASH_BEATS: readonly ClashBeatKind[] = ['faceoff', 'reveal', 'ma', 'charge', 'impact', 'effect', 'settle', 'verdict', 'reward'];

export interface ClashBeat extends Beat<ClashBeatKind> {
  kind: ClashBeatKind;
  // When the beat starts, from the first frame of the result.
  atMs: number;
}

// Sound cues by beat (docs/rematch-clash-audio/04 §4); the audio director plays them in phase 10.
export type ClashCue =
  | 'hyoshigi-double'
  | 'card-flip'
  | 'taiko-riser'
  | 'charge-whoosh'
  | 'impact-core'
  | 'slash-shing'
  | 'smash-clang'
  | 'seal-wrap'
  | 'clash-deflect'
  | 'win-stinger'
  | 'lose-stinger'
  | 'draw-stinger';

export interface ClashScript {
  beats: ClashBeat[];
  cues: { cue: ClashCue; atMs: number }[];
  // When the controls are back (the start of the reward beat) and when the last beat ends.
  controlsAtMs: number;
  totalMs: number;
}

const WINNING: Record<Move, ClashKind> = { scissors: 'slash', rock: 'smash', paper: 'seal' };
const EFFECT_CUE: Record<ClashKind, ClashCue> = { slash: 'slash-shing', smash: 'smash-clang', seal: 'seal-wrap', recoil: 'clash-deflect' };
const STINGER: Record<ClashWinner, ClashCue> = { you: 'win-stinger', them: 'lose-stinger', none: 'draw-stinger' };

export function clashKind(a: Move, b: Move): ClashKind {
  const outcome = resolveMatch(a, b);
  if (outcome === 'draw') return 'recoil';
  return WINNING[outcome === 'a' ? a : b];
}

export function clashWinner(result: MatchResult, me: string): ClashWinner {
  if (result.winnerUserId === null) return 'none';
  return result.winnerUserId === me ? 'you' : 'them';
}

export function clashScript({ kind, winner, durations: d }: { kind: ClashKind; winner: ClashWinner; durations: MotionDurations }): ClashScript {
  // A draw holds the impact a little longer (both blows land), and takes it back from the effect, so every clash
  // keeps the same budget.
  const longer = kind === 'recoil' && d.hitstop > 0 && d.effect >= 20 ? 20 : 0;
  const lengths: Record<ClashBeatKind, number> = {
    faceoff: d.faceoff,
    reveal: d.flip,
    ma: d.ma,
    charge: d.charge,
    impact: d.hitstop + longer,
    effect: d.effect - longer,
    // With reduced motion every move is 0, and this hold keeps "both moves shown" and "the verdict" apart.
    settle: d.beat + d.verdictHold,
    verdict: d.flip,
    reward: d.beat,
  };
  let at = 0;
  const beats = CLASH_BEATS.map((beatKind): ClashBeat => {
    const beat: ClashBeat = { kind: beatKind, atMs: at, ms: lengths[beatKind], snapshot: beatKind, blocking: beatKind !== 'reward' };
    at += lengths[beatKind];
    return beat;
  });
  const start = (k: ClashBeatKind) => beats.find((b) => b.kind === k)?.atMs ?? 0;
  // Without movement (reduced or instant) only the blow and the verdict are heard.
  const moving = d.charge > 0;
  const cues: ClashScript['cues'] = [
    ...(moving
      ? [
          { cue: 'hyoshigi-double' as const, atMs: start('faceoff') },
          { cue: 'card-flip' as const, atMs: start('reveal') },
          { cue: 'taiko-riser' as const, atMs: start('reveal') },
          { cue: 'charge-whoosh' as const, atMs: start('charge') },
        ]
      : []),
    { cue: 'impact-core', atMs: start('impact') },
    ...(moving ? [{ cue: EFFECT_CUE[kind], atMs: start('effect') }] : []),
    { cue: STINGER[winner], atMs: start('verdict') },
  ];
  return { beats, cues, controlsAtMs: start('reward'), totalMs: at };
}

// ---- Particles (03 §4.5): deterministic, so both screens and every test see the same burst for the same round. ----

export type ParticlePiece = 'spark-s' | 'spark-l' | 'shard' | 'paper-fleck';

export interface ClashParticle {
  piece: ParticlePiece;
  // Where it ends, in px from the impact point, and when it leaves (ms after the effect beat starts).
  dx: number;
  dy: number;
  delayMs: number;
}

// FNV-1a: a stable 32-bit number from "<sessionId>#<round>".
export function seedFrom(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// mulberry32: a small seeded generator, enough for a few particles.
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// What flies out of the blow (03 §6): paper flecks from a cut, metal sparks and stone chips from a smash, the clashing
// material from a draw, nothing from a seal (it presses inward). At most 10, so the stage stays readable.
export function clashParticles(kind: ClashKind, defender: Move, seed: number): ClashParticle[] {
  const next = random(seed);
  const burst = (piece: ParticlePiece, count: number, spread: number, rise: number): ClashParticle[] =>
    Array.from({ length: count }, (_, i) => {
      // Spread around a half circle that opens upward, with jitter; whole pixels only.
      const angle = Math.PI * (0.1 + (0.8 * (i + next())) / count);
      const reach = spread * (0.6 + 0.4 * next());
      return { piece, dx: Math.round(Math.cos(angle) * reach), dy: Math.round(-Math.sin(angle) * reach * rise), delayMs: Math.round(next() * 60) };
    });
  switch (kind) {
    case 'slash':
      return burst('paper-fleck', 6, 28, 0.8);
    case 'smash':
      return [...burst('spark-l', 3, 36, 1), ...burst('spark-s', 3, 30, 1), ...burst('shard', 4, 20, 0.6)];
    case 'seal':
      return [];
    case 'recoil':
      return burst(defender === 'rock' ? 'shard' : defender === 'paper' ? 'paper-fleck' : 'spark-s', 6, 32, 0.9);
  }
}
