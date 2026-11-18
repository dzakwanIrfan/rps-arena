import { useEffect, useState } from 'react';
import { DEFAULT_SCREEN, screenFromHash, type ScreenId } from './screens';

// The current screen comes from the URL hash, so links are plain <a href="#store">, the back button works, and
// after a sign-in the player lands where the address bar points. No router library is needed for six screens.
export function useScreen(): ScreenId {
  const [screen, setScreen] = useState<ScreenId>(() => (typeof window === 'undefined' ? DEFAULT_SCREEN : screenFromHash(window.location.hash)));
  useEffect(() => {
    const onHashChange = () => setScreen(screenFromHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  return screen;
}

export function goToScreen(screen: ScreenId): void {
  window.location.hash = screen;
}
