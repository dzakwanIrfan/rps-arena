import { useSyncExternalStore } from 'react';
import { getLobbyState, subscribeLobby, type LobbyState } from './ags/lobby';

export const useLobby = (): LobbyState => useSyncExternalStore(subscribeLobby, getLobbyState, getLobbyState);
