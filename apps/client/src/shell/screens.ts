// The six screens of the signed-in client, in navigation order. The id is also the URL hash (#arena, #friends, ...).
export const SCREENS = [
  { id: 'arena', label: 'Arena', group: 'play' },
  { id: 'friends', label: 'Friends', group: 'play' },
  { id: 'progress', label: 'Progress', group: 'play' },
  { id: 'store', label: 'Store', group: 'play' },
  { id: 'account', label: 'Account', group: 'you' },
  { id: 'log', label: 'Log', group: 'inspector' },
] as const;

export type ScreenId = (typeof SCREENS)[number]['id'];

export const DEFAULT_SCREEN: ScreenId = 'arena';

const IDS = new Set<string>(SCREENS.map((s) => s.id));

// "#store" -> "store"; anything unknown (including "", "#__ui", or a stale link) falls back to the Arena.
export function screenFromHash(hash: string): ScreenId {
  const id = hash.replace(/^#/, '');
  return IDS.has(id) ? (id as ScreenId) : DEFAULT_SCREEN;
}
