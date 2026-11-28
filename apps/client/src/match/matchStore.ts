import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import { TELEMETRY_EVENTS } from '@rps-arena/shared/telemetry-events';
import type { MatchStatusResponse, Move, RematchView } from '@rps-arena/shared/types';
import { currentAccessToken, getAuthState, subscribeAuth } from '../ags/auth';
import { equippedSkinFor } from '../ags/commerce';
import { track } from '../ags/telemetry';
import { BackendError, fetchMatchStatus, sendRematch, sendRematchOnUnload, submitMove } from '../api';
import { describeError, httpStatusOf } from '../ags/errors';
import { getTable } from '../ags/liarsTable';
import { getLobbyState, onNotification, setActivity } from '../ags/lobby';
import { cancelTicket, cancelTicketOnUnload, createTicket, ticketStatus } from '../ags/matchmaking';
import {
  createParty,
  createPrivateDuel,
  getGameSession,
  inviteToParty,
  isActiveMember,
  isActiveStatus,
  joinGameSession,
  joinParty,
  kickFromParty,
  leaveGameSession,
  leaveParty,
  myDuels,
  myParties,
  rejectGameSession,
  rejectParty,
  type SessionView,
} from '../ags/session';
import { resolveDisplayNames } from '../ags/users';
import { getMatchServer, matchPoolFor } from '../state/matchServer';
import { IDLE, nextMatchState, type MatchEvent, type MatchState } from './matchMachine';
import { isFromThisQueue, type QueueOrigin } from './adopt';
import { refereeBase, refereeFor, type Referee } from './referee';
import { isFinalRematch, opponentPresence, rematchControl, type RematchControl } from './rematchControl';

export interface MatchStoreState {
  match: MatchState;
  duel: SessionView | null;
  // Who decides the current duel: the local backend, or the AMS server Session claimed for it (ADR 007).
  referee: Referee;
  party: SessionView | null;
  partyInvites: SessionView[];
  duelInvites: SessionView[];
  // ADR 012: the referee's rematch offer for the next round (from the last status), when it arrived (for the
  // countdown), and a rematch click still on its way.
  rematch: RematchView | null;
  rematchReceivedAt: number;
  rematchPending: 'request' | 'withdraw' | null;
  myMove: Move | null;
  opponentMoved: boolean;
  busy: boolean;
  error: string | null;
  // The backend's refusal code behind the error (skin_not_owned, ...), so the screen can offer the next step.
  errorCode: string | null;
}

const INITIAL: MatchStoreState = {
  match: IDLE,
  duel: null,
  referee: { kind: 'backend' },
  party: null,
  partyInvites: [],
  duelInvites: [],
  rematch: null,
  rematchReceivedAt: 0,
  rematchPending: null,
  myMove: null,
  opponentMoved: false,
  busy: false,
  error: null,
  errorCode: null,
};
const POLL_MS = 3_000;

let state = INITIAL;
let pollTimer: ReturnType<typeof setInterval> | undefined;
// Consecutive polls (at POLL_MS) that found neither the ticket nor a session; see checkProgress.
const MISSING_TICKET_POLLS = 3;
let missingTicket = { ticketId: '', polls: 0 };
let signedInAs: string | null = null;
// The template the current Quick Match leads to, so a queueing player adopts only a duel from this queue.
let queuedTemplate: string = AGS_CONFIG.sessionTemplates.duel;
// True while the visible error came from a background poll; the next successful poll clears it (UX-11).
let errorFromPoll = false;
const listeners = new Set<() => void>();

export const getMatchStore = (): MatchStoreState => state;

export function subscribeMatch(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function set(patch: Partial<MatchStoreState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

// The duel and its referee always change together, so the referee can never point at another session's server.
const setDuel = (duel: SessionView | null): void => set({ duel, referee: refereeFor(duel) });

const myUserId = (): string | null => {
  const auth = getAuthState();
  return auth.kind === 'signed-in' ? auth.session.userId : null;
};

export function dispatchMatch(event: MatchEvent): void {
  const next = nextMatchState(state.match, event);
  if (next === state.match) return;
  const prev = state.match;
  const samePlace = (prev.phase === 'in_session' || prev.phase === 'resolved') && next.phase === 'in_session' && prev.sessionId === next.sessionId;
  // A new session or a new round (rematch) starts clean: no move, no result, no offer, no error from the last round.
  const freshRound = next.phase === 'in_session' && (!samePlace || prev.round !== next.round);
  const clean = { myMove: null, opponentMoved: false, rematch: null, rematchPending: null };
  set({ match: next, ...(freshRound ? { ...clean, error: null, errorCode: null } : next.phase === 'idle' || next.phase === 'queueing' ? clean : {}) });
  // AGS: presence follows the match, so friends see who is queueing or playing.
  void setActivity(next.phase === 'queueing' ? 'queue' : next.phase === 'matched' || next.phase === 'in_session' ? 'match' : 'menu');
  clearInterval(pollTimer);
  // Polling is only the fallback for notifications that arrive late or never, while waiting for a match or its result.
  // ADR 012: after a result the poll keeps the rematch offer and the opponent's seat current, until nothing can change.
  if (next.phase === 'queueing' || next.phase === 'matched' || next.phase === 'in_session' || next.phase === 'resolved') {
    pollTimer = setInterval(() => void checkProgress(), POLL_MS);
  }
}

const myId = (): string => myUserId() ?? '';

// The Play again control for the current state (match/rematchControl.ts).
export function currentRematch(s: MatchStoreState = state): RematchControl {
  return rematchControl({
    match: s.match,
    view: s.rematch,
    opponent: opponentPresence(s.duel, myId()),
    lobbyConnected: getLobbyState().connection.kind === 'connected',
    pending: s.rematchPending,
    referee: s.referee.kind,
  });
}

const codeOf = (err: unknown): string | null => (err instanceof BackendError ? err.code : null);

function pollFailed(message: string, code: string | null = null): void {
  errorFromPoll = true;
  set({ error: message, errorCode: code });
}

function pollSucceeded(): void {
  if (!errorFromPoll) return;
  errorFromPoll = false;
  set({ error: null, errorCode: null });
}

export function clearError(): void {
  errorFromPoll = false;
  set({ error: null, errorCode: null });
}

async function run(action: string, work: () => Promise<void>): Promise<void> {
  errorFromPoll = false;
  set({ busy: true, error: null, errorCode: null });
  try {
    await work();
  } catch (err) {
    set({ error: describeError(err, action), errorCode: codeOf(err) });
  } finally {
    set({ busy: false });
  }
}

const ignore404 = (err: unknown): void => {
  if (httpStatusOf(err) !== 404) throw err;
};

async function withNames<T extends SessionView | null>(session: T): Promise<T> {
  if (session) await resolveDisplayNames(session.members.map((m) => m.userId)).catch(() => undefined);
  return session;
}

async function enterDuel(sessionId: string): Promise<void> {
  const me = myUserId();
  if (!me) return;
  let session = await getGameSession(sessionId);
  // AGS: with Auto Join the player is already JOINED; otherwise the session holds an INVITED seat to claim.
  if (!isActiveMember(session, me)) session = await joinGameSession(sessionId);
  setDuel(await withNames(session));
  dispatchMatch({ type: 'SESSION_JOINED', sessionId });
}

// Without an origin (after sign-in) any unfinished duel is resumed; while queueing, only one from this queue.
async function adoptActiveDuel(origin?: QueueOrigin): Promise<boolean> {
  const me = myUserId();
  if (!me) return false;
  for (const duel of (await myDuels('JOINED')).filter((s) => isActiveMember(s, me) && (!origin || isFromThisQueue(s, origin)))) {
    // AGS keeps a player JOINED in a finished duel until they leave or it times out (found live: closing the tab after
    // a match made the next queue adopt the old duel). The referee knows which duels are over; leave those instead.
    // An AMS duel whose server failed or already ended has nobody left to referee it, so it is left too.
    const referee = refereeFor(duel);
    const base = refereeBase(referee);
    const status = base ? await fetchMatchStatus(duel.id, base).catch(() => null) : null;
    // ADR 009: a Liar's Table session is over once its table finished or was cancelled. No table yet means nobody
    // has sat down, so that session is still open.
    const table = referee.kind === 'table' ? await getTable(duel.id).catch(() => null) : null;
    const tableOver = table?.status === 'FINISHED' || table?.status === 'CANCELLED';
    if (status?.status === 'resolved' || referee.kind === 'failed' || tableOver) {
      await leaveGameSession(duel.id).catch(ignore404);
      continue;
    }
    setDuel(await withNames(duel));
    dispatchMatch({ type: 'SESSION_JOINED', sessionId: duel.id });
    return true;
  }
  return false;
}

function applyStatus(status: MatchStatusResponse): void {
  const current = state.match;
  if ((current.phase !== 'in_session' && current.phase !== 'resolved') || current.sessionId !== status.sessionId) return;
  // A reply about an older round (a slow poll) says nothing about the round being played now.
  if (status.round < current.round) return;
  // ADR 012: the referee is on a later round: both players agreed to a rematch (or this screen adopted the duel late).
  if (status.round > current.round) dispatchMatch({ type: 'ROUND_STARTED', sessionId: status.sessionId, round: status.round });
  set({ opponentMoved: status.opponentMoved, rematch: status.rematch, rematchReceivedAt: Date.now() });
  if (status.status === 'resolved' && status.result) dispatchMatch({ type: 'MATCH_RESOLVED', sessionId: status.sessionId, result: status.result });
  if (state.match.phase === 'resolved' && isFinalRematch(currentRematch().kind)) clearInterval(pollTimer);
}

async function checkResult(sessionId: string): Promise<void> {
  try {
    // ADR 007: until Session reports the AMS server AVAILABLE, polling re-reads the session (fallback for the
    // DS status notification); then it asks that server, not the local backend.
    // ADR 012: after a result the session is re-read too, so a departed or disconnected opponent shows even when the
    // Lobby notification for it is late or lost.
    if (state.referee.kind === 'waiting' || state.match.phase === 'resolved') setDuel(await withNames(await getGameSession(sessionId)));
    const referee = state.referee;
    if (referee.kind === 'failed') {
      pollFailed(`The match server could not start (${referee.status}). Leave the match and find a new one.`, 'ds_failed');
      return;
    }
    const base = refereeBase(referee);
    if (!base) return pollSucceeded();
    applyStatus(await fetchMatchStatus(sessionId, base));
    pollSucceeded();
  } catch (err) {
    // 403 from the referee: AGS no longer lists this player in the session (kicked, timed out, or left elsewhere).
    if (err instanceof BackendError && err.status === 403) {
      setDuel(null);
      dispatchMatch({ type: 'LEFT_SESSION', notice: 'You are no longer in that game session.' });
      return;
    }
    pollFailed(describeError(err, 'Checking the match result'), codeOf(err));
  }
}

async function checkProgress(): Promise<void> {
  const current = state.match;
  if (current.phase === 'in_session' || current.phase === 'resolved') return checkResult(current.sessionId);
  try {
    if (current.phase === 'queueing') {
      const status = await ticketStatus(current.ticketId);
      if (status.matchFound && status.sessionId) dispatchMatch({ type: 'MATCH_FOUND', sessionId: status.sessionId });
    }
    const now = state.match;
    if (now.phase === 'matched') await enterDuel(now.sessionId);
    else if (now.phase === 'queueing') await adoptActiveDuel({ template: queuedTemplate, since: now.since });
    pollSucceeded();
  } catch (err) {
    // AGS: a ticket that matched or expired can disappear (404); the player's own sessions then say which it was.
    const queued = state.match;
    if (httpStatusOf(err) === 404 && queued.phase === 'queueing') {
      if (await adoptActiveDuel({ template: queuedTemplate, since: queued.since }).catch(() => false)) return;
      // A just-matched ticket can 404 before the session lists this player as JOINED, so one 404 is not proof of
      // expiry. Keep queueing until several polls in a row find neither the ticket nor a session.
      const polls = missingTicket.ticketId === queued.ticketId ? missingTicket.polls + 1 : 1;
      missingTicket = { ticketId: queued.ticketId, polls };
      if (polls >= MISSING_TICKET_POLLS) dispatchMatch({ type: 'TICKET_EXPIRED' });
      return;
    }
    pollFailed(describeError(err, 'Checking matchmaking progress'));
  }
}

// Rebuilds party, invites, and a running duel from AGS, the source of truth after a notification or a sign-in.
export async function refreshFromAgs(): Promise<void> {
  const me = myUserId();
  if (!me) return;
  try {
    const [parties, partyInvites, duelInvites] = await Promise.all([myParties('JOINED'), myParties('INVITED'), myDuels('INVITED')]);
    const party = parties.find((p) => isActiveMember(p, me)) ?? null;
    await resolveDisplayNames([...[party, ...partyInvites, ...duelInvites].flatMap((s) => s?.members.map((m) => m.userId) ?? [])]).catch(() => undefined);
    set({ party, partyInvites, duelInvites });
    if (state.match.phase === 'idle') await adoptActiveDuel();
    else if (state.match.phase === 'in_session' || state.match.phase === 'resolved') setDuel(await withNames(await getGameSession(state.match.sessionId)));
  } catch (err) {
    set({ error: describeError(err, 'Loading parties and sessions') });
  }
}

// AGS: notifications only say "something changed"; re-reading AGS makes their order and duplicates irrelevant.
// AGS: Session v2 topics seen live: OnPartyInvited, OnPartyMembersChanged. Matching on keywords also covers the game
// session and matchmaking topics without listing each one. VERIFY: the DS status topic name (OnDSStatusChanged).
const SESSION_TOPICS = /party|session|match|ticket|dsstatus/i;
onNotification((topic) => {
  // Our own backend's signal: the referee resolved the match, so fetch the result now instead of at the next poll.
  // ADR 012: the referee's rematch signal means the same: read the match again.
  if (topic === AGS_CONFIG.lobbyTopics.matchResolved || topic === AGS_CONFIG.lobbyTopics.rematchUpdate) {
    void checkProgress();
    return;
  }
  if (!SESSION_TOPICS.test(topic)) return;
  void refreshFromAgs();
  void checkProgress();
});

subscribeAuth(() => {
  const me = myUserId();
  if (me && me !== signedInAs) {
    signedInAs = me;
    void refreshFromAgs();
  } else if (!me && signedInAs) {
    signedInAs = null;
    clearInterval(pollTimer);
    state = INITIAL;
    for (const listener of listeners) listener();
  }
});

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    const token = currentAccessToken();
    if (state.match.phase === 'queueing' && token) cancelTicketOnUnload(state.match.ticketId, token);
    // ADR 012: closing the tab after a result tells the opponent at once instead of after AGS notices the socket.
    const base = refereeBase(state.referee);
    if (state.match.phase === 'resolved' && token && base && !isFinalRematch(currentRematch().kind)) {
      sendRematchOnUnload(state.match.sessionId, { round: state.match.round, intent: 'withdraw' }, token, base);
    }
  });
}

// classic: one round refereed by the backend or AMS (ADR 007). table: Liar's Table, refereed in Extend (ADR 009).
export type QueueMode = 'classic' | 'table';

export const quickMatch = (mode: QueueMode = 'classic') =>
  run(mode === 'table' ? "Looking for a Liar's Table" : 'Starting matchmaking', async () => {
    // Leave the finished duel first, otherwise AGS still lists this player in it and the next match could adopt it.
    if (state.match.phase === 'resolved') {
      await withdrawBeforeLeaving();
      await leaveGameSession(state.match.sessionId).catch(ignore404);
    }
    let pool: string;
    if (mode === 'table') {
      // AGS: the rps-table pool creates rps-table sessions, and the Session Manager override sets their house rule.
      pool = AGS_CONFIG.matchmaking.poolTable;
      queuedTemplate = AGS_CONFIG.sessionTemplates.table;
    } else {
      // ADR 007: the Match server setting (Log screen) picks the pool, and with it who referees the duel.
      const server = getMatchServer();
      pool = matchPoolFor(server);
      queuedTemplate = server === 'ams' ? AGS_CONFIG.sessionTemplates.duelAms : AGS_CONFIG.sessionTemplates.duel;
    }
    const ticketId = await createTicket(pool);
    dispatchMatch({ type: 'QUEUE_STARTED', ticketId, at: Date.now() });
    track(TELEMETRY_EVENTS.queueStarted, { pool });
  });

export const playMove = (move: Move) =>
  run('Sending your move', async () => {
    const current = state.match;
    if (current.phase !== 'in_session' || state.myMove) return;
    const base = refereeBase(state.referee);
    if (!base) throw new Error('the match server is not ready yet');
    const skin = equippedSkinFor(move);
    // The skin is only named here; the referee checks that it fits this move and that the player owns it (ADR 006).
    const round = current.round;
    const status = await submitMove(current.sessionId, skin ? { move, round, equippedSkin: skin } : { move, round }, base);
    set({ myMove: move });
    applyStatus(status);
  });

// AGS: always cancel a ticket you no longer want, or the player stays in the queue until it expires.
export const cancelQuickMatch = () =>
  run('Canceling matchmaking', async () => {
    const current = state.match;
    if (current.phase !== 'queueing') return;
    await cancelTicket(current.ticketId).catch(ignore404);
    dispatchMatch({ type: 'QUEUE_CANCELED' });
  });

// ADR 012: tell the referee before leaving after a result, so the opponent's Play again closes at once (with a reason)
// instead of after the AGS session notification. Best effort: leaving must not wait on it or fail because of it.
async function withdrawBeforeLeaving(): Promise<void> {
  const current = state.match;
  const base = refereeBase(state.referee);
  if (current.phase !== 'resolved' || !base || isFinalRematch(currentRematch().kind)) return;
  await sendRematch(current.sessionId, { round: current.round, intent: 'withdraw' }, base).catch(() => undefined);
}

// ADR 012: one rematch intent. A 409 (the opponent left or declined, the offer expired, another round already started)
// is not an error for the player: the control already says why, so the match is read again instead of showing a notice.
async function sendRematchIntent(intent: 'request' | 'withdraw'): Promise<void> {
  const current = state.match;
  const base = refereeBase(state.referee);
  if (current.phase !== 'resolved' || !base || state.rematchPending) return;
  set({ rematchPending: intent });
  try {
    applyStatus(await sendRematch(current.sessionId, { round: current.round, intent }, base));
  } catch (err) {
    if (!(err instanceof BackendError && err.status === 409)) throw err;
    await checkProgress();
  } finally {
    set({ rematchPending: null });
  }
}

export const requestRematch = () => run('Asking for a rematch', () => sendRematchIntent('request'));
export const withdrawRematch = () => run('Answering the rematch', () => sendRematchIntent('withdraw'));

export const leaveDuel = () =>
  run('Leaving the match', async () => {
    const current = state.match;
    if (current.phase === 'idle' || current.phase === 'queueing') return;
    if (current.phase === 'resolved') await withdrawBeforeLeaving();
    await leaveGameSession(current.sessionId).catch(ignore404);
    setDuel(null);
    dispatchMatch({ type: 'LEFT_SESSION' });
  });

export const createMyParty = () => run('Creating a party', async () => set({ party: await withNames(await createParty()) }));

export const inviteToMyParty = (userId: string) =>
  run('Inviting to the party', async () => {
    if (!state.party) return;
    await inviteToParty(state.party.id, userId);
    await refreshFromAgs();
  });

export const removeFromMyParty = (userId: string) =>
  run('Removing from the party', async () => {
    if (!state.party) return;
    await kickFromParty(state.party.id, userId);
    await refreshFromAgs();
  });

export const acceptPartyInvite = (partyId: string) =>
  run('Joining the party', async () => {
    set({ party: await withNames(await joinParty(partyId)), partyInvites: state.partyInvites.filter((p) => p.id !== partyId) });
  });

export const declinePartyInvite = (partyId: string) =>
  run('Declining the party invite', async () => {
    await rejectParty(partyId).catch(ignore404);
    set({ partyInvites: state.partyInvites.filter((p) => p.id !== partyId) });
  });

export const leaveMyParty = () =>
  run('Leaving the party', async () => {
    if (!state.party) return;
    await leaveParty(state.party.id).catch(ignore404);
    set({ party: null });
  });

// Cut-line path (no matchmaking): the party leader opens an rps-duel session and invites the other member.
export const startPrivateDuel = () =>
  run('Starting a Private Duel', async () => {
    const me = myUserId();
    if (!me || !state.party) return;
    const opponents = state.party.members.filter((m) => m.userId !== me && isActiveStatus(m.status)).map((m) => m.userId);
    if (opponents.length !== 1) throw new Error('a Private Duel needs exactly one other player in your party');
    const duel = await createPrivateDuel(opponents);
    setDuel(await withNames(duel));
    dispatchMatch({ type: 'SESSION_JOINED', sessionId: duel.id });
  });

export const acceptDuelInvite = (sessionId: string) =>
  run('Joining the duel', async () => {
    await enterDuel(sessionId);
    set({ duelInvites: state.duelInvites.filter((s) => s.id !== sessionId) });
  });

export const declineDuelInvite = (sessionId: string) =>
  run('Declining the duel', async () => {
    await rejectGameSession(sessionId).catch(ignore404);
    set({ duelInvites: state.duelInvites.filter((s) => s.id !== sessionId) });
  });
