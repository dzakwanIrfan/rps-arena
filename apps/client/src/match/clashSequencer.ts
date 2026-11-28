import { matchKey } from '@rps-arena/shared/types';
import { getAuthState } from '../ags/auth';
import { createSequencer, useSequencer, type SequencerState } from '../components/game/sequencer';
import { motionDurations, motionMode } from '../lib/motion';
import { screenFromHash } from '../shell/screens';
import { clashKind, clashScript, clashWinner, type ClashBeat, type ClashBeatKind } from './clashScript';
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
  sequencer.reset(null);
  if (!mine || !theirs || !watched()) {
    sequencer.reset('done');
    return;
  }
  const script = clashScript({ kind: clashKind(mine, theirs), winner: clashWinner(match.result, me), durations: motionDurations(motionMode()) });
  sequencer.push(script.beats, 'done');
});

export const skipClash = (): void => sequencer.skip();
export const getClashStage = (): ClashStage => sequencer.getState();
export const useClashStage = (): ClashStage => useSequencer(sequencer);
