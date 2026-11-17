import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

const root = document.getElementById('root');
if (!root) throw new Error('index.html is missing the #root element');

// AGS: StrictMode mounts effects twice in dev; the Phase 2 Lobby socket needs a cleanup or two connections open.
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
