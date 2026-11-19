// AMS (ADR 007): one dedicated server, one match. A pure state machine, so every exit decision is testable without a
// watchdog, a clock, or AGS. main.ts feeds it events and acts on `exit` once it is set.
//
//   starting --ready_sent--> ready --claimed--> in_session --resolved--> resolved --tick (grace over)--> exit 0
//   drain: starting/ready exit 0 at once; in_session/resolved finish the match first (players keep their result).
//   tick in_session past matchTimeoutMs (a player never moved): exit 0, no result. fatal anywhere: exit 1.

export type DsPhase = 'starting' | 'ready' | 'in_session' | 'resolved';

export interface DsExit {
  code: 0 | 1;
  reason: string;
}

export interface DsState {
  phase: DsPhase;
  sessionId: string | null;
  claimedAt: number | null;
  resolvedAt: number | null;
  draining: boolean;
  exit: DsExit | null;
}

export type DsEvent =
  | { type: 'ready_sent' }
  | { type: 'claimed'; sessionId: string; at: number }
  | { type: 'resolved'; at: number }
  | { type: 'drain' }
  | { type: 'tick'; at: number }
  | { type: 'fatal'; reason: string };

export interface DsTimings {
  // After the referee decides, both clients still fetch the result from this server; then it leaves.
  resultGraceMs: number;
  // A claimed match with no result by then is abandoned (a player left or never moved).
  matchTimeoutMs: number;
}

export const DEFAULT_TIMINGS: DsTimings = { resultGraceMs: 60_000, matchTimeoutMs: 180_000 };

export const INITIAL_DS_STATE: DsState = { phase: 'starting', sessionId: null, claimedAt: null, resolvedAt: null, draining: false, exit: null };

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
      return state.phase === 'in_session' ? { ...state, phase: 'resolved', resolvedAt: event.at } : state;
    case 'drain':
      // AMS: an idle server leaves at once; one holding a match finishes it, so no player loses a decided round.
      if (state.phase === 'starting' || state.phase === 'ready') return { ...state, draining: true, exit: { code: 0, reason: 'drained while idle' } };
      return { ...state, draining: true };
    case 'tick':
      if (state.phase === 'resolved' && state.resolvedAt !== null && event.at - state.resolvedAt >= timings.resultGraceMs) {
        return { ...state, exit: { code: 0, reason: state.draining ? 'match finished while draining' : 'match finished' } };
      }
      if (state.phase === 'in_session' && state.claimedAt !== null && event.at - state.claimedAt >= timings.matchTimeoutMs) {
        return { ...state, exit: { code: 0, reason: 'match abandoned: no result before the match timeout' } };
      }
      return state;
  }
}
