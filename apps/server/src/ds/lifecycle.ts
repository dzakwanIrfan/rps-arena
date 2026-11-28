// AMS (ADR 007): one dedicated server, one game session. A pure state machine, so every exit decision is testable
// without a watchdog, a clock, or AGS. main.ts feeds it events and acts on `exit` once it is set.
//
//   starting --ready_sent--> ready --claimed--> in_session --resolved--> resolved --tick (grace over)--> exit 0
//   ADR 012: resolved --round_started--> in_session (a rematch: the next round of the same session, same server).
//   rematch_activity (an offer opened, taken back, declined, or expired) restarts the grace period, so an open offer
//   never outlives its server. AMS: the fleet's session timeout (1800 s) still caps the whole session.
//   drain: starting/ready exit 0 at once; in_session/resolved finish the round first (players keep their result), and
//   no new round starts. tick in_session past matchTimeoutMs (a player never moved): exit 0. fatal anywhere: exit 1.

export type DsPhase = 'starting' | 'ready' | 'in_session' | 'resolved';

export interface DsExit {
  code: 0 | 1;
  reason: string;
}

export interface DsState {
  phase: DsPhase;
  sessionId: string | null;
  // When the current round began (the claim for round 1, the rematch for later rounds).
  claimedAt: number | null;
  resolvedAt: number | null;
  // ADR 012: rounds played in this session, and the last rematch activity (extends the grace period).
  round: number;
  lastActivityAt: number | null;
  draining: boolean;
  exit: DsExit | null;
}

export type DsEvent =
  | { type: 'ready_sent' }
  | { type: 'claimed'; sessionId: string; at: number }
  | { type: 'resolved'; at: number }
  | { type: 'round_started'; round: number; at: number }
  | { type: 'rematch_activity'; at: number }
  | { type: 'drain' }
  | { type: 'tick'; at: number }
  | { type: 'fatal'; reason: string };

export interface DsTimings {
  // After the referee decides, both clients still fetch the result (and may agree to a rematch); then it leaves.
  resultGraceMs: number;
  // A round with no result by then is abandoned (a player left or never moved).
  matchTimeoutMs: number;
}

export const DEFAULT_TIMINGS: DsTimings = { resultGraceMs: 60_000, matchTimeoutMs: 180_000 };

export const INITIAL_DS_STATE: DsState = {
  phase: 'starting',
  sessionId: null,
  claimedAt: null,
  resolvedAt: null,
  round: 1,
  lastActivityAt: null,
  draining: false,
  exit: null,
};

const finished = (state: DsState): string => {
  const rounds = state.round === 1 ? 'match finished' : `match finished after ${state.round} rounds`;
  return state.draining ? `${rounds} while draining` : rounds;
};

export function nextDsState(state: DsState, event: DsEvent, timings: DsTimings = DEFAULT_TIMINGS): DsState {
  if (state.exit) return state;
  switch (event.type) {
    case 'fatal':
      // AMS: a non-zero exit is recorded as a crash and the server is replaced; logs are sampled for crashes.
      return { ...state, exit: { code: 1, reason: event.reason } };
    case 'ready_sent':
      return state.phase === 'starting' ? { ...state, phase: 'ready' } : state;
    case 'claimed':
      // A second claim notice for the same or another session changes nothing: this process referees one match.
      return state.phase === 'ready' ? { ...state, phase: 'in_session', sessionId: event.sessionId, claimedAt: event.at } : state;
    case 'resolved':
      return state.phase === 'in_session' ? { ...state, phase: 'resolved', resolvedAt: event.at, lastActivityAt: null } : state;
    case 'round_started':
      // A draining server plays no new round; the referee already refuses new offers then (allowRematch).
      return state.phase === 'resolved' && !state.draining && event.round > state.round
        ? { ...state, phase: 'in_session', round: event.round, claimedAt: event.at, resolvedAt: null, lastActivityAt: null }
        : state;
    case 'rematch_activity':
      return state.phase === 'resolved' ? { ...state, lastActivityAt: event.at } : state;
    case 'drain':
      // AMS: an idle server leaves at once; one holding a match finishes it, so no player loses a decided round.
      if (state.phase === 'starting' || state.phase === 'ready') return { ...state, draining: true, exit: { code: 0, reason: 'drained while idle' } };
      return { ...state, draining: true };
    case 'tick':
      if (state.phase === 'resolved' && state.resolvedAt !== null) {
        const since = Math.max(state.resolvedAt, state.lastActivityAt ?? 0);
        if (event.at - since >= timings.resultGraceMs) return { ...state, exit: { code: 0, reason: finished(state) } };
      }
      if (state.phase === 'in_session' && state.claimedAt !== null && event.at - state.claimedAt >= timings.matchTimeoutMs) {
        return { ...state, exit: { code: 0, reason: 'match abandoned: no result before the match timeout' } };
      }
      return state;
  }
}
