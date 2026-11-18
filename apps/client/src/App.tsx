import { useEffect, useState } from 'react';
import { completeLogin } from './ags/auth';
import { AccountPanel } from './panels/AccountPanel';
import { LogPanel } from './panels/LogPanel';
import { MatchPanel } from './panels/MatchPanel';
import { ProgressPanel } from './panels/ProgressPanel';
import { StorePanel } from './panels/StorePanel';
import { SocialPanel } from './panels/SocialPanel';
import { applyTheme, type Theme } from './theme';
import { useAuth } from './useAuth';

export function App({ initialPath }: { initialPath: string }) {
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

  return (
    <>
      <header className="app-header">
        <h1>RPS Arena</h1>
        <div className="header-tools">
          <AccountBadge />
          <ThemeToggle />
        </div>
      </header>
      <main className="app-main layout-two">
        <div className="column">
          <MatchPanel />
          <SocialPanel />
        </div>
        <div className="column">
          <AccountPanel />
          <ProgressPanel />
          <StorePanel />
        </div>
        <LogPanel />
      </main>
    </>
  );
}

function AccountBadge() {
  const auth = useAuth();
  let text = 'Signed out';
  if (auth.kind === 'signed-in') text = `Signed in as ${auth.session.displayName ?? auth.session.userId}`;
  if (auth.kind === 'signing-in') text = 'Signing in…';
  return <p className="status-line">{text}</p>;
}

function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() =>
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  );
  const toggle = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    applyTheme(next, { remember: true });
    setTheme(next);
  };
  return (
    <button type="button" className="btn" aria-pressed={theme === 'dark'} onClick={toggle}>
      Dark theme: {theme === 'dark' ? 'on' : 'off'}
    </button>
  );
}
