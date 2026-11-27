import type { ReactNode } from 'react';
import { PixelButton } from '../ui/PixelButton';

// The gameplay Debug Drawer (ADR 010). Always mounted: when closed it is `hidden`, so players and screen readers do
// not meet it, while the E2E scripts can still read its score rows through textContent. It sits after the action
// bar, never over it.
export function DebugDrawer({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <aside className="debug-drawer px-frame" aria-labelledby="debug-drawer-title" data-debug-open={open ? 'true' : 'false'} hidden={!open}>
      <div className="debug-drawer__head">
        <h3 id="debug-drawer-title" className="debug-drawer__title">
          Debug
        </h3>
        <PixelButton onClick={onClose}>Close debug</PixelButton>
      </div>
      <p className="status-line debug-drawer__note">Ctrl+Shift+D toggles this panel. Escape closes it.</p>
      {children}
    </aside>
  );
}
