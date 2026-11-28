import type { MatchResult, Move } from '@rps-arena/shared/types';
import { presenceOf } from '@rps-arena/shared/session-status';
import type { SessionView } from '../ags/session';
import type { MatchState } from '../match/matchMachine';
import type { Referee } from '../match/referee';

// The one line that says what is happening now. It is a live region, so it never contains a ticking timer, and it
// never names the opponent's move before the referee resolves (the E2E leak check reads it).
export function headline(match: MatchState, myMove: Move | null, opponentMoved: boolean, referee: Referee = { kind: 'backend' }): string {
  switch (match.phase) {
    case 'idle':
      return 'Ready for a match';
    case 'queueing':
      return 'Looking for an opponent';
    case 'matched':
      return 'Opponent found';
    case 'in_session':
      // ADR 007: an AMS duel cannot take moves until its dedicated server is up.
      if (referee.kind === 'waiting') return 'Connecting to the match server';
      if (referee.kind === 'failed') return 'The match server did not start';
      if (myMove) return opponentMoved ? 'The referee is deciding' : 'Waiting for your opponent';
      if (opponentMoved) return 'Your opponent has chosen. Your turn.';
      // ADR 012: from a rematch on, the round number says this is a new round of the same duel.
      return match.round > 1 ? `Round ${match.round}. Choose your move.` : 'Choose your move';
    case 'resolved':
      return 'Match over';
  }
}

export type OpponentStatus = { kind: 'present' | 'disconnected' | 'invited' | 'left'; userId: string } | { kind: 'waiting' };

// AGS keeps members in the list after they leave, so "not active" has three meanings: invited and not joined yet,
// disconnected with the seat still reserved (statusV2 DISCONNECTED until the inactive timeout, ADR 012), or gone.
// UX-10: the old screen said "waiting" for all of them.
export function opponentStatus(duel: SessionView | null, me: string): OpponentStatus {
  const others = duel?.members.filter((m) => m.userId !== me) ?? [];
  const present = others.find((m) => presenceOf(m.status) === 'active');
  if (present) return { kind: 'present', userId: present.userId };
  const disconnected = others.find((m) => presenceOf(m.status) === 'disconnected');
  if (disconnected) return { kind: 'disconnected', userId: disconnected.userId };
  const invited = others.find((m) => m.status === 'INVITED');
  if (invited) return { kind: 'invited', userId: invited.userId };
  const gone = others[0];
  return gone ? { kind: 'left', userId: gone.userId } : { kind: 'waiting' };
}

export type Verdict = 'win' | 'lose' | 'draw';

export const verdictOf = (result: MatchResult, me: string): Verdict =>
  result.winnerUserId === null ? 'draw' : result.winnerUserId === me ? 'win' : 'lose';

export const VERDICT_TEXT: Record<Verdict, string> = { win: 'You win', lose: 'You lose', draw: 'Draw' };

// Refusal codes from the referee (apps/server) mapped to what the player can do about them (R-27, UX-09).
export function nextStepFor(code: string | null): { text: string; href: string } | null {
  if (code === 'skin_not_owned') return { text: 'Unequip the skin in the Store', href: '#store' };
  return null;
}
