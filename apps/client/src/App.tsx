import { useEffect, useState } from 'react';
import { completeLogin } from './ags/auth';
import { AppShell } from './shell/AppShell';
import { TitleScreen } from './shell/TitleScreen';
import { useAuth } from './useAuth';

export function App({ initialPath }: { initialPath: string }) {
  const auth = useAuth();
  const [path, setPath] = useState(initialPath);
  // Captured once, on the first render, so StrictMode's second effect run still sees the original ?code&state.
  const [callbackQuery] = useState(() => (initialPath === '/callback' ? window.location.search : ''));

  useEffect(() => {
    if (path !== '/callback') return;
    // SECURITY: drop ?code=…&state=… from the address bar before the exchange starts, so the single-use code never
    // lingers in history, even when the exchange is slow or fails. Verified by `e2e-login.mjs --flow pkce-manual`.
    window.history.replaceState(null, '', '/');
    void completeLogin(callbackQuery).then(() => setPath('/'));
  }, [path, callbackQuery]);

  // Signed out, signing in, the /callback exchange, and auth errors all show the title screen; any other path
  // renders the same app, and an unknown #screen falls back to the Arena (shell/screens.ts).
  return auth.kind === 'signed-in' ? <AppShell /> : <TitleScreen auth={auth} />;
}
