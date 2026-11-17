import type { MeResponse } from '@rps-arena/shared/types';
import { currentAccessToken } from './ags/auth';

export class BackendError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'BackendError';
  }
}

// Calls go to /api on the page's own origin; Vite proxies them to the backend on :3001.
async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = currentAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body) headers.set('Content-Type', 'application/json');
  const res = await fetch(`/api${path}`, { ...init, headers });
  if (!res.ok) throw new BackendError(res.status, `${init.method ?? 'GET'} ${path} failed with HTTP ${res.status}.`);
  return (await res.json()) as T;
}

export const fetchMe = (): Promise<MeResponse> => call<MeResponse>('/me');
