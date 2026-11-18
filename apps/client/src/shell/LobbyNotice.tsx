import { useState } from 'react';
import { Notice } from '../components/ui/Notice';
import { useLobby } from '../useLobby';

// Lobby errors on every screen, dismissible. ags/lobby.ts keeps one error string and is not changed here, so the
// dismissal is remembered per message: a new, different error shows again (UX-11).
export function LobbyNotice() {
  const { error, connection } = useLobby();
  const [dismissed, setDismissed] = useState<string | null>(null);
  if (!error || error === dismissed) return null;
  return (
    <Notice
      tone="error"
      onDismiss={() => setDismissed(error)}
      action={connection.kind !== 'connected' ? <span className="status-line">Retrying automatically.</span> : undefined}
    >
      {error}
    </Notice>
  );
}
