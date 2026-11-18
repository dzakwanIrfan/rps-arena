import { describe, expect, it } from 'vitest';
import type { SkinOffer } from '../ags/commerce';
import { nameForSku, shortfall, shortfallText, skinName, visibleOffers } from './store';

const offer = (sku: string, move: SkinOffer['move'], price: number, name = `${sku} skin`): SkinOffer => ({
  itemId: `id-${sku}`,
  sku,
  move,
  name,
  description: '',
  price,
  discountedPrice: price,
  currencyCode: 'RPSC',
});

const OFFERS = [
  offer('skin-scissors-crab', 'scissors', 80, 'Crab Claw skin'),
  offer('skin-rock-geode', 'rock', 80),
  offer('skin-rock-moss', 'rock', 30, 'Mossy Rock skin'),
  offer('skin-paper-map', 'paper', 30),
];

describe('store helpers', () => {
  it('drops the " skin" suffix from catalog titles', () => {
    expect(skinName({ name: 'Gold Rock skin' })).toBe('Gold Rock');
    expect(skinName({ name: 'Paper Plane' })).toBe('Paper Plane');
  });

  it('names an opponent skin from the catalog, or falls back to the SKU', () => {
    expect(nameForSku('skin-scissors-crab', OFFERS)).toBe('Crab Claw');
    expect(nameForSku('skin-paper-plane', OFFERS)).toBe('skin-paper-plane');
  });

  it('orders cards by move, then by price', () => {
    expect(visibleOffers(OFFERS, 'all', []).map((o) => o.sku)).toEqual(['skin-rock-moss', 'skin-rock-geode', 'skin-paper-map', 'skin-scissors-crab']);
  });

  it('filters by move and by ownership', () => {
    expect(visibleOffers(OFFERS, 'rock', []).map((o) => o.sku)).toEqual(['skin-rock-moss', 'skin-rock-geode']);
    expect(visibleOffers(OFFERS, 'owned', ['skin-paper-map']).map((o) => o.sku)).toEqual(['skin-paper-map']);
    expect(visibleOffers(OFFERS, 'owned', [])).toEqual([]);
  });

  it('says how many coins and wins are missing', () => {
    expect(shortfall(50, 50)).toBeNull();
    expect(shortfall(80, 0)).toEqual({ coins: 80, wins: 8 });
    expect(shortfallText({ coins: 5, wins: 1 })).toBe('Need 5 more RPSC: about 1 win.');
  });
});
