import { describe, expect, it } from 'vitest';
import { canMove, memberStatus, presenceOf } from './session-status.js';

describe('session member status', () => {
  it('prefers statusV2 and falls back to status', () => {
    expect(memberStatus({ status: 'JOINED', statusV2: 'DISCONNECTED' })).toBe('DISCONNECTED');
    expect(memberStatus({ status: 'JOINED', statusV2: null })).toBe('JOINED');
    expect(memberStatus({ status: 'JOINED', statusV2: '' })).toBe('JOINED');
    expect(memberStatus({ status: 'LEFT' })).toBe('LEFT');
  });

  it('reads a disconnected player from statusV2, where status already says LEFT (probed live 2026-11-28)', () => {
    expect(memberStatus({ status: 'LEFT', statusV2: 'DISCONNECTED', previousStatus: 'CONNECTED' })).toBe('DISCONNECTED');
    expect(memberStatus({ status: 'LEFT', statusV2: 'DROPPED' })).toBe('DROPPED');
    expect(memberStatus({ status: 'LEFT', statusV2: 'LEFT' })).toBe('LEFT');
  });

  it('treats a disconnected invitee as invited, not as a reserved playing seat', () => {
    expect(memberStatus({ status: 'INVITED', statusV2: 'DISCONNECTED', previousStatus: 'INVITED' })).toBe('INVITED');
    expect(memberStatus({ status: 'JOINED', statusV2: 'DISCONNECTED', previousStatus: 'JOINED' })).toBe('DISCONNECTED');
  });

  it('maps every documented status to a presence', () => {
    expect(['JOINED', 'CONNECTED'].map(presenceOf)).toEqual(['active', 'active']);
    expect(presenceOf('DISCONNECTED')).toBe('disconnected');
    expect(presenceOf('INVITED')).toBe('invited');
    for (const gone of ['LEFT', 'DROPPED', 'KICKED', 'REJECTED', 'TIMEOUT', 'CANCELLED', 'TERMINATED', 'SOMETHING_NEW']) {
      expect(presenceOf(gone)).toBe('gone');
    }
  });

  it('lets active and disconnected players move, nobody else', () => {
    expect(canMove('active')).toBe(true);
    expect(canMove('disconnected')).toBe(true);
    expect(canMove('invited')).toBe(false);
    expect(canMove('gone')).toBe(false);
  });
});
