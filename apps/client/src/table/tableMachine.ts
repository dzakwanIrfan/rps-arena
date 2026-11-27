import { HOUSE_RULE_TEXT, LIARS_TABLE, stakeFor } from '@rps-arena/shared/liars';
import type { Move } from '@rps-arena/shared/types';
import type { TableHand, TableView } from '../ags/liarsTable';

// What this player can do at a Liar's Table right now (ADR 009). Derived from the referee's view only, so a late,
// duplicate, or out-of-order answer can never invent a step the referee did not report.
export type TableStep =
  | { kind: 'sit' }
  | { kind: 'wait_for_opponent' }
  | { kind: 'declare' }
  | { kind: 'declared'; move: Move }
  | { kind: 'lock'; theirs: Move | null }
  | { kind: 'locked'; move: Move | null }
  | { kind: 'call'; theirs: Move | null }
  | { kind: 'called' }
  | { kind: 'finished'; outcome: 'win' | 'lose' | 'draw'; mine: number; theirs: number }
  | { kind: 'cancelled'; wasSeated: boolean }
  | { kind: 'not_a_player' };

const other = (seat: 0 | 1): 0 | 1 => (seat === 0 ? 1 : 0);

// null: the referee has no table for this session yet, because nobody has sat down.
export function tableStep(view: TableView | null): TableStep {
  if (!view) return { kind: 'sit' };
  const seat = view.yourSeat;
  if (seat === null) return { kind: 'not_a_player' };
  const mine = view.seats[seat];
  const theirs = view.seats[other(seat)];
  if (!mine || !theirs) return { kind: 'not_a_player' };

  switch (view.status) {
    case 'WAITING':
      return mine.seated ? { kind: 'wait_for_opponent' } : { kind: 'sit' };
    case 'CANCELLED':
      return { kind: 'cancelled', wasSeated: mine.seated };
    case 'FINISHED': {
      const outcome = mine.chips > theirs.chips ? 'win' : mine.chips < theirs.chips ? 'lose' : 'draw';
      return { kind: 'finished', outcome, mine: mine.chips, theirs: theirs.chips };
    }
    case 'ACTIVE':
      break;
  }
  switch (view.phase) {
    case 'DECLARE':
      return mine.hasDeclared && mine.declared ? { kind: 'declared', move: mine.declared } : { kind: 'declare' };
    case 'LOCK':
      return mine.locked ? { kind: 'locked', move: mine.lockedMove } : { kind: 'lock', theirs: theirs.declared };
    case 'CALL':
      return mine.actedCall ? { kind: 'called' } : { kind: 'call', theirs: theirs.declared };
    case 'DONE':
      return { kind: 'called' };
  }
}

// How far a view has progressed. Every field only grows during one table, so comparing keys tells an old answer
// (a poll that left before a move) from a new one, whichever arrives last.
const STATUS_RANK = { WAITING: 0, ACTIVE: 1, FINISHED: 2, CANCELLED: 2 } as const;
const PHASE_RANK = { DECLARE: 0, LOCK: 1, CALL: 2, DONE: 3 } as const;

function progressKey(v: TableView): number[] {
  const acted = v.seats.reduce((n, s) => n + Number(s.seated) + Number(s.hasDeclared) + Number(s.locked) + Number(s.actedCall), 0);
  return [STATUS_RANK[v.status], v.hands.length, v.hand, PHASE_RANK[v.phase], acted];
}

// The view to keep: the incoming one unless it is behind the current one. A different table always replaces it.
export function newerView(current: TableView | null, incoming: TableView): TableView {
  if (!current || current.sessionId !== incoming.sessionId) return incoming;
  const a = progressKey(current);
  const b = progressKey(incoming);
  for (let i = 0; i < a.length; i += 1) {
    if (b[i]! !== a[i]!) return b[i]! > a[i]! ? incoming : current;
  }
  return incoming;
}

export const isTableOver = (view: TableView | null): boolean => view?.status === 'FINISHED' || view?.status === 'CANCELLED';

// The live-region line. It never names a move: the opponent's declaration and the reveal are shown elsewhere.
export function tableHeadline(step: TableStep, view: TableView | null): string {
  const hand = view ? `Hand ${view.hand} of ${view.handsTotal || LIARS_TABLE.hands}` : '';
  switch (step.kind) {
    case 'sit':
      return 'Take your seat';
    case 'wait_for_opponent':
      return 'Waiting for your opponent to sit';
    case 'declare':
      return `${hand}: declare a move`;
    case 'declared':
      return `${hand}: waiting for their declaration`;
    case 'lock':
      return `${hand}: lock your real move`;
    case 'locked':
      return `${hand}: waiting for their lock`;
    case 'call':
      return `${hand}: call or let it stand`;
    case 'called':
      return `${hand}: waiting for the reveal`;
    case 'finished':
      return 'Table over';
    case 'cancelled':
      return 'Table cancelled';
    case 'not_a_player':
      return 'You are not at this table';
  }
}

// The house rule in a few words, for a score row; the referee read it from the session the override wrote.
export function houseRuleText(view: TableView | null): string {
  if (!view) return 'Shown when you sit';
  switch (view.houseRule) {
    case 'NONE':
      return 'Standard rules';
    case 'INVERSION':
      return 'Inversion: the losing move wins';
    case 'DOUBLE_STAKES':
      return `Double stakes: ${stakeFor(view.houseRule)} chips a hand`;
    case 'BANNED_MOVE':
      return view.bannedMove ? `Banned move: ${view.bannedMove}` : 'Banned move';
  }
}

export interface HandLine {
  title: string;
  detail: string;
  chips: string;
}

// One revealed hand from this player's side: what each side said, what each played, and who called.
export function handLine(hand: TableHand, you: 0 | 1): HandLine {
  const them = other(you);
  const mine = hand.seats[you];
  const theirs = hand.seats[them];
  const result = hand.winner === null ? 'draw' : hand.winner === you ? 'you won' : 'they won';
  const said = (s: TableHand['seats'][number] | undefined, who: string) =>
    s ? `${who} said ${s.declared ?? 'nothing'}, played ${s.locked ?? 'nothing'}${s.lied ? ' (bluff)' : ''}.` : '';
  const calls: string[] = [];
  if (mine?.called) calls.push(`You called: ${theirs?.lied ? 'right' : 'wrong'}.`);
  if (theirs?.called) calls.push(`They called: ${mine?.lied ? 'right' : 'wrong'}.`);
  return {
    title: `Hand ${hand.number}: ${result}`,
    detail: [said(mine, 'You'), said(theirs, 'They'), ...calls].filter(Boolean).join(' '),
    chips: `${hand.chipsAfter[you] ?? 0} to ${hand.chipsAfter[them] ?? 0}`,
  };
}

// The line under the headline: what the current step means, in the table's own numbers.
export function tableHint(step: TableStep, view: TableView | null): string {
  const buyIn = view?.buyIn || LIARS_TABLE.buyIn;
  switch (step.kind) {
    case 'sit':
      return `Sitting down takes ${buyIn} RPSC from your wallet and gives you ${LIARS_TABLE.startChips} chips. Five hands, and the chips left at the end come back as RPSC.`;
    case 'wait_for_opponent':
      return `If your opponent does not sit within ${LIARS_TABLE.sitSeconds} seconds, the table is cancelled and your buy-in comes back.`;
    case 'declare':
    case 'declared':
      // The house rule changes how a hand is won, so it is spelled out where each hand starts.
      return `Declare any move. It may be a lie. Both declarations open together.${view && view.houseRule !== 'NONE' ? ` ${HOUSE_RULE_TEXT[view.houseRule]}` : ''}`;
    case 'lock':
    case 'locked':
      return 'Lock the move you really play. It can differ from what you declared, and it stays hidden until the reveal.';
    case 'call':
    case 'called':
      return `Call if you think their declaration is a lie. Right, and they pay you ${LIARS_TABLE.callPenalty} chips. Wrong, and you pay them ${LIARS_TABLE.callPenalty}.`;
    case 'finished':
      return 'The player with more chips wins the table. Your chips come back as RPSC.';
    case 'cancelled':
      return step.wasSeated ? 'Your opponent did not sit down in time. Your buy-in comes back to your wallet.' : 'The table closed before you sat down, so nothing was taken from you.';
    case 'not_a_player':
      return 'Your account holds neither seat at this table. Leave the session to find your own.';
  }
}
