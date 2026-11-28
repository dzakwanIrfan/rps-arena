import type { MatchResult, RematchView } from '@rps-arena/shared/types';
import { describe, expect, it } from 'vitest';
import type { SessionView } from '../ags/session';
import type { MatchState } from './matchMachine';
import { isFinalRematch, opponentPresence, rematchControl, type RematchInput } from './rematchControl';

const result: MatchResult = { sessionId: 's-1', round: 1, moves: { me: 'rock', them: 'scissors' }, winnerUserId: 'me', resolvedAt: '' };
const resolved: MatchState = { phase: 'resolved', sessionId: 's-1', round: 1, result };
const view = (patch: Partial<RematchView> = {}): RematchView => ({ state: 'none', forRound: 2, expiresInMs: null, ended: null, ...patch });
const input = (patch: Partial<RematchInput> = {}): RematchInput => ({
  match: resolved,
  view: view(),
  opponent: 'active',
  lobbyConnected: true,
  pending: null,
  referee: 'backend',
  ...patch,
});
const kind = (patch: Partial<RematchInput>) => rematchControl(input(patch)).kind;

// One case per row of docs/rematch-clash-audio/02 §7.1.
describe('rematchControl', () => {
  it('IDLE: open after a result with both players here', () => {
    expect(rematchControl(input())).toEqual({ kind: 'idle', endedBy: null, canceledByThem: false, busy: false });
    expect(kind({ view: null })).toBe('idle');
  });

  it('WAITING_OPPONENT and INCOMING_REQUEST follow the side that asked', () => {
    expect(kind({ view: view({ state: 'offered_by_you', expiresInMs: 15_000 }) })).toBe('waiting');
    expect(kind({ view: view({ state: 'offered_by_them', expiresInMs: 15_000 }) })).toBe('incoming');
  });

  it('STARTING: accepting is on its way', () => {
    expect(kind({ view: view({ state: 'offered_by_them' }), pending: 'request' })).toBe('starting');
  });

  it('OPPONENT_DISCONNECTED, OPPONENT_LEFT, SESSION_TERMINATED come from AGS first', () => {
    expect(kind({ opponent: 'disconnected', view: view({ state: 'offered_by_you' }) })).toBe('disconnected');
    expect(kind({ opponent: 'gone' })).toBe('left');
    expect(kind({ opponent: 'terminated' })).toBe('terminated');
    expect(kind({ view: view({ state: 'closed', ended: { reason: 'opponent_left', by: null } }) })).toBe('left');
  });

  it('DECLINED says who declined', () => {
    expect(rematchControl(input({ view: view({ state: 'closed', ended: { reason: 'declined', by: 'them' } }) }))).toMatchObject({ kind: 'declined', endedBy: 'them' });
    expect(rematchControl(input({ view: view({ state: 'closed', ended: { reason: 'declined', by: 'you' } }) }))).toMatchObject({ kind: 'declined', endedBy: 'you' });
  });

  it('EXPIRED reopens Play again; a cancel by the opponent leaves it open with a note', () => {
    expect(kind({ view: view({ ended: { reason: 'expired', by: null } }) })).toBe('expired');
    expect(rematchControl(input({ view: view({ ended: { reason: 'cancelled', by: 'them' } }) }))).toMatchObject({ kind: 'idle', canceledByThem: true });
  });

  it('OFFLINE wins over everything once there is a result', () => {
    expect(kind({ lobbyConnected: false, opponent: 'gone' })).toBe('offline');
  });

  it('offers nothing before a result, at a Liar’s Table, or in an AMS duel without its server', () => {
    expect(kind({ match: { phase: 'in_session', sessionId: 's-1', round: 1 } })).toBe('none');
    expect(kind({ referee: 'table' })).toBe('none');
    expect(kind({ referee: 'waiting' })).toBe('none');
    expect(kind({ referee: 'failed' })).toBe('none');
  });

  it('offers a rematch in an AMS duel whose server is up (phase 4)', () => {
    expect(kind({ referee: 'server' })).toBe('idle');
  });

  it('marks a click in flight as busy and knows which kinds are final', () => {
    expect(rematchControl(input({ pending: 'withdraw' })).busy).toBe(true);
    expect(['left', 'terminated', 'declined', 'none'].every((k) => isFinalRematch(k as never))).toBe(true);
    expect(isFinalRematch('disconnected')).toBe(false);
  });
});

describe('opponentPresence', () => {
  const duel = (status: string): SessionView => ({
    id: 's-1',
    template: 'rps-duel',
    leaderId: 'me',
    members: [
      { userId: 'me', status: 'JOINED', updatedAt: '' },
      { userId: 'them', status, updatedAt: '' },
    ],
    inviteTimeout: 60,
    ds: null,
    createdAt: '',
  });

  it('reads the other member, telling a terminated session apart', () => {
    expect(opponentPresence(duel('CONNECTED'), 'me')).toBe('active');
    expect(opponentPresence(duel('DISCONNECTED'), 'me')).toBe('disconnected');
    expect(opponentPresence(duel('DROPPED'), 'me')).toBe('gone');
    expect(opponentPresence(duel('TERMINATED'), 'me')).toBe('terminated');
    expect(opponentPresence(null, 'me')).toBeNull();
  });
});
