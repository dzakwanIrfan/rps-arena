import { describe, expect, it } from 'vitest';
import { accountKindOf, canUnlink, linkedPlatform, validationReason, type DistinctPlatform } from './account';

describe('validationReason', () => {
  it('keeps the reasons from an IAM validation answer', () => {
    expect(validationReason('uniqueDisplayName violates input validation, error: input is too short, need at least 4 characters')).toBe(
      'Input is too short, need at least 4 characters.',
    );
  });

  it('points at the field rules when IAM gives no reasons, without naming IAM fields', () => {
    expect(validationReason(null)).toBe('This does not fit the rules shown under the field.');
    expect(validationReason('uniqueDisplayName violates input validation')).toBe('This does not fit the rules shown under the field.');
  });
});

const link = (platformId: string) => ({ platformId, displayName: null, platformUserId: null, onThisBrowser: false, linkedAt: '2026-11-20T00:00:00Z' });

const DEVICE_ID = '0123456789abcdef0123456789abcdef';
const distinct = (over: Partial<DistinctPlatform>): DistinctPlatform => ({
  platformName: 'device',
  platformGroup: 'device',
  platformUserId: DEVICE_ID,
  linkedAt: '2026-11-20T12:00:00Z',
  status: '',
  ...over,
});

describe('linkedPlatform', () => {
  it('never keeps the device ID, which is the guest credential, and only marks this browser', () => {
    expect(linkedPlatform(distinct({}), DEVICE_ID)).toEqual({
      platformId: 'device',
      displayName: null,
      platformUserId: null,
      onThisBrowser: true,
      linkedAt: '2026-11-20T12:00:00Z',
    });
    expect(linkedPlatform(distinct({}), 'ffffffffffffffffffffffffffffffff').onThisBrowser).toBe(false);
    expect(linkedPlatform(distinct({}), null).onThisBrowser).toBe(false);
  });

  it('keeps a Discord account name and user ID', () => {
    const discord = distinct({
      platformName: 'discord',
      platformGroup: 'discord',
      platformUserId: '80351110224678912',
      details: [{ displayName: 'rpsfan', linkedAt: '2026-11-20T12:00:00Z', namespace: 'game', originNamespace: 'studio' }],
    });
    expect(linkedPlatform(discord, DEVICE_ID)).toMatchObject({ displayName: 'rpsfan', platformUserId: '80351110224678912', onThisBrowser: false });
  });
});

describe('canUnlink', () => {
  it('keeps a guest from unlinking its only sign-in', () => {
    expect(canUnlink({ kind: 'headless', linked: [link('device')] })).toBe(false);
  });

  it('lets a guest with a second sign-in unlink one of them', () => {
    expect(canUnlink({ kind: 'headless', linked: [link('device'), link('discord')] })).toBe(true);
  });

  it('lets a full account unlink anything, since email and password remain', () => {
    expect(canUnlink({ kind: 'full', linked: [link('device')] })).toBe(true);
  });
});

describe('accountKindOf', () => {
  it('reads an email-password account as full', () => {
    expect(accountKindOf({ emailAddress: 'rpstester@example.com', userName: 'rpstester' })).toBe('full');
  });

  it('reads a Device ID guest (no email, no username) as headless', () => {
    expect(accountKindOf({ emailAddress: '', userName: null })).toBe('headless');
    expect(accountKindOf({})).toBe('headless');
  });

  it('reads an upgraded guest as full once IAM stores the email', () => {
    expect(accountKindOf({ emailAddress: 'guest@example.com' })).toBe('full');
  });
});
