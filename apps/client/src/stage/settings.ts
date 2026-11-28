import type { SettingsStorage } from '../audio/settings';

// ADR 015, docs/threejs-immersion/02 section 4.3: the player's stage settings, kept in this browser like the sound
// settings. Storage can throw (private windows, blocked site data), so every read and write is guarded and a broken
// value falls back to the default.

export interface StageSettings {
  v: 1;
  // "3D stage": off means the table always stays flat.
  enabled: boolean;
  // "Calm stage": the camera and the room stay still between moves.
  calm: boolean;
}

export const STAGE_STORAGE_KEY = 'rps:stage';
export const DEFAULT_STAGE_SETTINGS: StageSettings = { v: 1, enabled: true, calm: false };

export function parseStageSettings(raw: string | null): StageSettings {
  if (!raw) return DEFAULT_STAGE_SETTINGS;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return DEFAULT_STAGE_SETTINGS;
    const v = value as Record<string, unknown>;
    return {
      v: 1,
      enabled: typeof v.enabled === 'boolean' ? v.enabled : DEFAULT_STAGE_SETTINGS.enabled,
      calm: typeof v.calm === 'boolean' ? v.calm : DEFAULT_STAGE_SETTINGS.calm,
    };
  } catch {
    return DEFAULT_STAGE_SETTINGS;
  }
}

export function loadStageSettings(storage: SettingsStorage | undefined): StageSettings {
  try {
    return parseStageSettings(storage?.getItem(STAGE_STORAGE_KEY) ?? null);
  } catch {
    return DEFAULT_STAGE_SETTINGS;
  }
}

export function saveStageSettings(storage: SettingsStorage | undefined, settings: StageSettings): void {
  try {
    storage?.setItem(STAGE_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable: the settings last for this page view only.
  }
}
