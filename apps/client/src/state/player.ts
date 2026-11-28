import { useSyncExternalStore } from 'react';
import { matchKey } from '@rps-arena/shared/types';
import { buySkin, coinBalance, ownedSkus, rememberLoadout, skinOffers } from '../ags/commerce';
import { getAuthState, subscribeAuth } from '../ags/auth';
import { describeError } from '../ags/errors';
import { loadOrCreateProfile } from '../ags/profile';
import { achievementDefinitions, loadSettings, myAchievements, myRank, myStats, saveSettings, topWinners } from '../ags/progression';
import { resolveDisplayNames } from '../ags/users';
import { getMatchStore, subscribeMatch } from '../match/matchStore';
import { createPlayerStore, type PlayerState } from './playerStore';

// The one player store: profile, coins, skins, and progress, loaded once per sign-in instead of inside panels.
// That fixes S-1 (the equipped skin was only loaded by the Store panel) and S-2 (the Basic profile was only created
// by the Account panel), so screens can be hidden or reordered without breaking gameplay.
export const player = createPlayerStore({
  profile: loadOrCreateProfile,
  wallet: coinBalance,
  async inventory(userId) {
    const [offers, owned, settings] = await Promise.all([skinOffers(), ownedSkus(userId), loadSettings(userId)]);
    // Each move request names the skin for that move; the referee checks it (SECURITY: the server decides).
    rememberLoadout(settings.loadout);
    return { offers, owned, loadout: settings.loadout };
  },
  async progress(userId) {
    const [stats, top, rank, achievements, definitions] = await Promise.all([
      myStats(),
      topWinners(),
      myRank(userId),
      myAchievements(userId),
      achievementDefinitions().catch(() => []),
    ]);
    await resolveDisplayNames(top.map((row) => row.userId)).catch(() => undefined);
    return { stats, top, rank, achievements, definitions };
  },
  buy: async (userId, offer) => buySkin(userId, offer),
  async equip(userId, loadout) {
    await saveSettings(userId, { loadout });
    rememberLoadout(loadout);
  },
  describe: describeError,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});

const currentUser = () => {
  const auth = getAuthState();
  return auth.kind === 'signed-in' ? auth.session.userId : null;
};

// Signed in before this module loaded (the shell mounts after sign-in), so sync once now, then on every change.
void player.setUser(currentUser());
subscribeAuth(() => void player.setUser(currentUser()));

let lastResolved: string | null = null;
subscribeMatch(() => {
  const { match } = getMatchStore();
  // ADR 012: once per round, so the coins and stats of round 2 of a rematch are read again too.
  const key = match.phase === 'resolved' ? matchKey(match.sessionId, match.round) : null;
  if (!key || match.phase !== 'resolved' || key === lastResolved) return;
  lastResolved = key;
  void player.matchResolved(key, match.result.winnerUserId);
});

export const usePlayer = (): PlayerState => useSyncExternalStore(player.subscribe, player.get, player.get);
