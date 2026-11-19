import { useSyncExternalStore } from 'react';
import { AGS_CONFIG } from '@rps-arena/shared/ags-config';

// Where Quick Match sends this player (ADR 007): the local backend referee (default) or an AMS dedicated server.
// A per-browser developer setting on the Log screen; storage can throw in private windows, so it is optional.
export type MatchServer = 'backend' | 'ams';

const STORAGE_KEY = 'rps:match-server';
const listeners = new Set<() => void>();

function read(): MatchServer {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'ams' ? 'ams' : 'backend';
  } catch {
    return 'backend';
  }
}

let current: MatchServer = typeof window === 'undefined' ? 'backend' : read();

export const getMatchServer = (): MatchServer => current;

export function setMatchServer(next: MatchServer): void {
  current = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // storage unavailable: the choice lasts for this page view only
  }
  for (const listener of listeners) listener();
}

export const useMatchServer = (): MatchServer =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getMatchServer,
    () => 'backend',
  );

// The Matchmaking pool for the chosen server: rps-quick-ams leads to the rps-duel-ams template.
export const matchPoolFor = (server: MatchServer): string => (server === 'ams' ? AGS_CONFIG.matchmaking.poolAms : AGS_CONFIG.matchmaking.pool);
