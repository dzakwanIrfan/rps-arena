import { AgsError } from './agsError.js';
import type { AgsFetch } from './agsFetch.js';

export interface SessionMembers {
  template: string;
  members: { userId: string; status: string }[];
}

export interface TelemetryEvent {
  name: string;
  payload: Record<string, unknown>;
}

// The AGS calls the backend makes as rps-backend. Permissions each one needs: docs/admin-portal-checklist.md.
export interface AgsClient {
  getGameSession(sessionId: string): Promise<SessionMembers>;
  notifyUser(userId: string, topic: string, message: string): Promise<void>;
  sendTelemetry(events: TelemetryEvent[]): Promise<void>;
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
    return { userId: m.id, status: m.status };
  });
  return { template: body.configuration.name, members };
}

export function createAgsClient(agsFetch: AgsFetch, namespace: string): AgsClient {
  return {
    async getGameSession(sessionId) {
      // AGS: needs NAMESPACE:{namespace}:SESSION:GAME [READ] on rps-backend. VERIFY: a client token may read any
      // session through this public endpoint (the pattern dedicated servers use).
      const path = '/session/v1/public/namespaces/{namespace}/gamesessions/{sessionId}';
      return parseSessionMembers(await agsFetch(path, { params: { sessionId } }), `GET ${path}`);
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
