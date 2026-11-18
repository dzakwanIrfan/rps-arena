import { skinMove, type SkinSku } from '@rps-arena/shared/skins';
import type { Move } from '@rps-arena/shared/types';
import type { Sprite } from './sprite';
import { CLAW, GEODE, PLANE } from './sprites';

export interface SkinArt {
  // The palette class in styles/pixel-art.css.
  className: string;
  // A drawing of its own; without one the move's default drawing is repainted.
  sprite?: Sprite;
}

// How each skin is drawn (ADR 006). Names and prices come from the Platform catalog; the move comes from ags-config.ts.
export const SKIN_ART: Record<SkinSku, SkinArt> = {
  'skin-rock-gold': { className: 'px-skin-gold' },
  'skin-rock-moss': { className: 'px-skin-moss' },
  'skin-rock-geode': { className: 'px-skin-geode', sprite: GEODE },
  'skin-paper-map': { className: 'px-skin-map' },
  'skin-paper-leaf': { className: 'px-skin-leaf' },
  'skin-paper-plane': { className: 'px-skin-plane', sprite: PLANE },
  'skin-scissors-garden': { className: 'px-skin-garden' },
  'skin-scissors-gold': { className: 'px-skin-gold-scissors' },
  'skin-scissors-crab': { className: 'px-skin-crab', sprite: CLAW },
};

// The art for a skin on a given move, or null when the skin is unknown or belongs to another move.
export function skinArtFor(move: Move, sku: string | null | undefined): SkinArt | null {
  if (!sku || skinMove(sku) !== move) return null;
  return SKIN_ART[sku as SkinSku] ?? null;
}

// "palette swap" or "new sprite": shown on store cards, so the player knows what changes.
export const skinKind = (sku: string): string => (SKIN_ART[sku as SkinSku]?.sprite ? 'new sprite' : 'palette swap');
