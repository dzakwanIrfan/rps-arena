import { useEffect, useState } from 'react';
import { DISCORD_LINK_PATH, relayDiscordCallback } from './ags/account';
import { completeLogin } from './ags/auth';
import { AppShell } from './shell/AppShell';
import { TitleScreen } from './shell/TitleScreen';
import { useAuth } from './useAuth';

export function App({ initialPath }: { initialPath: string }) {
  if (initialPath === DISCORD_LINK_PATH) return <DiscordLinkRelay />;
  return <GameApp initialPath={initialPath} />;
}

function GameApp({ initialPath }: { initialPath: string }) {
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

// ADR 008: the Discord popup lands here. It passes the code to the Account screen that opened it and closes; it never
// signs in or talks to AGS itself.
function DiscordLinkRelay() {
  const [search] = useState(() => window.location.search);
  const [orphan, setOrphan] = useState(false);
  useEffect(() => {
    if (!relayDiscordCallback(search)) setOrphan(true);
  }, [search]);
  return (
    <main className="title">
      <div className="title__card px-card px-frame px-card--raised">
        <h1 className="title__dev-title">Discord link</h1>
        <p className="status-line" role="status">
          {orphan ? 'This window lost the RPS Arena tab that opened it. Close it and choose Link Discord on the Account screen again.' : 'Returning to RPS Arena…'}
        </p>
      </div>
    </main>
  );
}
