import { describe, expect, it } from 'vitest';
import vectorFile from '../test-vectors/liars-table.json' with { type: 'json' };
import { houseRuleFrom, playHand, stakeFor, type HouseRule, type SeatHand } from './liars.js';

interface Vector {
  name: string;
  rule: HouseRule;
  chips: [number, number];
  seats: [SeatHand, SeatHand];
  expect: { winner: 0 | 1 | null; lied: [boolean, boolean]; chips: [number, number] };
}

// The same file drives the Go referee's tests, so both sides agree on every hand.
// JSON widens tuples to arrays and literals to strings; the file's shape is the Vector contract above.
const vectors = vectorFile as unknown as { cases: Vector[] };

describe('playHand parity vectors', () => {
  for (const v of vectors.cases) {
    it(v.name, () => {
      expect(playHand(v.chips, v.seats, v.rule)).toEqual(v.expect);
    });
  }

  it('keeps the total number of chips', () => {
    for (const v of vectors.cases) {
      const out = playHand(v.chips, v.seats, v.rule);
      expect(out.chips[0] + out.chips[1]).toBe(v.chips[0] + v.chips[1]);
    }
  });
});

describe('house rules', () => {
  it('treats a missing or unknown attribute as NONE', () => {
    expect(houseRuleFrom(undefined)).toBe('NONE');
    expect(houseRuleFrom('CHAOS')).toBe('NONE');
    expect(houseRuleFrom('INVERSION')).toBe('INVERSION');
  });

  it('doubles the stake only under DOUBLE_STAKES', () => {
    expect(stakeFor('NONE')).toBe(4);
    expect(stakeFor('DOUBLE_STAKES')).toBe(8);
  });
});
