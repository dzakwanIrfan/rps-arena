import { matchKey } from '@rps-arena/shared/types';
import { getAuthState } from '../ags/auth';
import { createSequencer, useSequencer, type SequencerState } from '../components/game/sequencer';
import { motionDurations, motionMode } from '../lib/motion';
import { screenFromHash } from '../shell/screens';
import type { Move } from '@rps-arena/shared/types';
import { clashKind, clashScript, clashWinner, type ClashBeat, type ClashBeatKind, type ClashKind, type ClashScript, type ClashWinner } from './clashScript';
import { getMatchStore, subscribeMatch } from './matchStore';

// ADR 013: the classic duel's clash, played once per round (docs/rematch-clash-audio/03 §4.4). It follows the match
// store like table/tableSequencer.ts follows the table store, and never writes to it: the verdict, the captions, and
// the opponent's move are in the DOM from the first resolved frame (the E2E contract); this only decides which beat
// the stage shows and whether the result controls wait. No React effect starts it, so StrictMode cannot play it twice.

// null: no result on screen; 'done': the still final frame.
export type ClashFrame = ClashBeatKind | 'done' | null;
export type ClashStage = SequencerState<ClashFrame, ClashBeat>;

const sequencer = createSequencer<ClashFrame, ClashBeat>(null);
let current: string | null = null;

// What the audio director (ADR 014) needs to hear this clash: the script it plays along to. `skipped` is a clash that
// went straight to its final frame (nobody watching), which only gets its stinger.
export interface ClashCue {
  key: string;
  kind: ClashKind;
  winner: ClashWinner;
  // The move both played, for a draw's material.
  material: Move | null;
  script: ClashScript | null;
  skipped: boolean;
}
let cue: ClashCue | null = null;

// Nobody watches a hidden Arena or a background tab, and hidden elements do not animate: show the end at once.
function watched(): boolean {
  if (typeof document === 'undefined' || typeof location === 'undefined') return false;
  return !document.hidden && screenFromHash(location.hash) === 'arena';
}

subscribeMatch(() => {
  const { match } = getMatchStore();
  if (match.phase !== 'resolved') {
    if (current !== null) {
      current = null;
      cue = null;
      sequencer.reset(null);
    }
    return;
  }
  const key = matchKey(match.sessionId, match.round);
  if (key === current) return;
  current = key;
  const auth = getAuthState();
  const me = auth.kind === 'signed-in' ? auth.session.userId : '';
  const opponent = Object.keys(match.result.moves).find((id) => id !== me);
  const mine = match.result.moves[me];
  const theirs = opponent ? match.result.moves[opponent] : undefined;
  const winner = clashWinner(match.result, me);
  const kind = mine && theirs ? clashKind(mine, theirs) : 'recoil';
  const material = kind === 'recoil' ? (mine ?? null) : null;
  // Set before the sequencer announces anything, so a listener reading it on the first beat sees this round.
  cue = { key, kind, winner, material, script: null, skipped: true };
  sequencer.reset(null);
  if (!mine || !theirs || !watched()) {
    sequencer.reset('done');
    return;
  }
  const script = clashScript({ kind, winner, durations: motionDurations(motionMode()) });
  cue = { ...cue, script, skipped: false };
  sequencer.push(script.beats, 'done');
});

export const skipClash = (): void => sequencer.skip();
export const getClashStage = (): ClashStage => sequencer.getState();
export const subscribeClash = (listener: () => void): (() => void) => sequencer.subscribe(listener);
export const getClashCue = (): ClashCue | null => cue;
export const useClashStage = (): ClashStage => useSequencer(sequencer);
