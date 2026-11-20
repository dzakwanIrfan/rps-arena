import { describe, expect, it } from 'vitest';
import { DEVICE_ID_KEY, getOrCreateDeviceId } from './deviceId';

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

describe('getOrCreateDeviceId', () => {
  it('creates a 32-character hex ID once and reuses it', () => {
    const storage = memoryStorage();
    const first = getOrCreateDeviceId(storage);
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(getOrCreateDeviceId(storage)).toBe(first);
    expect(storage.getItem(DEVICE_ID_KEY)).toBe(first);
  });

  it('replaces a malformed stored value instead of sending it to IAM', () => {
    const storage = memoryStorage({ [DEVICE_ID_KEY]: 'not-a-device-id' });
    const id = getOrCreateDeviceId(storage);
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(storage.getItem(DEVICE_ID_KEY)).toBe(id);
  });
});
