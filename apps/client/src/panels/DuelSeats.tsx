import type { Look } from '@rps-arena/shared/profile';
import type { Move } from '@rps-arena/shared/types';
import { MoveCard } from '../components/game/MoveCard';
import { PlayerPod, type PodState } from '../components/game/PlayerPod';

// The classic duel (Quick Match, Private Duel) on the gameplay kit (ADR 010, UI overhaul F6): both seats with their
// one pick. Before the referee decides only whether the opponent picked is known, never what; the result card
// (VerdictCard) takes over once the round is resolved.

export type DuelOpponent = 'present' | 'disconnected' | 'invited' | 'left' | 'waiting';

export interface DuelSeatStatus {
  state: PodState;
  label: string;
  spotlight: boolean;
}

// Who still owes the round a pick. While the match server is starting (AMS), nobody can pick yet.
export function duelSeatStatus(side: 'you' | 'them', o: { myMove: Move | null; opponentMoved: boolean; opponent: DuelOpponent; connecting: boolean }): DuelSeatStatus {
  if (o.connecting) return { state: 'idle', label: 'Connecting', spotlight: false };
  if (side === 'you') {
    return o.myMove ? { state: 'ready', label: 'Ready', spotlight: false } : { state: 'acting', label: 'Your move', spotlight: true };
  }
  if (o.opponent === 'left') return { state: 'absent', label: 'Left', spotlight: false };
  // ADR 012: the seat is still reserved; AGS drops it after the inactive timeout if they do not come back.
  if (o.opponent === 'disconnected') return { state: 'absent', label: 'Disconnected', spotlight: false };
  if (o.opponent === 'invited' || o.opponent === 'waiting') return { state: 'absent', label: 'Not joined yet', spotlight: false };
  if (o.opponentMoved) return { state: 'ready', label: 'Ready', spotlight: false };
  return { state: 'acting', label: 'Thinking', spotlight: Boolean(o.myMove) };
}

export function DuelSeats({
  opponentName,
  opponent,
  myMove,
  mySkin,
  opponentMoved,
  connecting,
  opponentLook = null,
  myLook = null,
}: {
  opponentName: string;
  // ADR 011: each seat shows its player's pixel avatar.
  opponentLook?: Look | null;
  myLook?: Look | null;
  opponent: DuelOpponent;
  myMove: Move | null;
  mySkin: string | null;
  opponentMoved: boolean;
  connecting: boolean;
}) {
  const o = { myMove, opponentMoved, opponent, connecting };
  const them = duelSeatStatus('them', o);
  const you = duelSeatStatus('you', o);
  return (
    <div className="duel-seats">
      <PlayerPod side="them" name={opponentName} chips={null} state={them.state} label={them.label} spotlight={them.spotlight} avatar={opponentLook}>
        <MoveCard kind="pick" move={null} state={opponentMoved ? 'down' : 'empty'} />
      </PlayerPod>
      <PlayerPod side="you" name="You" chips={null} state={you.state} label={you.label} spotlight={you.spotlight} avatar={myLook}>
        <MoveCard kind="pick" move={myMove} skin={mySkin} state={myMove ? 'up' : 'empty'} />
      </PlayerPod>
    </div>
  );
}
