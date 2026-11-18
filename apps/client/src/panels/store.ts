import { RPS_WIN_REWARD } from '@rps-arena/shared/rules';
import { MOVES, type Move } from '@rps-arena/shared/types';
import type { SkinOffer } from '../ags/commerce';

export type StoreFilter = 'all' | Move | 'owned';

export const STORE_FILTERS: readonly { id: StoreFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'rock', label: 'Rock' },
  { id: 'paper', label: 'Paper' },
  { id: 'scissors', label: 'Scissors' },
  { id: 'owned', label: 'Owned' },
];

// Catalog titles end in " skin" ("Gold Rock skin"); on a card under a "Skins" heading the suffix is noise.
export const skinName = (offer: Pick<SkinOffer, 'name'>): string => offer.name.replace(/\s+skin$/i, '') || offer.name;

// The name of any skin SKU, also the opponent's: from the catalog when it is published, otherwise the SKU itself.
export function nameForSku(sku: string, offers: readonly SkinOffer[]): string {
  const offer = offers.find((o) => o.sku === sku);
  return offer ? skinName(offer) : sku;
}

// Cards in a stable order: rock, paper, scissors, then cheapest first within a move.
export function visibleOffers(offers: readonly SkinOffer[], filter: StoreFilter, owned: readonly string[]): SkinOffer[] {
  const shown = offers.filter((o) => (filter === 'all' ? true : filter === 'owned' ? owned.includes(o.sku) : o.move === filter));
  return shown.sort((a, b) => MOVES.indexOf(a.move) - MOVES.indexOf(b.move) || a.discountedPrice - b.discountedPrice);
}

// How far the player is from affording an item, in coins and in wins (one win pays RPS_WIN_REWARD), or null.
export function shortfall(price: number, balance: number): { coins: number; wins: number } | null {
  const coins = price - balance;
  return coins > 0 ? { coins, wins: Math.ceil(coins / RPS_WIN_REWARD) } : null;
}

export const shortfallText = (s: { coins: number; wins: number }): string =>
  `Need ${s.coins} more RPSC: about ${s.wins} ${s.wins === 1 ? 'win' : 'wins'}.`;

export const emptyText = (filter: StoreFilter): string => {
  if (filter === 'owned') return 'You own no skins yet. Win matches for RPSC, then buy one under All.';
  if (filter === 'all') return 'No skins are on sale yet. They appear once the store with the /skins category is published.';
  return `No ${filter} skins are on sale yet.`;
};
