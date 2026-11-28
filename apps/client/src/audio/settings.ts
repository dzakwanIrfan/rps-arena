// The player's sound settings (doc 04 section 3.5), kept in this browser like the theme. Storage can throw (private
// windows, blocked site data), so every read and write is guarded and a broken value falls back to the default.

export interface AudioSettings {
  v: 1;
  muted: boolean;
  // Fader levels, 0..1.
  music: number;
  effects: number;
}

export const AUDIO_STORAGE_KEY = 'rps:audio';
export const DEFAULT_SETTINGS: AudioSettings = { v: 1, muted: false, music: 0.5, effects: 0.8 };

const level = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, Math.round(value * 100) / 100)) : fallback;

export function parseSettings(raw: string | null): AudioSettings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return DEFAULT_SETTINGS;
    const v = value as Record<string, unknown>;
    return {
      v: 1,
      muted: typeof v.muted === 'boolean' ? v.muted : DEFAULT_SETTINGS.muted,
      music: level(v.music, DEFAULT_SETTINGS.music),
      effects: level(v.effects, DEFAULT_SETTINGS.effects),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadSettings(storage: SettingsStorage | undefined): AudioSettings {
  try {
    return parseSettings(storage?.getItem(AUDIO_STORAGE_KEY) ?? null);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(storage: SettingsStorage | undefined, settings: AudioSettings): void {
  try {
    storage?.setItem(AUDIO_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable: the settings last for this page view only.
  }
}

export const clampLevel = (value: number): number => level(value, 0);
