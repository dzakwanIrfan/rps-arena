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

  useEffect(() => {
    if (path !== '/callback') return;
    void completeLogin(window.location.search).then(() => {
      // SECURITY: drop ?code=…&state=… from the address bar so the single-use code does not linger in history.
      window.history.replaceState(null, '', '/');
      setPath('/');
    });
  }, [path]);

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
