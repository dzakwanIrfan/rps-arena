import { useEffect, useSyncExternalStore } from 'react';
import type { Look } from '@rps-arena/shared/profile';
import { lookOf, looksVersion, resolveLooks, subscribeLooks } from '../ags/profiles';

const USER_ID = /^[0-9a-f]{32}$/;

// Other players' looks (ADR 011) for any screen that shows names: friends, the Arena seats, the leaderboard. The
// default look from the user ID shows at once; the stored one replaces it when the bulk read answers.
export function useLooks(userIds: readonly string[]): (userId: string) => Look {
  useSyncExternalStore(subscribeLooks, looksVersion, looksVersion);
  // Only AGS user IDs (32 hex) are asked for; anything else (the dev gallery's sample players) keeps its default look
  // instead of a request Basic answers with 400.
  const key = [...new Set(userIds.filter((id) => USER_ID.test(id)))].sort().join(',');
  useEffect(() => {
    if (key) void resolveLooks(key.split(',')).catch(() => undefined);
  }, [key]);
  return lookOf;
}
