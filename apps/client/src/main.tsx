import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import { applyTheme, initialTheme } from './theme';

// Set the theme before the first paint so the page never flashes the wrong colours.
applyTheme(initialTheme(), { remember: false });

const root = document.getElementById('root');
if (!root) throw new Error('index.html is missing the #root element');

// AGS: StrictMode mounts effects twice in dev; the Phase 2 Lobby socket needs a cleanup or two connections open.
createRoot(root).render(
  <StrictMode>
    <App initialPath={window.location.pathname} />
  </StrictMode>,
);
