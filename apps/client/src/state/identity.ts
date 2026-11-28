import { useSyncExternalStore } from 'react';
import { loadIdentity, type AccountIdentity } from '../ags/account';
import { getAuthState, subscribeAuth } from '../ags/auth';
import { describeError } from '../ags/errors';
import { LOADING, type Load } from './load';

// Who the signed-in player is in IAM terms (ADR 008): game vs publisher user, headless vs full, linked platforms.
// Read by the Account and Log screens, loaded once per sign-in and again after an upgrade, link, or unlink.
let state: Load<AccountIdentity> = LOADING;
let userId: string | null = null;
// Bumped on every load, so a slow answer for an earlier user or an earlier load never overwrites a newer one.
let generation = 0;
const listeners = new Set<() => void>();

function set(next: Load<AccountIdentity>): void {
  state = next;
  for (const listener of listeners) listener();
}

// keep: a re-read of the same account (after an edit, link, or upgrade) keeps showing the current details until
// the new ones arrive, so the Account cards do not blink away on every save (ADR 011). A new user always starts
// from LOADING, so the previous account's details never show for the next one.
export async function reloadIdentity({ keep = true }: { keep?: boolean } = {}): Promise<void> {
  const mine = ++generation;
  if (!userId) return set(LOADING);
  if (!keep || state.kind !== 'ready') set(LOADING);
  try {
    const identity = await loadIdentity();
    if (mine === generation) set({ kind: 'ready', value: identity });
  } catch (err) {
    if (mine === generation) set({ kind: 'error', message: describeError(err, 'Loading your account') });
  }
}

function syncUser(): void {
  const auth = getAuthState();
  const next = auth.kind === 'signed-in' ? auth.session.userId : null;
  if (next === userId) return;
  userId = next;
  void reloadIdentity({ keep: false });
}

// Signed in before this module loaded (the shell mounts after sign-in), so sync once now, then on every change.
syncUser();
subscribeAuth(syncUser);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useIdentity = (): Load<AccountIdentity> => useSyncExternalStore(subscribe, () => state, () => state);
