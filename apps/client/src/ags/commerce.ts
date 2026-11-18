import { EntitlementApi, ItemApi, OrderApi, WalletApi } from '@accelbyte/sdk-platform';
import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import { httpStatusOf } from './errors';
import { sdk } from './sdk';

export interface SkinOffer {
  itemId: string;
  sku: string;
  name: string;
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
      name: data.name,
      price,
      discountedPrice: coins.discountedPrice ?? price,
      currencyCode: coins.currencyCode,
    };
  } catch (err) {
    if (httpStatusOf(err) === 404) return null;
    throw err;
  }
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

let equipped: string | null = null;

// The skin sent with each move; set from the player's rps-settings record.
export const equippedSkin = (): string | null => equipped;
export const rememberEquippedSkin = (sku: string | null): void => {
  equipped = sku;
};
