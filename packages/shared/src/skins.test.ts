import { describe, expect, it } from 'vitest';
import { MOVES } from './types.js';
import { SKIN_SKUS, skinMove } from './skins.js';

describe('skins', () => {
  it('ties every skin to exactly one move', () => {
    expect(skinMove('skin-rock-gold')).toBe('rock');
    expect(skinMove('skin-paper-plane')).toBe('paper');
    expect(skinMove('skin-scissors-crab')).toBe('scissors');
  });

  it('knows nothing about an unknown SKU, including inherited object keys', () => {
    expect(skinMove('skin-lizard')).toBeNull();
    expect(skinMove('toString')).toBeNull();
  });

  it('offers three skins for every move', () => {
    for (const move of MOVES) expect(SKIN_SKUS.filter((sku) => skinMove(sku) === move)).toHaveLength(3);
  });
});
