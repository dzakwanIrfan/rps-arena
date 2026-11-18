import { currentAccessToken, getAuthState, subscribeAuth } from '../ags/auth';
import { describeError, httpStatusOf } from '../ags/errors';
import { onNotification, setActivity } from '../ags/lobby';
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
import { IDLE, nextMatchState, type MatchEvent, type MatchState } from './matchMachine';

export interface MatchStoreState {
  match: MatchState;
  duel: SessionView | null;
  party: SessionView | null;
  partyInvites: SessionView[];
  duelInvites: SessionView[];
  busy: boolean;
  error: string | null;
}

const INITIAL: MatchStoreState = { match: IDLE, duel: null, party: null, partyInvites: [], duelInvites: [], busy: false, error: null };
const POLL_MS = 3_000;

let state = INITIAL;
let pollTimer: ReturnType<typeof setInterval> | undefined;
let signedInAs: string | null = null;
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

const myUserId = (): string | null => {
  const auth = getAuthState();
  return auth.kind === 'signed-in' ? auth.session.userId : null;
};

export function dispatchMatch(event: MatchEvent): void {
  const next = nextMatchState(state.match, event);
  if (next === state.match) return;
  set({ match: next });
  // AGS: presence follows the match, so friends see who is queueing or playing.
  void setActivity(next.phase === 'queueing' ? 'queue' : next.phase === 'matched' || next.phase === 'in_session' ? 'match' : 'menu');
  clearInterval(pollTimer);
  // Polling is only the fallback for notifications that arrive late or never while waiting for a match.
  if (next.phase === 'queueing' || next.phase === 'matched') pollTimer = setInterval(() => void checkProgress(), POLL_MS);
}

async function run(action: string, work: () => Promise<void>): Promise<void> {
  set({ busy: true, error: null });
  try {
    await work();
  } catch (err) {
    set({ error: describeError(err, action) });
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
  set({ duel: await withNames(session) });
  dispatchMatch({ type: 'SESSION_JOINED', sessionId });
}

async function adoptActiveDuel(): Promise<boolean> {
  const me = myUserId();
  if (!me) return false;
  const active = (await myDuels('JOINED')).find((s) => isActiveMember(s, me));
  if (!active) return false;
  set({ duel: await withNames(active) });
  dispatchMatch({ type: 'SESSION_JOINED', sessionId: active.id });
  return true;
}

async function checkProgress(): Promise<void> {
  const current = state.match;
  try {
    if (current.phase === 'queueing') {
      const status = await ticketStatus(current.ticketId);
      if (status.matchFound && status.sessionId) dispatchMatch({ type: 'MATCH_FOUND', sessionId: status.sessionId });
    }
    const now = state.match;
    if (now.phase === 'matched') await enterDuel(now.sessionId);
    else if (now.phase === 'queueing') await adoptActiveDuel();
  } catch (err) {
    // AGS: a ticket that matched or expired can disappear (404); the player's own sessions then say which it was.
    if (httpStatusOf(err) === 404 && state.match.phase === 'queueing') {
      if (!(await adoptActiveDuel().catch(() => false))) dispatchMatch({ type: 'TICKET_EXPIRED' });
      return;
    }
    set({ error: describeError(err, 'Checking matchmaking progress') });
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
    else if (state.match.phase === 'in_session') set({ duel: await withNames(await getGameSession(state.match.sessionId)) });
  } catch (err) {
    set({ error: describeError(err, 'Loading parties and sessions') });
  }
}

// AGS: notifications only say "something changed"; re-reading AGS makes their order and duplicates irrelevant.
// VERIFY: topic names (only a live messageNotif shows them); matching on keywords keeps this working either way.
onNotification((topic) => {
  if (!/party|session|match|ticket/i.test(topic)) return;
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
  });
}

export const quickMatch = () =>
  run('Starting matchmaking', async () => {
    const ticketId = await createTicket();
    dispatchMatch({ type: 'QUEUE_STARTED', ticketId, at: Date.now() });
  });

// AGS: always cancel a ticket you no longer want, or the player stays in the queue until it expires.
export const cancelQuickMatch = () =>
  run('Canceling matchmaking', async () => {
    const current = state.match;
    if (current.phase !== 'queueing') return;
    await cancelTicket(current.ticketId).catch(ignore404);
    dispatchMatch({ type: 'QUEUE_CANCELED' });
  });

export const leaveDuel = () =>
  run('Leaving the match', async () => {
    const current = state.match;
    if (current.phase === 'idle' || current.phase === 'queueing') return;
    await leaveGameSession(current.sessionId).catch(ignore404);
    set({ duel: null });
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
    set({ duel: await withNames(duel) });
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
