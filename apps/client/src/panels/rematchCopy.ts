import type { RematchControl } from '../match/rematchControl';
import type { Verdict } from './arena';

// ADR 012: the one line under a result that says where the rematch stands (docs/rematch-clash-audio/02 §8.2-8.3).
// Player words only; null when there is nothing to say (no rematch here, or the reconnect notice already says it).
export function rematchLine(control: RematchControl, opponent: string, verdict: Verdict, nextRound: number): string | null {
  switch (control.kind) {
    case 'idle':
      if (control.canceledByThem) return `${opponent} canceled the rematch.`;
      return verdict === 'draw' ? 'Draw. Play again to settle it.' : 'Play again, or leave the match to free your seat.';
    case 'waiting':
      return `Waiting for ${opponent} to accept.`;
    case 'incoming':
      return `${opponent} wants a rematch.`;
    case 'starting':
      return `Rematch on. Round ${nextRound}.`;
    case 'disconnected':
      return `${opponent} lost connection. The rematch waits for them.`;
    case 'left':
      return `${opponent} left the session.`;
    case 'terminated':
      return 'This session has ended.';
    case 'declined':
      return control.endedBy === 'you' ? 'You declined the rematch.' : `${opponent} declined the rematch.`;
    case 'expired':
      return 'The rematch offer ran out. Play again to ask once more.';
    case 'offline':
    case 'none':
      return null;
  }
}

// Seconds left on an open offer, from when this screen received it (the referee's clock is not this browser's).
export function secondsLeft(receivedAt: number, expiresInMs: number | null, now: number): number | null {
  if (expiresInMs === null) return null;
  return Math.max(0, Math.ceil((receivedAt + expiresInMs - now) / 1000));
}

// Play again can be pressed: no reason stands in the way.
export const canAskForRematch = (control: RematchControl): boolean => (control.kind === 'idle' || control.kind === 'expired') && !control.busy;
