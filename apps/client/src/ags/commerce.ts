import { EntitlementApi, ItemApi, OrderApi, WalletApi } from '@accelbyte/sdk-platform';
import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import { skinMove, type Loadout } from '@rps-arena/shared/skins';
import type { Move } from '@rps-arena/shared/types';
import { httpStatusOf } from './errors';
import { sdk } from './sdk';

export interface SkinOffer {
  itemId: string;
  sku: string;
  // The move this skin repaints (ags-config.ts); offers for SKUs the client cannot draw are left out.
  move: Move;
  name: string;
  description: string;
  price: number;
  discountedPrice: number;
  currencyCode: string;
}

// AGS: a player without a wallet for RPSC yet simply has 0 coins (404 is not an error).
export async function coinBalance(): Promise<number> {
  try {
    return (await WalletApi(sdk).getUserMeWallet_ByCurrencyCode(AGS_CONFIG.currencies.coin)).data.balance;
  } catch (err) {
    if (httpStatusOf(err) === 404) return 0;
    throw err;
  }
}

// AGS: only the published store is visible to players; a draft item answers 404 here.
// No region is sent, so both this lookup and the order use the store's default region and agree on the price.
export async function skinOffer(): Promise<SkinOffer | null> {
  try {
    const { data } = await ItemApi(sdk).getItemsBySku({ sku: AGS_CONFIG.itemSkus.skinRockGold });
    const coins = (data.regionData ?? []).find((p) => p.currencyCode === AGS_CONFIG.currencies.coin);
    if (!coins) return null;
    const price = coins.price ?? 0;
    return {
      itemId: data.itemId,
      sku: AGS_CONFIG.itemSkus.skinRockGold,
      move: 'rock',
      name: data.name,
      description: data.description ?? '',
      price,
      discountedPrice: coins.discountedPrice ?? price,
      currencyCode: coins.currencyCode,
    };
  } catch (err) {
    if (httpStatusOf(err) === 404) return null;
    throw err;
  }
}

// AGS: the whole /skins category of the published store in one call (ADR 006). Only items priced in RPSC and known
// to ags-config.ts are offered: the client draws each skin, so an SKU it cannot draw would be a dead card.
export async function skinOffers(): Promise<SkinOffer[]> {
  const { data } = await ItemApi(sdk).getItemsByCriteria({ categoryPath: '/skins', itemType: 'INGAMEITEM', language: 'en', limit: 50 });
  const offers: SkinOffer[] = [];
  for (const item of data.data ?? []) {
    const move = item.sku ? skinMove(item.sku) : null;
    const coins = (item.regionData ?? []).find((p) => p.currencyCode === AGS_CONFIG.currencies.coin);
    if (!item.sku || !move || !coins) continue;
    const price = coins.price ?? 0;
    offers.push({
      itemId: item.itemId,
      sku: item.sku,
      move,
      name: item.title || item.name,
      description: item.description ?? '',
      price,
      discountedPrice: coins.discountedPrice ?? price,
      currencyCode: coins.currencyCode,
    });
  }
  return offers;
}

// AGS: the order repeats the catalog price; Platform rejects an order whose price does not match its own catalog,
// so the client can name the item but never set what it costs. Fulfillment then grants the entitlement.
export async function buySkin(userId: string, offer: SkinOffer): Promise<void> {
  await OrderApi(sdk).createOrder_ByUserId(userId, {
    itemId: offer.itemId,
    quantity: 1,
    price: offer.price,
    discountedPrice: offer.discountedPrice,
    currencyCode: offer.currencyCode,
  });
}

// SKUs of the player's ACTIVE entitlements (the public endpoint has no activeOnly filter, so it is applied here): what the UI may offer to equip. The backend re-checks on every move.
export async function ownedSkus(userId: string): Promise<string[]> {
  const { data } = await EntitlementApi(sdk).getEntitlements_ByUserId(userId, { limit: 100 });
  return (data.data ?? []).filter((e) => e.status === 'ACTIVE' && e.sku).map((e) => e.sku as string);
}

let loadout: Loadout = {};

// The skin sent with a move, one per move (ADR 006); set from the player's rps-settings record. The referee checks
// that the skin belongs to that move and that the player owns it.
export const equippedSkinFor = (move: Move): string | null => loadout[move] ?? null;
export const rememberLoadout = (next: Loadout): void => {
  loadout = { ...next };
};
