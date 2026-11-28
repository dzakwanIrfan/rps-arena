import { useEffect, useSyncExternalStore } from 'react';
import type { Look } from '@rps-arena/shared/profile';
import { lookOf, looksVersion, resolveLooks, subscribeLooks } from '../ags/profiles';

// Other players' looks (ADR 011) for any screen that shows names: friends, the Arena seats, the leaderboard. The
// default look from the user ID shows at once; the stored one replaces it when the bulk read answers.
export function useLooks(userIds: readonly string[]): (userId: string) => Look {
  useSyncExternalStore(subscribeLooks, looksVersion, looksVersion);
  const key = [...new Set(userIds)].sort().join(',');
  useEffect(() => {
    if (key) void resolveLooks(key.split(',')).catch(() => undefined);
  }, [key]);
  return lookOf;
}
