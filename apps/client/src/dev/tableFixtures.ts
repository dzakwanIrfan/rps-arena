import type { TableSeat, TableView } from '../ags/liarsTable';
import type { TableStoreState } from '../table/tableStore';

// Snapshots of the Liar's Table store for the #__ui gallery: one per step a player sees (ADR 009).
const seat = (patch: Partial<TableSeat>): TableSeat => ({
  userId: 'u',
  seated: true,
  chips: 20,
  declared: null,
  hasDeclared: false,
  locked: false,
  lockedMove: null,
  actedCall: false,
  ...patch,
});

const base: TableView = {
  sessionId: 'gallery',
  status: 'ACTIVE',
  houseRule: 'BANNED_MOVE',
  bannedMove: 'scissors',
  hand: 3,
  phase: 'LOCK',
  phaseDeadline: Date.now() + 24_000,
  yourSeat: 0,
  seats: [seat({ userId: 'me', chips: 24, hasDeclared: true, declared: 'rock' }), seat({ userId: 'them', chips: 16, hasDeclared: true, declared: 'paper' })],
  hands: [
    { number: 1, winner: 0, chipsAfter: [24, 16], seats: [{ declared: 'rock', locked: 'paper', called: false, lied: true }, { declared: 'paper', locked: 'rock', called: false, lied: true }] },
    { number: 2, winner: null, chipsAfter: [24, 16], seats: [{ declared: 'rock', locked: 'rock', called: false, lied: false }, { declared: 'rock', locked: 'rock', called: false, lied: false }] },
  ],
  buyIn: 20,
  handsTotal: 5,
};

const store = (view: TableView | null): TableStoreState => ({ sessionId: 'gallery', view, loading: false, busy: false, error: null, errorCode: null, settled: false });

export const TABLE_FIXTURES: Record<string, TableStoreState> = {
  Sit: store(null),
  Waiting: store({ ...base, status: 'WAITING', phase: 'DECLARE', hand: 1, hands: [], phaseDeadline: Date.now() + 42_000, seats: [seat({ userId: 'me' }), seat({ userId: 'them', seated: false })] }),
  Declare: store({ ...base, hand: 3, phase: 'DECLARE', houseRule: 'INVERSION', bannedMove: null, seats: [seat({ userId: 'me', chips: 24 }), seat({ userId: 'them', chips: 16, hasDeclared: true })] }),
  Lock: store(base),
  Call: store({ ...base, phase: 'CALL', seats: [seat({ userId: 'me', chips: 24, declared: 'rock', locked: true, lockedMove: 'paper' }), seat({ userId: 'them', chips: 16, declared: 'paper', locked: true })] }),
  Finished: { ...store({ ...base, status: 'FINISHED', phase: 'DONE', hand: 5, seats: [seat({ userId: 'me', chips: 28 }), seat({ userId: 'them', chips: 12 })] }), settled: true },
  Cancelled: store({ ...base, status: 'CANCELLED', phase: 'DONE', hand: 1, hands: [], seats: [seat({ userId: 'me' }), seat({ userId: 'them', seated: false })] }),
  Error: { ...store(base), error: 'Locking your move failed with HTTP 400 (that move is banned at this table).', errorCode: 'invalid_argument' },
};
