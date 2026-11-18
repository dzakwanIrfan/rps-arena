import { Lobby } from '@accelbyte/sdk-lobby';
import { currentAccessToken, onAccessTokenChange } from './auth';
import { describeError } from './errors';
import {
  activityOf,
  availabilityLabel,
  backoffDelayMs,
  decodeNotificationPayload,
  parseLobbyMessage,
  presenceFromStatus,
  serializeLobbyMessage,
  summarizeForLog,
  text,
  userIdOf,
  userIdsOf,
  type LobbyMessage,
} from './lobbyProtocol';
import { sdk } from './sdk';
import { displayNameOf, resolveDisplayNames } from './users';

export type Activity = 'menu' | 'queue' | 'match';

export interface Presence {
  availability: string;
  activity: string;
  lastSeenAt: string | null;
}

export interface Person {
  userId: string;
  displayName: string | null;
}

export interface Friend extends Person {
  presence: Presence | null;
}

export type Connection =
  | { kind: 'offline' }
  | { kind: 'connecting' }
  | { kind: 'connected' }
  | { kind: 'reconnecting'; attempt: number; retryAt: number };

export interface LogEntry {
  seq: number;
  at: number;
  direction: 'in' | 'out';
  type: string;
  summary: string;
}

export interface LobbyState {
  connection: Connection;
  myActivity: Activity;
  friendsSync: 'idle' | 'loading' | 'ready' | 'error';
  friends: Friend[];
  incoming: Person[];
  outgoing: Person[];
  log: LogEntry[];
  error: string | null;
}

const LOG_LIMIT = 100;
const USER_ID = /^[0-9a-f]{32}$/;
const INITIAL: LobbyState = {
  connection: { kind: 'offline' },
  myActivity: 'menu',
  friendsSync: 'idle',
  friends: [],
  incoming: [],
  outgoing: [],
  log: [],
  error: null,
};

let state = INITIAL;
const listeners = new Set<() => void>();

export const getLobbyState = (): LobbyState => state;

export function subscribeLobby(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function update(patch: Partial<LobbyState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

type Handler = (message: LobbyMessage) => void;
const handlers = new Map<string, Set<Handler>>();

// AGS: one dispatcher for every Lobby frame. Handlers must be idempotent: AGS does not guarantee notification order.
export function onLobbyMessage(type: string, handler: Handler): () => void {
  const set = handlers.get(type) ?? new Set<Handler>();
  handlers.set(type, set);
  set.add(handler);
  return () => set.delete(handler);
}

// AGS: one Lobby connection per player per tab; this module-level socket is the only one the client opens.
const socket = Lobby.WebSocket(sdk);
const pending = new Map<string, (message: LobbyMessage) => void>();
let manualClose = true;
let attempt = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let logSeq = 0;
let requestSeq = 0;

function log(direction: LogEntry['direction'], type: string, fields: Record<string, unknown>): void {
  const entry: LogEntry = { seq: ++logSeq, at: Date.now(), direction, type, summary: summarizeForLog(fields) };
  update({ log: [entry, ...state.log].slice(0, LOG_LIMIT) });
}

function open(): void {
  if (!currentAccessToken() || state.connection.kind === 'connected' || state.connection.kind === 'connecting') return;
  // The SDK keeps its handle to a socket that closed abnormally; dropping it first lets connect() build a new one.
  socket.disconnect();
  manualClose = false;
  update({ connection: { kind: 'connecting' } });
  // SECURITY: browsers cannot put an Authorization header on a WebSocket; the SDK sends the token as the subprotocol.
  socket.connect();
  socket.onOpen(handleOpen);
  socket.onMessage((raw) => handleFrame(typeof raw === 'string' ? raw : ''), true);
  socket.onClose(handleClose);
}

function close(): void {
  manualClose = true;
  clearTimeout(retryTimer);
  attempt = 0;
  pending.clear();
  socket.disconnect(1000, 'signed out');
  update({ ...INITIAL, log: state.log });
}

function handleOpen(): void {
  attempt = 0;
  update({ connection: { kind: 'connected' }, error: null });
  // AGS: a fresh connection starts with no status; announce ours, then rebuild friend state over REST.
  void guard('Announcing your status', () => sendStatus(state.myActivity));
  void resync();
}

function handleClose(event: CloseEvent): void {
  log('in', 'socketClosed', { code: event.code, reason: event.reason });
  if (manualClose || !currentAccessToken()) {
    update({ connection: { kind: 'offline' } });
    return;
  }
  attempt += 1;
  const delay = backoffDelayMs(attempt);
  update({ connection: { kind: 'reconnecting', attempt, retryAt: Date.now() + delay } });
  clearTimeout(retryTimer);
  retryTimer = setTimeout(open, delay);
}

function handleFrame(raw: string): void {
  const message = parseLobbyMessage(raw);
  log('in', message.type, message);
  const id = text(message, 'id');
  const reply = pending.get(id);
  if (reply && message.type.endsWith('Response')) {
    pending.delete(id);
    reply(message);
  }
  for (const handler of handlers.get(message.type) ?? []) handler(message);
}

// Sends one request and waits for the response with the same id. AGS: `code: 0` means success.
async function call(type: string, fields: Record<string, string | number>, send: (id: string) => void): Promise<LobbyMessage> {
  if (state.connection.kind !== 'connected') throw new Error('Lobby is not connected');
  const id = `rps-${++requestSeq}`;
  const reply = new Promise<LobbyMessage>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`no ${type} answer within 10 s`));
    }, 10_000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      resolve(message);
    });
  });
  log('out', type, fields);
  send(id);
  const message = await reply;
  if (text(message, 'code') !== '0') throw new Error(`${message.type} returned code ${text(message, 'code')}`);
  return message;
}

async function guard(action: string, work: () => Promise<unknown>): Promise<boolean> {
  try {
    await work();
    return true;
  } catch (err) {
    update({ error: describeError(err, action) });
    return false;
  }
}

const person = (userId: string): Person => ({ userId, displayName: displayNameOf(userId) });
const without = <T extends Person>(items: T[], userId: string): T[] => items.filter((p) => p.userId !== userId);

function sendStatus(activity: Activity) {
  // Availability 1 is "online"; the activity tells friends whether this player is in the menu, queueing, or in a match.
  return call('setUserStatusRequest', { availability: 1, activity }, (id) => socket.sendSetUserStatus({ id, availability: 1, activity }));
}

// AGS: one friendsStatusRequest returns every friend's availability, activity, and last-seen time.
async function fetchPresence(): Promise<Map<string, Presence>> {
  return presenceFromStatus(await call('friendsStatusRequest', {}, (id) => socket.sendFriendsStatus({ id })));
}

// AGS: after any (re)connect the socket may have missed notifications, so friend state is rebuilt from scratch.
// The Lobby WebSocket list requests are used because sdk-lobby 5.2.9 models the REST friends endpoints as arrays
// while this environment answers with objects, which the SDK's schema check rejects.
async function resync(): Promise<void> {
  update({ friendsSync: 'loading' });
  const ok = await guard('Syncing friends', async () => {
    const [friends, incoming, outgoing, presence] = await Promise.all([
      // The SDK type for this request demands a friendId the protocol does not use, so the frame is written by hand.
      call('listOfFriendsRequest', {}, (id) => socket.sendRaw(serializeLobbyMessage({ type: 'listOfFriendsRequest', id }))),
      call('listIncomingFriendsRequest', {}, (id) => socket.sendListIncomingFriends({ id })),
      call('listOutgoingFriendsRequest', {}, (id) => socket.sendListOutgoingFriends({ id })),
      fetchPresence(),
    ]);
    const friendIds = userIdsOf(friends);
    const incomingIds = userIdsOf(incoming);
    const outgoingIds = userIdsOf(outgoing);
    await resolveDisplayNames([...friendIds, ...incomingIds, ...outgoingIds]).catch(() => undefined);
    update({
      friends: friendIds.map((id) => ({ ...person(id), presence: presence.get(id) ?? null })),
      incoming: incomingIds.map(person),
      outgoing: outgoingIds.map(person),
    });
  });
  update({ friendsSync: ok ? 'ready' : 'error' });
}

async function addFriend(userId: string): Promise<void> {
  await resolveDisplayNames([userId]).catch(() => undefined);
  const presence = await fetchPresence().catch(() => new Map<string, Presence>());
  update({
    friends: [...without(state.friends, userId), { ...person(userId), presence: presence.get(userId) ?? null }],
    incoming: without(state.incoming, userId),
    outgoing: without(state.outgoing, userId),
  });
}

onLobbyMessage('userStatusNotif', (m) => {
  const userId = userIdOf(m);
  const presence: Presence = {
    availability: availabilityLabel(text(m, 'availability')),
    activity: activityOf(text(m, 'activity')),
    lastSeenAt: text(m, 'lastSeenAt') || null,
  };
  update({ friends: state.friends.map((f) => (f.userId === userId ? { ...f, presence } : f)) });
});
onLobbyMessage('requestFriendsNotif', (m) => {
  const from = text(m, 'friendId');
  void resolveDisplayNames([from])
    .catch(() => undefined)
    .then(() => update({ incoming: [...without(state.incoming, from), person(from)] }));
});
onLobbyMessage('acceptFriendsNotif', (m) => void addFriend(text(m, 'friendId')));
onLobbyMessage('rejectFriendsNotif', (m) => update({ outgoing: without(state.outgoing, text(m, 'userId')) }));
onLobbyMessage('cancelFriendsNotif', (m) => update({ incoming: without(state.incoming, text(m, 'userId')) }));
onLobbyMessage('unfriendNotif', (m) => update({ friends: without(state.friends, text(m, 'friendId')) }));
type NotificationHandler = (topic: string, payload: unknown) => void;
const notificationHandlers = new Set<NotificationHandler>();

// AGS: two Lobby frame types carry notifications, each with a topic plus a base64 JSON payload:
// - messageNotif: freeform notifications, e.g. our backend's rps_match_resolved;
// - messageSessionNotif: Session v2 events (OnPartyInvited, OnPartyMembersChanged, ...), seen live 2026-11-18.
// The payload is decoded here, once, and every subscriber receives the decoded value.
export const NOTIFICATION_FRAME_TYPES = ['messageNotif', 'messageSessionNotif'] as const;

export function onNotification(handler: NotificationHandler): () => void {
  notificationHandlers.add(handler);
  return () => notificationHandlers.delete(handler);
}

function dispatchNotification(m: LobbyMessage): void {
  const topic = text(m, 'topic');
  let payload: unknown = text(m, 'payload');
  try {
    payload = decodeNotificationPayload(text(m, 'payload'));
  } catch {
    // not base64 JSON (a freeform text notification): pass the raw string on
  }
  log('in', `notification ${topic}`, payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : { payload });
  for (const handler of notificationHandlers) handler(topic, payload);
}

for (const type of NOTIFICATION_FRAME_TYPES) onLobbyMessage(type, dispatchNotification);

onLobbyMessage('errorNotif', (m) => update({ error: `Lobby error: ${text(m, 'message')}` }));
onLobbyMessage('shutdownNotif', (m) => update({ error: `Lobby is shutting down: ${text(m, 'message')}` }));

onAccessTokenChange((token) => {
  if (!token) {
    close();
  } else if (state.connection.kind === 'connected') {
    // AGS: an open socket keeps the identity it was opened with; refreshTokenRequest hands Lobby the new token.
    void guard('Refreshing the Lobby token', () => call('refreshTokenRequest', { token }, (id) => socket.sendRefreshToken({ id, token })));
  } else if (state.connection.kind === 'offline') {
    open();
  }
});

// Dev only: closes the socket as an outage would (not a sign-out), so backoff, reconnect, and resync can be watched.
export function simulateConnectionDrop(): void {
  if (import.meta.env.DEV) socket.disconnect(4001, 'simulated drop');
}

export async function setActivity(activity: Activity): Promise<void> {
  update({ myActivity: activity });
  if (state.connection.kind === 'connected') await guard('Updating your status', () => sendStatus(activity));
}

export async function sendFriendRequest(rawUserId: string): Promise<boolean> {
  const userId = rawUserId.trim().toLowerCase();
  if (!USER_ID.test(userId)) {
    update({ error: 'A user ID is 32 hexadecimal characters; copy it from the other player’s Account panel.' });
    return false;
  }
  return guard('Sending the friend request', async () => {
    await call('requestFriendsRequest', { friendId: userId }, (id) => socket.sendRequestFriends({ id, friendId: userId }));
    await resolveDisplayNames([userId]).catch(() => undefined);
    update({ outgoing: [...without(state.outgoing, userId), person(userId)], error: null });
  });
}

export async function acceptFriend(userId: string): Promise<void> {
  await guard('Accepting the friend request', async () => {
    await call('acceptFriendsRequest', { friendId: userId }, (id) => socket.sendAcceptFriends({ id, friendId: userId }));
    await addFriend(userId);
  });
}

export async function rejectFriend(userId: string): Promise<void> {
  await guard('Rejecting the friend request', async () => {
    await call('rejectFriendsRequest', { friendId: userId }, (id) => socket.sendRejectFriends({ id, friendId: userId }));
    update({ incoming: without(state.incoming, userId) });
  });
}
