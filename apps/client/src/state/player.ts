import { useSyncExternalStore } from 'react';
import { buySkin, coinBalance, ownedSkus, rememberEquippedSkin, skinOffer } from '../ags/commerce';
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
    const [offer, owned, settings] = await Promise.all([skinOffer(), ownedSkus(userId), loadSettings(userId)]);
    // The move request names this skin; the referee checks the entitlement (SECURITY: the server decides).
    rememberEquippedSkin(settings.equippedSkin);
    return { offer, owned, equipped: settings.equippedSkin };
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
  async equip(userId, sku) {
    await saveSettings(userId, { equippedSkin: sku });
    rememberEquippedSkin(sku);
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
  if (match.phase !== 'resolved' || match.sessionId === lastResolved) return;
  lastResolved = match.sessionId;
  void player.matchResolved(match.sessionId, match.result.winnerUserId);
});

export const usePlayer = (): PlayerState => useSyncExternalStore(player.subscribe, player.get, player.get);
