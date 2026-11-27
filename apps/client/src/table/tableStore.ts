import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import type { Move } from '@rps-arena/shared/types';
import { BackendError } from '../api';
import { describeError } from '../ags/errors';
import { callBluff, declareMove, getTable, lockMove, sitAtTable, type TableView } from '../ags/liarsTable';
import { onNotification } from '../ags/lobby';
import { getMatchStore, subscribeMatch } from '../match/matchStore';
import { player } from '../state/player';
import { isTableOver, newerView } from './tableMachine';

// The Liar's Table of the current rps-table session (ADR 009). The Service Extension is the source of truth: every
// action answers with the whole table as this player may see it, Lobby rps_table_update says "read it again", and a
// poll covers lost notifications. newerView keeps an answer that arrives late from rolling the screen back.
export interface TableStoreState {
  sessionId: string | null;
  view: TableView | null;
  // True until the first read of this session's table answered (a 404 counts: nobody has sat down yet).
  loading: boolean;
  busy: boolean;
  error: string | null;
  errorCode: string | null;
  // The treasurer (Event Handler) reported that it paid out or refunded this table.
  settled: boolean;
}

const INITIAL: TableStoreState = { sessionId: null, view: null, loading: false, busy: false, error: null, errorCode: null, settled: false };
const POLL_MS = 2_000;
// Fallback re-read of the wallet when the treasurer's Lobby notification never comes.
const SETTLE_FALLBACK_MS = 6_000;

let state = INITIAL;
let pollTimer: ReturnType<typeof setInterval> | undefined;
let errorFromPoll = false;
const finishedSeen = new Set<string>();
const listeners = new Set<() => void>();

export const getTableStore = (): TableStoreState => state;

export function subscribeTable(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function set(patch: Partial<TableStoreState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

function accept(sessionId: string, incoming: TableView): void {
  if (state.sessionId !== sessionId) return;
  const view = newerView(state.view, incoming);
  set({ view, loading: false });
  if (isTableOver(view)) {
    clearInterval(pollTimer);
    if (!finishedSeen.has(sessionId)) {
      finishedSeen.add(sessionId);
      setTimeout(() => {
        if (state.sessionId === sessionId && !state.settled) void player.refreshProgress();
      }, SETTLE_FALLBACK_MS);
    }
  }
}

async function refresh(): Promise<void> {
  const sessionId = state.sessionId;
  if (!sessionId) return;
  try {
    accept(sessionId, await getTable(sessionId));
    if (errorFromPoll) {
      errorFromPoll = false;
      set({ error: null, errorCode: null });
    }
  } catch (err) {
    if (state.sessionId !== sessionId) return;
    // No table yet: the referee creates it on the first sit, so this is the normal state before anyone sits.
    if (err instanceof BackendError && err.status === 404) {
      set({ loading: false });
      return;
    }
    errorFromPoll = true;
    set({ loading: false, error: describeError(err, 'Reading the table'), errorCode: err instanceof BackendError ? err.code : null });
  }
}

function follow(sessionId: string | null): void {
  if (sessionId === state.sessionId) return;
  clearInterval(pollTimer);
  errorFromPoll = false;
  state = { ...INITIAL, sessionId, loading: sessionId !== null };
  for (const listener of listeners) listener();
  if (!sessionId) return;
  void refresh();
  pollTimer = setInterval(() => void refresh(), POLL_MS);
}

async function act(action: string, work: (sessionId: string, hand: number) => Promise<TableView>): Promise<void> {
  const sessionId = state.sessionId;
  if (!sessionId || state.busy) return;
  errorFromPoll = false;
  set({ busy: true, error: null, errorCode: null });
  try {
    accept(sessionId, await work(sessionId, state.view?.hand ?? 1));
  } catch (err) {
    if (state.sessionId === sessionId) set({ error: describeError(err, action), errorCode: err instanceof BackendError ? err.code : null });
    // A refused action often means the phase moved on (a timeout filled it in); show the table as it is now.
    void refresh();
  } finally {
    if (state.sessionId === sessionId) set({ busy: false });
  }
}

export function clearTableError(): void {
  errorFromPoll = false;
  set({ error: null, errorCode: null });
}

export const sitDown = () =>
  act('Taking your seat', async (sessionId) => {
    const view = await sitAtTable(sessionId);
    // AGS: the buy-in left the wallet; show the new balance.
    void player.refreshProgress();
    return view;
  });
export const declare = (move: Move) => act('Declaring your move', (sessionId, hand) => declareMove(sessionId, hand, move));
export const lock = (move: Move) => act('Locking your move', (sessionId, hand) => lockMove(sessionId, hand, move));
export const callOrPass = (accuse: boolean) => act(accuse ? 'Calling the bluff' : 'Letting it stand', (sessionId, hand) => callBluff(sessionId, hand, accuse));

// Follow the match: only an rps-table session the player is in has a table here.
subscribeMatch(() => {
  const { match, referee } = getMatchStore();
  follow(match.phase === 'in_session' && referee.kind === 'table' ? match.sessionId : null);
});

// AGS: both topics are freeform Lobby notifications sent by the Extend apps; the payload is { sessionId, ... }.
// Duplicates and order do not matter: an update only triggers a re-read, and settled is a flag.
// VERIFY: whether Lobby delivers a freeform message base64-encoded (decoded by lobby.ts) or as the raw JSON string.
function sessionIdOf(payload: unknown): string | null {
  let value = payload;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  const id = value && typeof value === 'object' ? (value as Record<string, unknown>).sessionId : undefined;
  return typeof id === 'string' ? id : null;
}

onNotification((topic, payload) => {
  if (topic !== AGS_CONFIG.lobbyTopics.tableUpdate && topic !== AGS_CONFIG.lobbyTopics.tableSettled) return;
  const id = sessionIdOf(payload);
  if (!state.sessionId || (id && id !== state.sessionId)) return;
  if (topic === AGS_CONFIG.lobbyTopics.tableUpdate) {
    void refresh();
    return;
  }
  if (state.settled) return;
  set({ settled: true });
  void player.refreshProgress();
});
