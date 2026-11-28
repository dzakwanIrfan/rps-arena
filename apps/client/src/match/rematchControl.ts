import { presenceOf, type Presence } from '@rps-arena/shared/session-status';
import type { RematchView } from '@rps-arena/shared/types';
import type { SessionView } from '../ags/session';
import type { MatchState } from './matchMachine';
import type { Referee } from './referee';

// ADR 012: what the Play again control shows after a round (docs/rematch-clash-audio/02 §7.1). Pure, so every row of
// that table is a unit test; MatchPanel renders the result and the store owns the facts.

export type RematchKind =
  | 'none' // no rematch here: no result yet, a Liar's Table, or an AMS duel whose server is not (or no longer) up
  | 'idle' // Play again is open
  | 'waiting' // you asked; waiting for the opponent
  | 'incoming' // the opponent asked
  | 'starting' // you accepted; the next round is opening
  | 'disconnected' // the opponent's Lobby is down; their seat is still reserved
  | 'left' // the opponent left the session
  | 'terminated' // the session was ended
  | 'declined' // one of you said no for this round
  | 'expired' // the last offer ran out; Play again works again
  | 'offline'; // your own Lobby connection is down

export type OpponentPresence = Presence | 'terminated';

export interface RematchInput {
  match: MatchState;
  view: RematchView | null;
  opponent: OpponentPresence | null;
  lobbyConnected: boolean;
  pending: 'request' | 'withdraw' | null;
  referee: Referee['kind'];
}

export interface RematchControl {
  kind: RematchKind;
  // Who ended the last offer, for the sentence ("RPS Tester 2 declined" or "You declined").
  endedBy: 'you' | 'them' | null;
  // The opponent took their own offer back; Play again stays open with one line saying so.
  canceledByThem: boolean;
  // A click is still on its way to the referee.
  busy: boolean;
}

// AGS: the opponent as the session reports them (statusV2 first). TERMINATED is told apart from the other ways of being
// gone, because then the whole session is over, not only the opponent's seat.
export function opponentPresence(duel: SessionView | null, me: string): OpponentPresence | null {
  const other = duel?.members.find((m) => m.userId !== me);
  if (!other) return null;
  return other.status === 'TERMINATED' ? 'terminated' : presenceOf(other.status);
}

// Kinds where nothing can change any more in this session, so polling for the rematch can stop.
export const isFinalRematch = (kind: RematchKind): boolean => kind === 'none' || kind === 'left' || kind === 'terminated' || kind === 'declined';

export function rematchControl({ match, view, opponent, lobbyConnected, pending, referee }: RematchInput): RematchControl {
  const control = (kind: RematchKind, endedBy: 'you' | 'them' | null = null, canceledByThem = false): RematchControl => ({
    kind,
    endedBy,
    canceledByThem,
    busy: pending !== null,
  });
  // The local backend and a claimed AMS server referee rematches (ADR 012, phase 4); a Liar's Table, or an AMS duel
  // still waiting for its server or whose server failed, does not.
  if (match.phase !== 'resolved' || (referee !== 'backend' && referee !== 'server')) return control('none');
  // Without Lobby this screen hears nothing, so it cannot offer what it cannot follow.
  if (!lobbyConnected) return control('offline');
  // AGS knows first whether the opponent is still here.
  if (opponent === 'terminated') return control('terminated');
  if (opponent === 'gone' || opponent === 'invited') return control('left');
  if (opponent === 'disconnected') return control('disconnected');
  if (!view) return control('idle');
  const endedBy = view.ended?.by ?? null;
  if (view.state === 'closed') return view.ended?.reason === 'opponent_left' ? control('left') : control('declined', endedBy);
  if (view.state === 'offered_by_you') return control('waiting');
  if (view.state === 'offered_by_them') return control(pending === 'request' ? 'starting' : 'incoming');
  if (view.ended?.reason === 'expired') return control('expired');
  return control('idle', endedBy, view.ended?.reason === 'cancelled' && endedBy === 'them');
}
