import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
// Self-hosted fonts (no request to a font CDN): display, UI labels, and text. Paths checked in node_modules.
import '@fontsource/press-start-2p/400.css';
import '@fontsource/silkscreen/400.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/pixel-art.css';
import './styles/shell.css';
import './styles.css';
import './styles/game.css';
import './styles/profile.css';
import './styles/stage.css';
import { installFavicon } from './components/pixel-art/favicon';
import { installDirector } from './audio/installDirector';
import { installStage } from './stage/installStage';
import { applyTheme, initialTheme } from './theme';

// Set the theme before the first paint so the page never flashes the wrong colours.
applyTheme(initialTheme(), { remember: false });
installFavicon();

const root = document.getElementById('root');
if (!root) throw new Error('index.html is missing the #root element');

const reactRoot = createRoot(root);

// Dev-only UI gallery at #__ui. The DEV branch and its dynamic import are removed from production builds.
if (import.meta.env.DEV && window.location.hash === '#__ui') {
  void import('./dev/Gallery').then(({ Gallery }) =>
    reactRoot.render(
      <StrictMode>
        <Gallery />
      </StrictMode>,
    ),
  );
} else {
  // ADR 014: game events make sound from here on (the gallery plays its sounds by hand).
  installDirector();
  // ADR 015: the 3D stage decision follows the sign-in (flat until a surface is rolled out or ?stage=3d asks).
  installStage();
  // AGS: StrictMode mounts effects twice in dev; the Phase 2 Lobby socket needs a cleanup or two connections open.
  reactRoot.render(
    <StrictMode>
      <App initialPath={window.location.pathname} />
    </StrictMode>,
  );
}
