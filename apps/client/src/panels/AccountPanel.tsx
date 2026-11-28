import { useEffect, useRef, useState } from 'react';
import { defaultLook, type Look } from '@rps-arena/shared/profile';
import { savePrivateSettings } from '../ags/profile';
import { PixelCard } from '../components/ui/PixelCard';
import { SignOutButton } from '../shell/SignOutButton';
import { MuteToggle, SoundSettings } from '../shell/SoundControl';
import { ThemeToggle } from '../shell/ThemeToggle';
import { valueOf } from '../state/load';
import { usePlayer } from '../state/player';
import { useIdentity } from '../state/identity';
import { applyTheme } from '../theme';
import { useAuth } from '../useAuth';
import { AccountLinking } from './AccountLinking';
import { IdentityEditor } from './profile/IdentityEditor';
import { LookEditor } from './profile/LookEditor';
import { PlayerCard } from './profile/PlayerCard';
import { SecurityEditor } from './profile/SecurityEditor';
import { StageSettingsCard } from './StageSettingsCard';

// The player's profile (ADR 011): the card others see, the look, and the account. The card previews the look being
// edited, so a change shows before it is saved. Token and backend diagnostics live on the Log screen (UX-22).
export function AccountPanel() {
  const auth = useAuth();
  const identity = useIdentity();
  const { profile } = usePlayer();
  const summary = valueOf(profile);
  const userId = auth.kind === 'signed-in' ? auth.session.userId : '';
  const saved = summary?.look ?? defaultLook(userId);
  const [draft, setDraft] = useState<Look | null>(null);
  const [themeKey, setThemeKey] = useState(0);
  const themeSynced = useRef<string | null>(null);

  // The theme saved in the private profile follows the player to another device: applied once per sign-in.
  useEffect(() => {
    const theme = summary?.settings?.theme;
    if (!userId || themeSynced.current === userId || !summary) return;
    themeSynced.current = userId;
    if ((theme === 'light' || theme === 'dark') && document.documentElement.dataset.theme !== theme) {
      applyTheme(theme, { remember: true });
      setThemeKey((k) => k + 1);
    }
  }, [summary, userId]);

  // A save or a sign-in elsewhere replaces the stored look: drop a draft that now matches it.
  useEffect(() => {
    if (draft && draft.icon === saved.icon && draft.bg === saved.bg && draft.title === saved.title) setDraft(null);
  }, [draft, saved.icon, saved.bg, saved.title]);

  if (auth.kind !== 'signed-in') return null;
  const look = draft ?? saved;

  return (
    <>
      <PlayerCard userId={userId} displayName={auth.session.displayName} identity={identity} profile={profile} look={look} />

      {summary ? (
        <LookEditor userId={userId} saved={saved} draft={look} onDraft={setDraft} />
      ) : (
        <PixelCard titleId="look-title" title="Look" level={3}>
          <p className="status-line">{profile.kind === 'error' ? `${profile.message} Open this screen again to retry.` : 'Loading your look…'}</p>
        </PixelCard>
      )}

      <IdentityEditor userId={userId} />

      <SecurityEditor />

      <AccountLinking />

      <PixelCard titleId="settings-title" title="Settings" level={3}>
        <p className="status-line">Parchment is the light theme, Slate the dark one. Your choice is saved to your profile and follows you to other devices.</p>
        <div className="px-actions">
          <ThemeToggle key={themeKey} onChange={(theme) => void savePrivateSettings({ theme }).catch(() => undefined)} />
        </div>
      </PixelCard>

      <PixelCard titleId="sound-title" title="Sound" level={3}>
        <p className="status-line">Every sound is made in your browser, so nothing is downloaded. These levels stay in this browser.</p>
        <div className="px-actions">
          <MuteToggle />
        </div>
        <SoundSettings idPrefix="account" />
      </PixelCard>

      <StageSettingsCard />

      <PixelCard titleId="session-title" title="Session" level={3}>
        <p className="status-line">Signing out leaves any queue or duel first, then revokes your tokens. Reloading the page also signs you out.</p>
        <div className="px-actions">
          <SignOutButton />
        </div>
      </PixelCard>
    </>
  );
}
