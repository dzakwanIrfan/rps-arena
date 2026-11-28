import { memberStatus } from '@rps-arena/shared/session-status';
import { AgsError } from './agsError.js';
import type { AgsFetch } from './agsFetch.js';

export interface SessionMembers {
  template: string;
  // status: status and statusV2 combined by memberStatus (packages/shared/src/session-status.ts).
  members: { userId: string; status: string }[];
}

export interface TelemetryEvent {
  name: string;
  payload: Record<string, unknown>;
}

export interface StatIncrement {
  userId: string;
  statCode: string;
  inc: number;
}

export type JsonRecord = Record<string, unknown>;

export interface EntitlementView {
  userId: string | null;
  sku: string | null;
  status: string;
}

// The AGS calls the backend makes as rps-backend. Permissions each one needs: docs/admin-portal-checklist.md.
export interface AgsClient {
  getGameSession(sessionId: string): Promise<SessionMembers>;
  // ADR 007: the game session that claimed the dedicated server named podName, or null while none has.
  gameSessionByServer(podName: string): Promise<{ sessionId: string; template: string } | null>;
  notifyUser(userId: string, topic: string, message: string): Promise<void>;
  sendTelemetry(events: TelemetryEvent[]): Promise<void>;
  incrementStats(updates: StatIncrement[]): Promise<void>;
  getPlayerRecord(userId: string, key: string): Promise<JsonRecord | null>;
  putServerPlayerRecord(userId: string, key: string, value: JsonRecord): Promise<void>;
  getAdminRecord(userId: string, key: string): Promise<JsonRecord | null>;
  putAdminRecord(userId: string, key: string, value: JsonRecord): Promise<void>;
  creditWallet(userId: string, currencyCode: string, amount: number, reason: string, metadata: JsonRecord): Promise<void>;
  userEntitlements(userId: string): Promise<EntitlementView[]>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function shapeError(endpoint: string): AgsError {
  return new AgsError(200, null, 'AGS response did not have the expected shape', endpoint);
}

export function parseSessionMembers(body: unknown, endpoint: string): SessionMembers {
  if (!isRecord(body) || !isRecord(body.configuration) || typeof body.configuration.name !== 'string' || !Array.isArray(body.members)) {
    throw shapeError(endpoint);
  }
  const members = body.members.map((m) => {
    if (!isRecord(m) || typeof m.id !== 'string' || typeof m.status !== 'string') throw shapeError(endpoint);
    // AGS: status, statusV2, and previousStatus combined in one place (packages/shared/src/session-status.ts).
    const text = (value: unknown) => (typeof value === 'string' ? value : null);
    return { userId: m.id, status: memberStatus({ status: m.status, statusV2: text(m.statusV2), previousStatus: text(m.previousStatus) }) };
  });
  return { template: body.configuration.name, members };
}

// A missing record is an empty start, not an error.
async function readOrNull(read: () => Promise<unknown>): Promise<unknown> {
  try {
    return await read();
  } catch (err) {
    if (err instanceof AgsError && err.status === 404) return null;
    throw err;
  }
}

function recordValue(body: unknown, endpoint: string): JsonRecord | null {
  if (body === null) return null;
  if (!isRecord(body) || !isRecord(body.value)) throw shapeError(endpoint);
  return body.value;
}

export function createAgsClient(agsFetch: AgsFetch, namespace: string): AgsClient {
  const playerRecord = '/cloudsave/v1/admin/namespaces/{namespace}/users/{userId}/records/{key}';
  const adminRecord = '/cloudsave/v1/admin/namespaces/{namespace}/users/{userId}/adminrecords/{key}';
  return {
    async incrementStats(updates) {
      // AGS: needs ADMIN:NAMESPACE:{namespace}:STATITEM [UPDATE]. One bulk call for every player of the match; the reply
      // is 200 even when single items fail, so each item's `success` is checked.
      const path = '/social/v1/admin/namespaces/{namespace}/statitems/value/bulk';
      const reply = await agsFetch(path, { method: 'PUT', body: updates });
      if (!Array.isArray(reply)) throw shapeError(`PUT ${path}`);
      const failed = reply.filter((item) => !isRecord(item) || item.success !== true);
      if (failed.length) throw new AgsError(200, null, `${failed.length} stat update(s) failed`, `PUT ${path}`);
    },
    async getPlayerRecord(userId, key) {
      return recordValue(await readOrNull(() => agsFetch(playerRecord, { params: { userId, key } })), `GET ${playerRecord}`);
    },
    async putServerPlayerRecord(userId, key, value) {
      // AGS: __META.set_by SERVER means the player can read this record but only a server can change it.
      await agsFetch(playerRecord, { method: 'PUT', params: { userId, key }, body: { ...value, __META: { set_by: 'SERVER', is_public: false } } });
    },
    async getAdminRecord(userId, key) {
      return recordValue(await readOrNull(() => agsFetch(adminRecord, { params: { userId, key } })), `GET ${adminRecord}`);
    },
    async creditWallet(userId, currencyCode, amount, reason, metadata) {
      // AGS: needs ADMIN:NAMESPACE:{namespace}:USER:{userId}:WALLET [UPDATE]. The API has no idempotency key, so the
      // caller guarantees one credit per match.
      const path = '/platform/admin/namespaces/{namespace}/users/{userId}/wallets/{currencyCode}/credit';
      await agsFetch(path, { method: 'PUT', params: { userId, currencyCode }, body: { amount, source: 'REWARD', origin: 'System', reason, metadata } });
    },
    async userEntitlements(userId) {
      // AGS: needs ADMIN:NAMESPACE:{namespace}:USER:{userId}:ENTITLEMENT [READ]. All statuses are fetched on purpose:
      // the ownership rule below decides, so the decision does not depend on one query flag.
      const path = '/platform/admin/namespaces/{namespace}/users/{userId}/entitlements?activeOnly=false&limit=100';
      const body = await agsFetch(path, { params: { userId } });
      if (!isRecord(body)) throw shapeError(`GET ${path}`);
      const data = Array.isArray(body.data) ? body.data : [];
      return data.filter(isRecord).map((e) => ({
        userId: typeof e.userId === 'string' ? e.userId : null,
        sku: typeof e.sku === 'string' ? e.sku : null,
        status: typeof e.status === 'string' ? e.status : 'UNKNOWN',
      }));
    },
    async putAdminRecord(userId, key, value) {
      // AGS: admin records belong to a player but are never visible to that player.
      await agsFetch(adminRecord, { method: 'PUT', params: { userId, key }, body: value });
    },
    async getGameSession(sessionId) {
      // AGS: needs NAMESPACE:{namespace}:SESSION:GAME [READ] on rps-backend (module Session / Game Session). Verified live
      // 2026-11-18: with that permission a client token reads any session here, member or not (the dedicated-server pattern).
      const path = '/session/v1/public/namespaces/{namespace}/gamesessions/{sessionId}';
      return parseSessionMembers(await agsFetch(path, { params: { sessionId } }), `GET ${path}`);
    },
    async gameSessionByServer(podName) {
      // AGS: same Session / Game Session [READ] permission as getGameSession. 404 means no session has claimed it yet.
      // VERIFY: for AMS the pod name is the dsid AMS passed on the command line (proved by the amssim and cloud runs).
      const path = '/session/v1/public/namespaces/{namespace}/gamesessions/servers/{podName}';
      const body = await readOrNull(() => agsFetch(path, { params: { podName } }));
      if (body === null) return null;
      if (!isRecord(body) || typeof body.id !== 'string' || !isRecord(body.configuration) || typeof body.configuration.name !== 'string') {
        throw shapeError(`GET ${path}`);
      }
      return { sessionId: body.id, template: body.configuration.name };
    },
    async notifyUser(userId, topic, message) {
      // AGS: needs ADMIN:NAMESPACE:{namespace}:NOTIFICATION [CREATE]; the player receives it as a Lobby messageNotif.
      const path = '/lobby/v1/admin/notification/namespaces/{namespace}/users/{userId}/freeform/notify';
      await agsFetch(path, { method: 'POST', params: { userId }, body: { topicName: topic, message } });
    },
    async sendTelemetry(events) {
      // AGS: Game Telemetry needs only a valid token; events are batched into one request.
      await agsFetch('/game-telemetry/v1/protected/events', {
        method: 'POST',
        body: events.map((e) => ({ EventNamespace: namespace, EventName: e.name, Payload: e.payload })),
      });
    },
  };
}
