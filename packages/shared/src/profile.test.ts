import { describe, expect, it } from 'vitest';
import { AVATAR_BACKGROUNDS, AVATAR_ICONS, defaultLook, hasChosenLook, LOOK_KEY, maskEmail, parseFriendInput, parseLook, parseSettings, SETTINGS_KEY } from './profile.js';

const USER = '58c306363feb4df7addf10fb807bbc12';

describe('look', () => {
  it('gives every player a stable default from the lists', () => {
    const a = defaultLook(USER);
    expect(defaultLook(USER)).toEqual(a);
    expect(AVATAR_ICONS).toContain(a.icon);
    expect(AVATAR_BACKGROUNDS).toContain(a.bg);
    expect(a.title).toBe('Newcomer');
  });

  it('reads a stored look and keeps only known values', () => {
    expect(parseLook({ [LOOK_KEY]: { icon: 'trophy', bg: 'sage', title: 'Rock Solid' } }, USER)).toEqual({ icon: 'trophy', bg: 'sage', title: 'Rock Solid' });
    // SECURITY: another player wrote this; an unknown icon or a script-looking title falls back to the default.
    const hostile = parseLook({ [LOOK_KEY]: { icon: '<img src=x>', bg: 'neon', title: 'javascript:alert(1)' } }, USER);
    expect(hostile).toEqual(defaultLook(USER));
  });

  it('treats empty or odd custom attributes as no choice', () => {
    for (const attrs of [undefined, null, {}, 'text', { [LOOK_KEY]: 'rock' }]) expect(parseLook(attrs, USER)).toEqual(defaultLook(USER));
    expect(hasChosenLook({})).toBe(false);
    expect(hasChosenLook({ [LOOK_KEY]: { icon: 'rock' } })).toBe(true);
  });
});

describe('private settings', () => {
  it('reads the theme choice and ignores anything else', () => {
    expect(parseSettings({ [SETTINGS_KEY]: { theme: 'dark' } })).toEqual({ theme: 'dark' });
    expect(parseSettings({ [SETTINGS_KEY]: { theme: 'neon' } })).toBeNull();
    expect(parseSettings({})).toBeNull();
  });
});

describe('friend input', () => {
  it('accepts a friend code in any case, with spaces or a dash', () => {
    expect(parseFriendInput('dkbc11ru')).toEqual({ kind: 'code', code: 'DKBC11RU' });
    expect(parseFriendInput(' DKBC-11RU ')).toEqual({ kind: 'code', code: 'DKBC11RU' });
  });

  it('accepts a 32-character user ID and rejects the rest', () => {
    expect(parseFriendInput(USER.toUpperCase())).toEqual({ kind: 'userId', userId: USER });
    expect(parseFriendInput('DKBC11')).toBeNull();
    expect(parseFriendInput('not a code!')).toBeNull();
  });
});

describe('maskEmail', () => {
  it('keeps the first letter and the domain', () => {
    expect(maskEmail('rps.tester@gmail.com')).toBe('r***@gmail.com');
    expect(maskEmail('')).toBe('');
    expect(maskEmail('weird')).toBe('***');
  });
});
