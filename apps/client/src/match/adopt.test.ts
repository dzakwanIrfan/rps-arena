import { describe, expect, it } from 'vitest';
import type { SessionView } from '../ags/session';
import { isFromThisQueue } from './adopt';

const duel = (template: string, createdAt: string): SessionView => ({ id: 's', template, leaderId: 'a', members: [], inviteTimeout: 60, ds: null, createdAt });
const since = Date.parse('2026-11-19T01:40:00Z');

describe('isFromThisQueue', () => {
  it('accepts a duel of the queued template created after the ticket', () => {
    expect(isFromThisQueue(duel('rps-duel-ams', '2026-11-19T01:40:20Z'), { template: 'rps-duel-ams', since })).toBe(true);
  });

  it('tolerates a browser clock up to 30 s ahead of AGS', () => {
    expect(isFromThisQueue(duel('rps-duel-ams', '2026-11-19T01:39:40Z'), { template: 'rps-duel-ams', since })).toBe(true);
  });

  it('refuses an older duel the player is still JOINED in (the live bug)', () => {
    expect(isFromThisQueue(duel('rps-duel-ams', '2026-11-19T01:20:00Z'), { template: 'rps-duel-ams', since })).toBe(false);
  });

  it('refuses a duel of the other pool, and an unreadable timestamp', () => {
    expect(isFromThisQueue(duel('rps-duel', '2026-11-19T01:40:20Z'), { template: 'rps-duel-ams', since })).toBe(false);
    expect(isFromThisQueue(duel('rps-duel-ams', ''), { template: 'rps-duel-ams', since })).toBe(false);
  });
});
