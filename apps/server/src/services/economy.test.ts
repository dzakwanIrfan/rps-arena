import type { MatchResult } from '@rps-arena/shared/types';
import { describe, expect, it } from 'vitest';
import type { EntitlementView } from '../ags/agsClient.js';
import { HttpError } from '../errors.js';
import { createEconomy, ownsActiveSkin } from './economy.js';

const SKU = 'skin-rock-gold';

describe('ownsActiveSkin', () => {
  it.each<[string, EntitlementView[], boolean]>([
    ['an ACTIVE entitlement of the player', [{ userId: 'alice', sku: SKU, status: 'ACTIVE' }], true],
    ['an INACTIVE entitlement', [{ userId: 'alice', sku: SKU, status: 'INACTIVE' }], false],
    ['a REVOKED entitlement', [{ userId: 'alice', sku: SKU, status: 'REVOKED' }], false],
    ["another player's ACTIVE entitlement", [{ userId: 'bob', sku: SKU, status: 'ACTIVE' }], false],
    ['an ACTIVE entitlement for another SKU', [{ userId: 'alice', sku: 'skin-paper-blue', status: 'ACTIVE' }], false],
    ['no entitlements', [], false],
  ])('%s -> %s', (_label, entitlements, expected) => {
    expect(ownsActiveSkin(entitlements, 'alice', SKU)).toBe(expected);
  });
});

describe('economy', () => {
  const result: MatchResult = { sessionId: 's-1', round: 1, moves: { alice: 'rock', bob: 'scissors' }, winnerUserId: 'alice', resolvedAt: '2026-11-18T10:00:00Z' };

  function setup(entitlements: EntitlementView[] = []) {
    const credits: Array<{ userId: string; amount: number; metadata: unknown }> = [];
    const economy = createEconomy({
      creditWallet: async (userId, _currency, amount, _reason, metadata) => void credits.push({ userId, amount, metadata }),
      userEntitlements: async () => entitlements,
    });
    return { economy, credits };
  }

  it('credits the winner once per match', async () => {
    const { economy, credits } = setup();
    await economy.rewardWinner(result, ['alice', 'bob']);
    await economy.rewardWinner(result, ['alice', 'bob']);
    expect(credits).toEqual([{ userId: 'alice', amount: 10, metadata: { sessionId: 's-1', round: 1 } }]);
  });

  it('pays each round of a rematch once (ADR 012)', async () => {
    const { economy, credits } = setup();
    await economy.rewardWinner(result, ['alice', 'bob']);
    await economy.rewardWinner({ ...result, round: 2 }, ['alice', 'bob']);
    await economy.rewardWinner({ ...result, round: 2 }, ['alice', 'bob']);
    expect(credits.map((c) => c.metadata)).toEqual([{ sessionId: 's-1', round: 1 }, { sessionId: 's-1', round: 2 }]);
  });

  it('pays nothing for a draw, or when progression had already counted the winner', async () => {
    const { economy, credits } = setup();
    await economy.rewardWinner({ ...result, winnerUserId: null }, ['alice', 'bob']);
    await economy.rewardWinner(result, ['bob']);
    expect(credits).toEqual([]);
  });

  it('refuses a skin the player does not own (403)', async () => {
    const { economy } = setup([{ userId: 'alice', sku: SKU, status: 'REVOKED' }]);
    const error = await economy.assertOwnsSkin('alice', SKU).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ statusCode: 403, code: 'skin_not_owned' });
  });
});
