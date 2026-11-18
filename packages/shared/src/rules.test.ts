import { describe, expect, it } from 'vitest';
import { resolveMatch } from './rules.js';
import type { Move } from './types.js';

describe('resolveMatch', () => {
  it.each<[Move, Move, 'a' | 'b' | 'draw']>([
    ['rock', 'rock', 'draw'],
    ['rock', 'paper', 'b'],
    ['rock', 'scissors', 'a'],
    ['paper', 'rock', 'a'],
    ['paper', 'paper', 'draw'],
    ['paper', 'scissors', 'b'],
    ['scissors', 'rock', 'b'],
    ['scissors', 'paper', 'a'],
    ['scissors', 'scissors', 'draw'],
  ])('%s vs %s -> %s', (a, b, expected) => {
    expect(resolveMatch(a, b)).toBe(expected);
  });
});
