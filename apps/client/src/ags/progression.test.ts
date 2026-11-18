import { describe, expect, it } from 'vitest';
import { settingsFrom } from './progression';

describe('settingsFrom (rps-settings)', () => {
  it('reads a per-move loadout', () => {
    expect(settingsFrom({ loadout: { rock: 'skin-rock-moss', scissors: 'skin-scissors-crab' } })).toEqual({
      loadout: { rock: 'skin-rock-moss', scissors: 'skin-scissors-crab' },
    });
  });

  it('keeps the older single rock skin', () => {
    expect(settingsFrom({ equippedSkin: 'skin-rock-gold' })).toEqual({ loadout: { rock: 'skin-rock-gold' } });
  });

  it('drops a skin saved on the wrong move or unknown to the client', () => {
    expect(settingsFrom({ loadout: { paper: 'skin-rock-gold', rock: 'skin-lizard' } })).toEqual({ loadout: {} });
  });

  it('treats an empty or odd record as no skins', () => {
    expect(settingsFrom(null)).toEqual({ loadout: {} });
    expect(settingsFrom({ loadout: 'rock' })).toEqual({ loadout: {} });
  });
});
