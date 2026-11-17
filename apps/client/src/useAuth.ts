import { useSyncExternalStore } from 'react';
import { getAuthState, subscribeAuth, type AuthState } from './ags/auth';

// The third argument serves server rendering (used by the render test); the browser uses the second.
export const useAuth = (): AuthState => useSyncExternalStore(subscribeAuth, getAuthState, getAuthState);
