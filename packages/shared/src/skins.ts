import { AGS_CONFIG } from './ags-config.js';
import type { Move } from './types.js';

export type SkinSku = keyof typeof AGS_CONFIG.skins;

// Every skin SKU, in catalog order. Also the JSON schema enum for a move's equippedSkin.
export const SKIN_SKUS = Object.keys(AGS_CONFIG.skins) as SkinSku[];

export const isSkinSku = (sku: string): boolean => Object.hasOwn(AGS_CONFIG.skins, sku);

// The move a skin repaints, or null for an unknown SKU.
export const skinMove = (sku: string): Move | null => (isSkinSku(sku) ? AGS_CONFIG.skins[sku as SkinSku] : null);

// One equipped skin per move; a missing move shows the default drawing.
export type Loadout = Partial<Record<Move, string>>;
