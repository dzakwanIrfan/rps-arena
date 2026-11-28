import { describe, expect, it } from 'vitest';
import { friendIdProblem, presenceText } from './friends';

describe('friendIdProblem', () => {
  it('accepts a pasted ID with spaces or capitals', () => {
    expect(friendIdProblem('  1DBA9FA312FC4E448733B846B2904AF3 ')).toBeNull();
  });

  it('accepts a friend code in any case', () => {
    expect(friendIdProblem('dkbc11ru')).toBeNull();
    expect(friendIdProblem('DKBC-11RU')).toBeNull();
  });

  it('explains both forms when the input is neither', () => {
    const message = friendIdProblem('not-an-id');
    expect(message).toContain('friend code');
    expect(message).toContain('32-character user ID');
  });

  it('says nothing about an empty field', () => {
    expect(friendIdProblem('')).toBeNull();
  });
});

describe('presenceText', () => {
  const friend = (availability: string, activity: string) => ({ userId: 'a', displayName: null, presence: { availability, activity, lastSeenAt: null } });

  it('reads like a sentence and keeps the activity words the E2E scripts look for', () => {
    expect(presenceText(friend('online', 'queue'))).toBe('Online, in the queue');
    expect(presenceText(friend('online', 'menu'))).toBe('Online, in the menu');
  });

  it('drops the activity of an offline friend', () => {
    expect(presenceText(friend('offline', 'menu'))).toBe('Offline');
  });

  it('admits when presence is unknown', () => {
    expect(presenceText({ userId: 'a', displayName: null, presence: null })).toBe('Presence unknown');
  });
});
