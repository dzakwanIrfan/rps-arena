import { useSyncExternalStore } from 'react';

// The gameplay Debug Drawer (ADR 010): technical facts about the current match, hidden from players by default.
// Opened with Ctrl+Shift+D or ?debug=1; the choice lasts for this browser tab (sessionStorage).

const STORAGE_KEY = 'rps-debug';

export function debugFromUrl(search: string): boolean {
  const value = new URLSearchParams(search).get('debug');
  return value === '1' || value === 'true';
}

function initialOpen(): boolean {
  try {
    if (typeof location !== 'undefined' && debugFromUrl(location.search)) return true;
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

let open = initialOpen();
// The element that had focus when the drawer opened, so closing it puts focus back (R-32).
let opener: HTMLElement | null = null;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (next === open) return;
  open = next;
  try {
    sessionStorage.setItem(STORAGE_KEY, next ? '1' : '0');
  } catch {
    // Storage blocked (private window): the drawer still works for this page.
  }
  for (const listener of listeners) listener();
}

export function openDebug(): void {
  opener = typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null;
  set(true);
}

export function closeDebug(): void {
  set(false);
  const back = opener;
  opener = null;
  if (back?.isConnected) back.focus();
}

export function toggleDebug(): void {
  if (open) closeDebug();
  else openDebug();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const getOpen = () => open;

export const useDebugOpen = (): boolean => useSyncExternalStore(subscribe, getOpen, () => false);

export const isDebugShortcut = (e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'>): boolean =>
  e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'd';

let installed = false;

// VERIFY: Chrome lets a page take Ctrl+Shift+D (bookmark all tabs) with preventDefault; checked in the browser probe.
export function installDebugShortcut(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('keydown', (e) => {
    if (isDebugShortcut(e)) {
      e.preventDefault();
      toggleDebug();
    } else if (e.key === 'Escape' && open && !document.querySelector('dialog[open]')) {
      // An open PixelModal owns Escape first.
      closeDebug();
    }
  });
}
