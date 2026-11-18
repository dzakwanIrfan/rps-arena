import { useEffect, useRef, type ReactNode } from 'react';
import { AccountPanel } from '../panels/AccountPanel';
import { LogPanel } from '../panels/LogPanel';
import { MatchPanel } from '../panels/MatchPanel';
import { ProgressPanel } from '../panels/ProgressPanel';
import { SocialPanel } from '../panels/SocialPanel';
import { StorePanel } from '../panels/StorePanel';
import { InviteTray } from './InviteTray';
import { LobbyNotice } from './LobbyNotice';
import { NavBar } from './NavBar';
import { SCREENS, type ScreenId } from './screens';
import { StatusBar } from './StatusBar';
import { useScreen } from './useScreen';

const CONTENT: Record<ScreenId, ReactNode> = {
  arena: <MatchPanel />,
  friends: <SocialPanel />,
  progress: <ProgressPanel />,
  store: <StorePanel />,
  account: <AccountPanel />,
  log: <LogPanel />,
};

const focusScreenHeading = (screen: ScreenId) => document.querySelector<HTMLElement>(`[data-screen="${screen}"] h2`)?.focus();

// The signed-in client. Every screen stays mounted and the inactive ones are hidden: form input and log scroll
// survive a screen switch, data keeps loading, and the E2E scripts can still read every score row.
export function AppShell() {
  const screen = useScreen();
  const first = useRef(true);

  // After a navigation, move focus to the new screen's heading so keyboard and screen-reader users start there.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    focusScreenHeading(screen);
  }, [screen]);

  return (
    <div className="shell">
      <button type="button" className="skip-link" onClick={() => focusScreenHeading(screen)}>
        Skip to the screen
      </button>
      <StatusBar screen={screen} />
      <div className="shell__body">
        <NavBar screen={screen} />
        <main className="shell__main">
          <InviteTray />
          <LobbyNotice />
          {SCREENS.map((s) => (
            <div key={s.id} className="screen" data-screen={s.id} hidden={s.id !== screen}>
              {CONTENT[s.id]}
            </div>
          ))}
        </main>
      </div>
    </div>
  );
}
