import { describe, expect, it } from 'vitest';
import type { SessionView } from '../ags/session';
import { refereeBase, refereeFor } from './referee';

const session = (template: string, ds: SessionView['ds'] = null): SessionView => ({ id: 's-1', template, leaderId: 'a', members: [], inviteTimeout: 60, ds, createdAt: '2026-11-19T00:00:00Z' });

describe('refereeFor', () => {
  it('sends rps-table to the Liar\'s Table Service Extension, never to the classic referee API', () => {
    const referee = refereeFor(session('rps-table'));
    expect(referee).toEqual({ kind: 'table' });
    expect(refereeBase(referee)).toBeNull();
  });

  it('sends rps-duel (and no session) to the local backend', () => {
    expect(refereeFor(null)).toEqual({ kind: 'backend' });
    expect(refereeFor(session('rps-duel', { status: 'AVAILABLE', host: '1.2.3.4', port: 7777 }))).toEqual({ kind: 'backend' });
    expect(refereeBase({ kind: 'backend' })).toBe('/api');
  });

  it('waits for the AMS server until Session reports it AVAILABLE with an address', () => {
    expect(refereeFor(session('rps-duel-ams'))).toEqual({ kind: 'waiting', status: null });
    expect(refereeFor(session('rps-duel-ams', { status: 'REQUESTED', host: null, port: null }))).toEqual({ kind: 'waiting', status: 'REQUESTED' });
    expect(refereeFor(session('rps-duel-ams', { status: 'AVAILABLE', host: null, port: 7777 }))).toMatchObject({ kind: 'waiting' });
    expect(refereeBase({ kind: 'waiting', status: null })).toBeNull();
  });

  it('calls the claimed server directly once it is AVAILABLE', () => {
    const referee = refereeFor(session('rps-duel-ams', { status: 'AVAILABLE', host: '203.0.113.7', port: 7777 }));
    expect(referee).toEqual({ kind: 'server', baseUrl: 'http://203.0.113.7:7777' });
    expect(refereeBase(referee)).toBe('http://203.0.113.7:7777');
    expect(refereeFor(session('rps-duel-ams', { status: 'AVAILABLE', host: '2001:db8::1', port: 7777 }))).toEqual({ kind: 'server', baseUrl: 'http://[2001:db8::1]:7777' });
  });

  it('reports a server that will never come', () => {
    expect(refereeFor(session('rps-duel-ams', { status: 'FAILED_TO_REQUEST', host: null, port: null }))).toEqual({ kind: 'failed', status: 'FAILED_TO_REQUEST' });
    expect(refereeFor(session('rps-duel-ams', { status: 'DS_ERROR', host: '1.2.3.4', port: 1 }))).toMatchObject({ kind: 'failed' });
  });
});
