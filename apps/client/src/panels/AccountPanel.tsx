import { useState } from 'react';
import { ScreenIcon } from '../components/pixel-art/icons';
import { Notice } from '../components/ui/Notice';
import { PixelButton } from '../components/ui/PixelButton';
import { PixelCard } from '../components/ui/PixelCard';
import { ScoreRow } from '../components/ui/ScoreRow';
import { SignOutButton } from '../shell/SignOutButton';
import { ThemeToggle } from '../shell/ThemeToggle';
import { useIdentity } from '../state/identity';
import { useAuth } from '../useAuth';
import { accountTypeText, linkedText } from './account';
import { AccountLinking } from './AccountLinking';

// The player's own card: who they are, the ID a friend needs (with a copy button, UX-17), the theme, and sign out
// on its own (UX-21). Token and backend diagnostics live on the Log screen (UX-22).
export function AccountPanel() {
  const auth = useAuth();
  const identity = useIdentity();
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');
  if (auth.kind !== 'signed-in') return null;
  const { userId, displayName } = auth.session;

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(userId);
      setCopy('copied');
    } catch {
      setCopy('failed');
    }
  };

  return (
    <>
      <PixelCard titleId="account-title" title="Account" icon={<ScreenIcon screen="account" />}>
        <dl className="score">
          <ScoreRow label="Display name" value={displayName ?? 'not loaded'} />
          <ScoreRow label="User ID" value={userId} />
          <ScoreRow label="Account type" value={accountTypeText(identity)} />
          <ScoreRow label="Linked sign-ins" value={linkedText(identity)} />
        </dl>
        <div className="px-actions">
          <PixelButton onClick={() => void copyId()}>Copy user ID</PixelButton>
        </div>
        {copy === 'copied' ? <Notice>User ID copied. A friend pastes it on their Friends screen.</Notice> : null}
        {copy === 'failed' ? <Notice tone="error">The browser blocked the clipboard. Select the ID above and copy it by hand.</Notice> : null}
        {copy === 'idle' ? <p className="status-line">Friends add you with this ID on their Friends screen.</p> : null}
      </PixelCard>

      <AccountLinking />

      <PixelCard titleId="settings-title" title="Settings" level={3}>
        <p className="status-line">Parchment is the light theme, Slate the dark one. Without a choice, your system setting decides.</p>
        <div className="px-actions">
          <ThemeToggle />
        </div>
      </PixelCard>

      <PixelCard titleId="session-title" title="Session" level={3}>
        <p className="status-line">Signing out leaves any queue or duel first, then revokes your tokens. Reloading the page also signs you out.</p>
        <div className="px-actions">
          <SignOutButton />
        </div>
      </PixelCard>
    </>
  );
}
