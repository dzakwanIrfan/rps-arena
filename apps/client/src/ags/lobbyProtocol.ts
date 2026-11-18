// AGS: Lobby frames are plain text, one `key: value` per line; list values look like `[a,b,c]`.
export interface LobbyMessage {
  type: string;
  [key: string]: string | string[];
}

export function parseLobbyMessage(raw: string): LobbyMessage {
  const message: Record<string, string | string[]> = {};
  for (const line of raw.split(/\r?\n/)) {
    // Split on the first ": " only; timestamps and payloads may contain more colons.
    const separator = line.indexOf(': ');
    const key = (separator === -1 ? line.replace(/:$/, '') : line.slice(0, separator)).trim();
    if (!key) continue;
    const value = separator === -1 ? '' : line.slice(separator + 2);
    message[key] = /^\[.*\]$/.test(value) ? parseList(value) : value;
  }
  return { ...message, type: typeof message.type === 'string' ? message.type : 'unknown' };
}

// AGS: the live server ends every list with a comma (`[a,b,]`). Only that one trailing separator is dropped; inner
// empty items stay, because friendsStatusResponse sends parallel lists and a removed item would shift every index.
function parseList(value: string): string[] {
  const inner = value.slice(1, -1);
  if (inner === '') return [];
  return (inner.endsWith(',') ? inner.slice(0, -1) : inner).split(',');
}

// Inverse of parseLobbyMessage, for requests whose SDK type demands fields the protocol does not need.
export function serializeLobbyMessage(fields: Record<string, string | number | string[]>): string {
  return Object.entries(fields)
    .map(([key, value]) => `${key}: ${Array.isArray(value) ? `[${value.join(',')}]` : String(value)}`)
    .join('\n');
}

export function text(message: LobbyMessage, key: string): string {
  const value = message[key];
  return typeof value === 'string' ? value : '';
}

export function list(message: LobbyMessage, key: string): string[] {
  const value = message[key];
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}

const SENSITIVE_KEY = /token|secret|password|authorization/i;

// SECURITY: the Log panel shows every frame; token-bearing fields (refreshTokenRequest.token) never reach the screen.
export function summarizeForLog(fields: Record<string, unknown>): string {
  return Object.entries(fields)
    .filter(([key]) => key !== 'type' && key !== 'id')
    .map(([key, value]) => {
      if (SENSITIVE_KEY.test(key)) return `${key}=<redacted>`;
      let shown = String(value);
      if (Array.isArray(value)) shown = `[${value.join(',')}]`;
      else if (value && typeof value === 'object') shown = JSON.stringify(value);
      return `${key}=${shown.length > 60 ? `${shown.slice(0, 57)}...` : shown}`;
    })
    .join(' ');
}

// AGS: the five presence states the Presence API counts. Live responses already send words ("offline"); the numeric
// codes are what setUserStatusRequest takes. VERIFY: the order of codes 2 to 4.
const AVAILABILITY = ['offline', 'online', 'busy', 'invisible', 'away'] as const;

export function availabilityLabel(value: string | number): string {
  const n = Number(value);
  return Number.isInteger(n) && AVAILABILITY[n] ? AVAILABILITY[n] : String(value);
}

export interface PresenceFields {
  availability: string;
  activity: string;
  lastSeenAt: string | null;
}

// AGS: the wire format names user lists `friendsId`; sdk-lobby 5.2.9's schemas say `friendIds`/`userIds`. Read both.
export function userIdsOf(message: LobbyMessage): string[] {
  for (const key of ['friendsId', 'friendIds', 'userIds']) {
    if (key in message) return list(message, key);
  }
  return [];
}

// AGS: userStatusNotif names the field `userID` on the wire; the SDK schema says `userId`. Read both.
export const userIdOf = (message: LobbyMessage): string => text(message, 'userID') || text(message, 'userId');

// AGS: "nil" is how the server writes an unset activity.
export const activityOf = (value: string): string => (value === 'nil' ? '' : value);

// AGS: friendsStatusResponse carries parallel lists (id[i] pairs with availability[i], activity[i], lastSeenAt[i]).
export function presenceFromStatus(message: LobbyMessage): Map<string, PresenceFields> {
  const availability = list(message, 'availability');
  const activity = list(message, 'activity');
  const lastSeenAt = list(message, 'lastSeenAt');
  return new Map(
    userIdsOf(message).map((id, i) => [
      id,
      { availability: availabilityLabel(availability[i] ?? ''), activity: activityOf(activity[i] ?? ''), lastSeenAt: lastSeenAt[i] || null },
    ]),
  );
}

// AGS: Session and Matchmaking notifications arrive as messageNotif with a base64 JSON payload; decode it here only.
export function decodeNotificationPayload(payload: string): unknown {
  const bytes = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

// Exponential backoff with jitter: about 1 s, 2 s, 4 s... capped at 30 s, half fixed and half random,
// so clients that dropped together do not reconnect in lockstep.
export function backoffDelayMs(attempt: number, random: () => number = Math.random): number {
  const cap = Math.min(30_000, 1_000 * 2 ** Math.max(0, attempt - 1));
  return Math.round(cap / 2 + random() * (cap / 2));
}
