import { describe, expect, it } from 'vitest';
import { readClaims } from './jwt';

// Unsigned test tokens: readClaims never checks signatures (the backend does), so only the payload matters.
const token = (payload: object) => `e30.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`;

describe('readClaims', () => {
  it('returns the subject and the lifetime from iat and exp', () => {
    expect(readClaims(token({ sub: 'user-1', iat: 1_000, exp: 1_300 }))).toEqual({ sub: 'user-1', lifetimeMs: 300_000 });
  });

  it('decodes UTF-8 claims such as display names', () => {
    expect(readClaims(token({ sub: 'pemain-ü', iat: 0, exp: 60 })).sub).toBe('pemain-ü');
  });

  it('rejects tokens without timing claims or without a payload', () => {
    expect(() => readClaims(token({ sub: 'user-1' }))).toThrow('iat/exp');
    expect(() => readClaims('not-a-jwt')).toThrow('Not a JWT');
  });
});
