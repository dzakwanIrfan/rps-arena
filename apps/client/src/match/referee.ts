import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import type { SessionView } from '../ags/session';

// Who decides this duel (ADR 007). rps-duel is refereed by our local backend; rps-duel-ams by the AMS dedicated
// server that Session claimed for it, reached at the IP and port Session reports once the server is AVAILABLE.
// rps-table (ADR 009) by the Liar's Table Service Extension, which has its own API (ags/liarsTable.ts, table/).
export type Referee =
  | { kind: 'backend' }
  | { kind: 'table' }
  | { kind: 'server'; baseUrl: string }
  | { kind: 'waiting'; status: string | null }
  | { kind: 'failed'; status: string };

// AGS: DSInformation.StatusV2 values that mean no server will come for this session.
const FAILED = new Set(['FAILED_TO_REQUEST', 'DS_ERROR', 'DS_CANCELLED', 'ENDED', 'UNKNOWN']);

export function refereeFor(session: SessionView | null): Referee {
  if (session?.template === AGS_CONFIG.sessionTemplates.table) return { kind: 'table' };
  if (!session || session.template !== AGS_CONFIG.sessionTemplates.duelAms) return { kind: 'backend' };
  const ds = session.ds;
  const status = ds?.status ?? null;
  if (status && FAILED.has(status)) return { kind: 'failed', status };
  if (status !== 'AVAILABLE' || !ds?.host || !ds.port) return { kind: 'waiting', status };
  // An IPv6 address needs brackets in a URL. VERIFY: whether AMS ever reports one.
  const host = ds.host.includes(':') ? `[${ds.host}]` : ds.host;
  return { kind: 'server', baseUrl: `http://${host}:${ds.port}` };
}

// The base URL the classic referee API calls use, or null while there is none to call yet (or, for a table, never).
export function refereeBase(referee: Referee): string | null {
  if (referee.kind === 'backend') return '/api';
  return referee.kind === 'server' ? referee.baseUrl : null;
}
