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
