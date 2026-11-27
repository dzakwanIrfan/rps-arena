import { houseRuleFrom, type HouseRule } from '@rps-arena/shared/liars';
import { MOVES, type Move } from '@rps-arena/shared/types';
import { BackendError } from '../api';
import { currentAccessToken } from './auth';

// AGS: Liar's Table is refereed by the Extend Service Extension rps-liars-table (ADR 009), not by our backend. Its
// public URL is {AB_BASE_URL}/ext-{namespace}-rps-liars-table; in dev, Vite proxies /table there (vite.config.ts).
// VERIFY: for a production build, the app's CORS_ALLOWED_ORIGINS must list the game's origin before
// VITE_LIARS_TABLE_URL can point straight at it.
const BASE: string = import.meta.env.VITE_LIARS_TABLE_URL || '/table';

export type TableStatus = 'WAITING' | 'ACTIVE' | 'FINISHED' | 'CANCELLED';
export type TablePhase = 'DECLARE' | 'LOCK' | 'CALL' | 'DONE';

export interface TableSeat {
  userId: string;
  seated: boolean;
  chips: number;
  // The current hand only. The opponent's stays null until both have declared (declarations open together).
  declared: Move | null;
  hasDeclared: boolean;
  locked: boolean;
  // Filled for the viewer's own seat only; the referee never sends the opponent's lock before the reveal.
  lockedMove: Move | null;
  actedCall: boolean;
}

export interface TableHand {
  number: number;
  seats: { declared: Move | null; locked: Move | null; called: boolean; lied: boolean }[];
  winner: 0 | 1 | null;
  chipsAfter: number[];
}

export interface TableView {
  sessionId: string;
  status: TableStatus;
  houseRule: HouseRule;
  bannedMove: Move | null;
  hand: number;
  phase: TablePhase;
  // Unix milliseconds, or null when no phase clock is running.
  phaseDeadline: number | null;
  yourSeat: 0 | 1 | null;
  seats: TableSeat[];
  hands: TableHand[];
  buyIn: number;
  handsTotal: number;
}

// grpc-gateway maps gRPC status codes to HTTP and answers { code, message }. The referee's messages are written for
// players, so they are shown as they are. The code becomes a stable name the store can branch on.
const GRPC_CODES: Record<number, string> = {
  3: 'invalid_argument',
  5: 'not_found',
  7: 'permission_denied',
  9: 'failed_precondition',
  10: 'aborted',
  14: 'unavailable',
  16: 'unauthenticated',
};

async function refusal(res: Response): Promise<BackendError> {
  const body: unknown = await res.json().catch(() => null);
  const fields = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const code = typeof fields.code === 'number' ? (GRPC_CODES[fields.code] ?? null) : null;
  const text = typeof fields.message === 'string' && fields.message ? fields.message.replace(/\.$/, '') : `the table answered HTTP ${res.status}`;
  return new BackendError(res.status, text, code);
}

async function call(path: string, init: RequestInit = {}): Promise<TableView> {
  const headers = new Headers(init.headers);
  // SECURITY: the player's own token; the referee takes the player's identity from its `sub` claim, never from a body.
  const token = currentAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body) headers.set('Content-Type', 'application/json');
  const res = await fetch(`${BASE}/v1/tables/${path}`, { ...init, headers, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw await refusal(res);
  return parseTableView(await res.json());
}

const post = (path: string, body: object = {}): Promise<TableView> => call(path, { method: 'POST', body: JSON.stringify(body) });
const id = (sessionId: string): string => encodeURIComponent(sessionId);

export const getTable = (sessionId: string): Promise<TableView> => call(id(sessionId));
// AGS: sitting debits the RPSC buy-in from the player's wallet, once per table (the referee checks its ledger).
export const sitAtTable = (sessionId: string): Promise<TableView> => post(`${id(sessionId)}/sit`);
export const declareMove = (sessionId: string, hand: number, move: Move): Promise<TableView> => post(`${id(sessionId)}/hands/${hand}/declare`, { move });
export const lockMove = (sessionId: string, hand: number, move: Move): Promise<TableView> => post(`${id(sessionId)}/hands/${hand}/lock`, { move });
export const callBluff = (sessionId: string, hand: number, accuse: boolean): Promise<TableView> => post(`${id(sessionId)}/hands/${hand}/call`, { call: accuse });

// --- Parsing: the answer is checked field by field, so a malformed one never reaches the screen as `any`. ---

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number => {
  // protojson writes int64 as a JSON string (phaseDeadlineMs) and int32 as a number.
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const move = (v: unknown): Move | null => ((MOVES as readonly string[]).includes(str(v)) ? (str(v) as Move) : null);
const seatIndex = (v: unknown): 0 | 1 | null => {
  const n = num(v);
  return n === 0 || n === 1 ? n : null;
};

const STATUSES: readonly TableStatus[] = ['WAITING', 'ACTIVE', 'FINISHED', 'CANCELLED'];
const PHASES: readonly TablePhase[] = ['DECLARE', 'LOCK', 'CALL', 'DONE'];

export function parseTableView(raw: unknown): TableView {
  const t = obj(raw);
  const status = STATUSES.find((s) => s === t.status);
  if (!status || !str(t.sessionId)) throw new Error('the table answered with an unexpected shape');
  const deadline = num(t.phaseDeadlineMs);
  return {
    sessionId: str(t.sessionId),
    status,
    houseRule: houseRuleFrom(t.houseRule),
    bannedMove: move(t.bannedMove),
    hand: num(t.hand),
    phase: PHASES.find((p) => p === t.phase) ?? 'DONE',
    phaseDeadline: deadline > 0 ? deadline : null,
    yourSeat: seatIndex(t.yourSeat),
    seats: arr(t.seats).map((s) => {
      const seat = obj(s);
      return {
        userId: str(seat.userId),
        seated: seat.seated === true,
        chips: num(seat.chips),
        declared: move(seat.declared),
        hasDeclared: seat.hasDeclared === true,
        locked: seat.locked === true,
        lockedMove: move(seat.lockedMove),
        actedCall: seat.actedCall === true,
      };
    }),
    hands: arr(t.hands).map((h) => {
      const hand = obj(h);
      return {
        number: num(hand.number),
        seats: arr(hand.seats).map((s) => {
          const seat = obj(s);
          return { declared: move(seat.declared), locked: move(seat.locked), called: seat.called === true, lied: seat.lied === true };
        }),
        winner: seatIndex(hand.winner),
        chipsAfter: arr(hand.chipsAfter).map(num),
      };
    }),
    buyIn: num(t.buyIn),
    handsTotal: num(t.handsTotal),
  };
}
