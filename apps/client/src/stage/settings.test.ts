import { describe, expect, it } from 'vitest';
import { DEFAULT_STAGE_SETTINGS, loadStageSettings, parseStageSettings, saveStageSettings, STAGE_STORAGE_KEY } from './settings';

describe('stage settings', () => {
  it('defaults to the 3D stage on and Full motion', () => {
    expect(parseStageSettings(null)).toEqual({ v: 1, enabled: true, calm: false });
  });

  it('keeps valid fields and replaces broken ones', () => {
    expect(parseStageSettings('{"enabled":false,"calm":true}')).toEqual({ v: 1, enabled: false, calm: true });
    expect(parseStageSettings('{"enabled":"no","calm":1}')).toEqual(DEFAULT_STAGE_SETTINGS);
    expect(parseStageSettings('not json')).toEqual(DEFAULT_STAGE_SETTINGS);
    expect(parseStageSettings('[]')).toEqual(DEFAULT_STAGE_SETTINGS);
  });

  it('survives storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadStageSettings(broken)).toEqual(DEFAULT_STAGE_SETTINGS);
    expect(() => saveStageSettings(broken, DEFAULT_STAGE_SETTINGS)).not.toThrow();
  });

  it('round-trips through storage', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    saveStageSettings(storage, { v: 1, enabled: false, calm: true });
    expect(store.has(STAGE_STORAGE_KEY)).toBe(true);
    expect(loadStageSettings(storage)).toEqual({ v: 1, enabled: false, calm: true });
  });
});
