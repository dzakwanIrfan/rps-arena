import { useSyncExternalStore } from 'react';
import { getMatchStore, subscribeMatch, type MatchStoreState } from './match/matchStore';

export const useMatch = (): MatchStoreState => useSyncExternalStore(subscribeMatch, getMatchStore, getMatchStore);
