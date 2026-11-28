import type { MatchStatusResponse, MeResponse, RematchRequest, SubmitMoveRequest } from '@rps-arena/shared/types';
import { currentAccessToken } from './ags/auth';

export class BackendError extends Error {
  constructor(
    readonly status: number,
    message: string,
    // The backend's stable refusal code (not_a_member, move_already_submitted, skin_not_owned, ...), when it sent one.
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = 'BackendError';
  }
}

// The backend answers refusals with { error, message } (apps/server/src/errors.ts). The message is written for
// people, so it is what the UI shows; without one, the status is the fallback. No trailing period: describeError
// adds it (UX-09 found "...HTTP 403.." with the request path in the player's face).
async function refusal(res: Response): Promise<BackendError> {
  const body: unknown = await res.json().catch(() => null);
  const fields = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const code = typeof fields.error === 'string' ? fields.error : null;
  const text = typeof fields.message === 'string' && fields.message ? fields.message.replace(/\.$/, '') : `the backend answered HTTP ${res.status}`;
  return new BackendError(res.status, text, code);
}

// Calls go to /api on the page's own origin (Vite proxies them to the backend on :3001), or straight to an AMS
// dedicated server at http://<ip>:<port> for rps-duel-ams matches (ADR 007; that server allows this origin by CORS).
async function call<T>(path: string, init: RequestInit = {}, base = '/api'): Promise<T> {
  const headers = new Headers(init.headers);
  const token = currentAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body) headers.set('Content-Type', 'application/json');
  const res = await fetch(`${base}${path}`, { ...init, headers });
  if (!res.ok) throw await refusal(res);
  return (await res.json()) as T;
}

export const fetchMe = (): Promise<MeResponse> => call<MeResponse>('/me');

// SECURITY: the move goes only to the referee (our backend or the claimed AMS server), never into AGS session
// attributes that every member reads.
export const submitMove = (sessionId: string, body: SubmitMoveRequest, base?: string): Promise<MatchStatusResponse> =>
  call<MatchStatusResponse>(`/matches/${encodeURIComponent(sessionId)}/moves`, { method: 'POST', body: JSON.stringify(body) }, base);

export const fetchMatchStatus = (sessionId: string, base?: string): Promise<MatchStatusResponse> =>
  call<MatchStatusResponse>(`/matches/${encodeURIComponent(sessionId)}`, {}, base);

// ADR 012: ask the referee for the next round with the same opponent, or take the offer back.
export const sendRematch = (sessionId: string, body: RematchRequest, base?: string): Promise<MatchStatusResponse> =>
  call<MatchStatusResponse>(`/matches/${encodeURIComponent(sessionId)}/rematch`, { method: 'POST', body: JSON.stringify(body) }, base);

// While the tab closes a normal request cannot finish, but a keepalive fetch can (the pattern of cancelTicketOnUnload).
// Best effort: when it is lost, AGS still reports this player DISCONNECTED and then DROPPED.
export function sendRematchOnUnload(sessionId: string, body: RematchRequest, accessToken: string, base = '/api'): void {
  void fetch(`${base}/matches/${encodeURIComponent(sessionId)}/rematch`, {
    method: 'POST',
    keepalive: true,
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => undefined);
}
