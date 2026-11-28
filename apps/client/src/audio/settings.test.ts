import { describe, expect, it } from 'vitest';
import { AUDIO_STORAGE_KEY, DEFAULT_SETTINGS, loadSettings, parseSettings, saveSettings } from './settings';

describe('audio settings (doc 04 section 3.5)', () => {
  it('reads a saved value and clamps the levels to 0..1', () => {
    expect(parseSettings('{"v":1,"muted":true,"music":1.7,"effects":-2}')).toEqual({ v: 1, muted: true, music: 1, effects: 0 });
  });

  it('falls back to the defaults for missing, broken, or wrongly typed values', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{not json')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('42')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{"muted":"yes","music":"loud"}')).toEqual(DEFAULT_SETTINGS);
  });

  it('survives storage that throws (private windows)', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadSettings(throwing)).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings(throwing, DEFAULT_SETTINGS)).not.toThrow();
  });

  it('writes under rps:audio', () => {
    const store = new Map<string, string>();
    saveSettings({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) }, { ...DEFAULT_SETTINGS, muted: true });
    expect(JSON.parse(store.get(AUDIO_STORAGE_KEY) ?? '{}')).toMatchObject({ v: 1, muted: true });
  });
});
