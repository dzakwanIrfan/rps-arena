import { describe, expect, it } from 'vitest';
import { refreshAtMs, shouldRefresh } from './token-timing.js';

const issued = 1_000_000;
const lifetime = 300_000; // a 300 s dev token, like rps-web after the Phase 1 override

describe('shouldRefresh', () => {
  it.each([
    [issued, false],
    [issued + 239_999, false],
    [issued + 240_000, true],
    [issued + 299_000, true],
    [issued + 400_000, true],
  ])('at %i ms returns %s for an 80%% ratio', (now, expected) => {
    expect(shouldRefresh(issued, lifetime, now)).toBe(expected);
  });

  it('refreshes immediately when the lifetime is zero or negative', () => {
    expect(shouldRefresh(issued, 0, issued)).toBe(true);
    expect(shouldRefresh(issued, -5, issued)).toBe(true);
  });

  it('honours a custom ratio', () => {
    expect(refreshAtMs(issued, lifetime, 0.5)).toBe(issued + 150_000);
  });

  it('rejects a ratio outside (0, 1]', () => {
    expect(() => refreshAtMs(issued, lifetime, 0)).toThrow(RangeError);
    expect(() => refreshAtMs(issued, lifetime, 1.5)).toThrow(RangeError);
  });
});
