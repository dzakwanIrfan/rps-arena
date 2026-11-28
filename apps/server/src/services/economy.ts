import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import { RPS_WIN_REWARD } from '@rps-arena/shared/rules';
import { matchKey, type MatchResult } from '@rps-arena/shared/types';
import type { AgsClient, EntitlementView } from '../ags/agsClient.js';
import { HttpError } from '../errors.js';

// Ownership means an ACTIVE entitlement for this SKU that belongs to this player. Existing is not enough:
// INACTIVE, REVOKED, CONSUMED, and SOLD entitlements do not count, and neither does another player's.
export function ownsActiveSkin(entitlements: EntitlementView[], userId: string, sku: string): boolean {
  return entitlements.some((e) => e.sku === sku && e.status === 'ACTIVE' && (e.userId === null || e.userId === userId));
}

export function createEconomy(ags: Pick<AgsClient, 'creditWallet' | 'userEntitlements'>) {
  const rewarded = new Set<string>();

  return {
    // SECURITY: the client only names a skin; ownership is checked against Platform with the server token.
    async assertOwnsSkin(userId: string, sku: string): Promise<void> {
      if (!ownsActiveSkin(await ags.userEntitlements(userId), userId, sku)) {
        throw new HttpError(403, 'skin_not_owned', 'You do not own that skin.');
      }
    },

    // Pays the winner of each round once. `newlyCounted` comes from progression: players whose rps-history did not
    // have this round yet, which carries the same durable once-per-round guarantee to the wallet credit (ADR 012).
    async rewardWinner(result: MatchResult, newlyCounted: string[]): Promise<void> {
      const winner = result.winnerUserId;
      const key = matchKey(result.sessionId, result.round);
      if (!winner || !newlyCounted.includes(winner) || rewarded.has(key)) return;
      rewarded.add(key);
      try {
        await ags.creditWallet(winner, AGS_CONFIG.currencies.coin, RPS_WIN_REWARD, 'RPS Arena win', { sessionId: result.sessionId, round: result.round });
      } catch (err) {
        rewarded.delete(key);
        throw err;
      }
    },
  };
}
