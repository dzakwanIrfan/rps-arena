// AGS: the Device ID for guest sign-in (platform `device`). A browser has no stable hardware ID, so the game makes one
// and keeps it. IAM links the headless account to this value: the same ID always signs in to the same account.
//
// SECURITY: this value is a long-lived credential. Anyone who reads it can sign in as this guest, and clearing site
// data loses the account for good. That is why it lives in localStorage (it must survive reloads, unlike tokens) and
// why the Account screen asks guests to upgrade or link the account (ADR 008).
export const DEVICE_ID_KEY = 'rps:device-id';

// A random UUID v4 without hyphens: 122 random bits, the same shape as AGS user IDs.
const newDeviceId = (): string => crypto.randomUUID().replace(/-/g, '');

// The stored ID, or null when this browser never signed in as a guest. Never creates one.
export function readDeviceId(storage: Storage): string | null {
  const existing = storage.getItem(DEVICE_ID_KEY);
  return existing && /^[0-9a-f]{32}$/.test(existing) ? existing : null;
}

export function getOrCreateDeviceId(storage: Storage): string {
  const existing = storage.getItem(DEVICE_ID_KEY);
  if (existing && /^[0-9a-f]{32}$/.test(existing)) return existing;
  const created = newDeviceId();
  storage.setItem(DEVICE_ID_KEY, created);
  return created;
}
