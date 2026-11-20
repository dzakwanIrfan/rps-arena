import { describe, expect, it } from 'vitest';
import { signInDetails, upgradeProblem } from './account';

const platform = (over: Partial<Parameters<typeof signInDetails>[0]>) => ({
  platformId: 'discord',
  displayName: null,
  platformUserId: null,
  onThisBrowser: false,
  linkedAt: '2026-11-20T12:00:00Z',
  ...over,
});

describe('signInDetails', () => {
  it('names the Discord account, its ID, and the link date', () => {
    expect(signInDetails(platform({ displayName: 'rpsfan', platformUserId: '80351110224678912' }))).toEqual([
      'rpsfan',
      'ID 80351110224678912',
      'Linked Nov 20, 2026',
    ]);
  });

  it('says which browser a device link belongs to and shows no ID', () => {
    expect(signInDetails(platform({ platformId: 'device', onThisBrowser: true }))).toEqual(['This browser', 'Linked Nov 20, 2026']);
    expect(signInDetails(platform({ platformId: 'device', platformUserId: 'never-shown' }))).toEqual(['Another browser', 'Linked Nov 20, 2026']);
  });

  it('skips a date IAM did not give', () => {
    expect(signInDetails(platform({ linkedAt: '' }))).toEqual([]);
  });
});

const iamError = (status: number, errorCode: number, errorMessage = 'from IAM') => ({ response: { status, data: { errorCode, errorMessage } } });

describe('upgradeProblem', () => {
  it('points a documented IAM code at the form field it is about', () => {
    expect(upgradeProblem(iamError(409, 10222), 'The upgrade')).toEqual({ field: 'name', text: 'That name is taken. Choose another one.' });
    expect(upgradeProblem(iamError(403, 10137), 'The upgrade').field).toBe('code');
    expect(upgradeProblem(iamError(409, 10133), 'Sending the code').field).toBe('email');
    expect(upgradeProblem(iamError(400, 10130), 'The upgrade').field).toBe('dateOfBirth');
  });

  it('keeps account-wide answers at form level', () => {
    expect(upgradeProblem(iamError(403, 10213), 'The upgrade')).toEqual({ text: 'New accounts from your country are blocked for this game.' });
  });

  it('falls back to IAM’s own message for codes it does not know', () => {
    expect(upgradeProblem(iamError(400, 20002, 'validation error'), 'The upgrade')).toEqual({
      text: 'The upgrade failed with HTTP 400 (errorCode 20002: validation error).',
    });
    expect(upgradeProblem(new Error('offline'), 'Sending the code')).toEqual({ text: 'Sending the code failed: offline.' });
  });
});
