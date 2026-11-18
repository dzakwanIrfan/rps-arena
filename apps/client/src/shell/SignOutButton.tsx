import { useState } from 'react';
import { logout } from '../ags/auth';
import { PixelButton } from '../components/ui/PixelButton';
import { PixelModal } from '../components/ui/PixelModal';
import { cancelQuickMatch, getMatchStore, leaveDuel } from '../match/matchStore';
import { useMatch } from '../useMatch';

// AGS: leave the queue or the game session while the token still works, then revoke it. Without this, a signed-out
// player's ticket stayed in the pool and could pull an opponent into an empty session (UX-21, S-5).
async function signOutCleanly(): Promise<void> {
  const { match } = getMatchStore();
  if (match.phase === 'queueing') await cancelQuickMatch();
  else if (match.phase !== 'idle') await leaveDuel();
  await logout();
}

export function SignOutButton() {
  const { match } = useMatch();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const inPlay = match.phase === 'queueing' || match.phase === 'matched' || match.phase === 'in_session';

  const signOut = async () => {
    setBusy(true);
    await signOutCleanly();
  };

  return (
    <>
      <PixelButton disabled={busy} onClick={() => (inPlay ? setConfirming(true) : void signOut())}>
        Sign out
      </PixelButton>
      <PixelModal
        open={confirming}
        title={match.phase === 'queueing' ? 'Leave the queue and sign out?' : 'Leave the match and sign out?'}
        onClose={() => setConfirming(false)}
        actions={
          <>
            <PixelButton onClick={() => setConfirming(false)}>Stay signed in</PixelButton>
            <PixelButton variant="primary" disabled={busy} onClick={() => void signOut()}>
              Leave and sign out
            </PixelButton>
          </>
        }
      >
        <p>
          {match.phase === 'queueing'
            ? 'Your matchmaking ticket is canceled first, so nobody gets matched with an empty seat.'
            : 'You leave the game session first. A match that is not finished counts for nobody.'}
        </p>
      </PixelModal>
    </>
  );
}
