import { describe, expect, it } from 'vitest';
import { tableErrorText } from './tableErrors';

const JARGON = /referee|AMS|Lobby|HTTP|gRPC|session|\d{3}/i;

describe('tableErrorText', () => {
  it('says what happened in player words for every referee code', () => {
    for (const code of ['failed_precondition', 'invalid_argument', 'permission_denied', 'not_found', 'unauthenticated', 'unavailable', 'aborted', null, 'something_new']) {
      const text = tableErrorText(code);
      expect(text).not.toMatch(JARGON);
      expect(text).toMatch(/\.$/);
    }
  });

  it('treats a missing code (5xx, timeout, ingress page) as the table not answering', () => {
    expect(tableErrorText(null)).toBe(tableErrorText('unavailable'));
    expect(tableErrorText('failed_precondition')).toContain('phase just ended');
  });
});
