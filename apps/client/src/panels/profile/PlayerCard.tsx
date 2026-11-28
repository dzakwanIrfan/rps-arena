import { useState } from 'react';
import type { Look } from '@rps-arena/shared/profile';
import type { AccountIdentity } from '../../ags/account';
import type { ProfileSummary } from '../../ags/profile';
import { PixelAvatar } from '../../components/game/PixelAvatar';
import { PlayerPod } from '../../components/game/PlayerPod';
import { ScreenIcon } from '../../components/pixel-art/icons';
import { Notice } from '../../components/ui/Notice';
import { PixelButton } from '../../components/ui/PixelButton';
import { PixelCard } from '../../components/ui/PixelCard';
import { ScoreRow } from '../../components/ui/ScoreRow';
import type { Load } from '../../state/load';
import { valueOf } from '../../state/load';
import { accountTypeText, linkedText } from '../account';

// The player's card (ADR 011): how other players see them, and the friend code that adds them. `look` is the look
// being edited, so the card previews a change before it is saved.
export function PlayerCard({
  userId,
  displayName,
  identity,
  profile,
  look,
}: {
  userId: string;
  displayName: string | null;
  identity: Load<AccountIdentity>;
  profile: Load<ProfileSummary>;
  look: Look;
}) {
  const [copied, setCopied] = useState<'idle' | 'code' | 'id' | 'failed'>('idle');
  const [preview, setPreview] = useState(false);
  const account = valueOf(identity);
  const summary = valueOf(profile);
  const name = account?.displayName ?? displayName ?? 'Player';
  const handle = account?.uniqueDisplayName && account.uniqueDisplayName !== name ? account.uniqueDisplayName : null;
  const code = summary?.publicId ?? null;

  const copy = async (text: string, what: 'code' | 'id') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied('failed');
    }
  };

  return (
    <PixelCard titleId="account-title" title="Account" icon={<ScreenIcon screen="account" />} className="player-card" data-player-card="">
      <div className="player-card__hero">
        <PixelAvatar icon={look.icon} bg={look.bg} scale={4} label={`Your avatar: ${look.icon} on ${look.bg}`} />
        <div className="player-card__who">
          <p className="player-card__name" data-role="profile-name">
            {name}
          </p>
          {handle ? <p className="player-card__handle">@{handle}</p> : null}
          <p className="player-card__meta">
            <span className="player-card__title" data-role="profile-title">
              {look.title}
            </span>
            {account?.country ? <span className="player-card__country">{account.country}</span> : null}
          </p>
        </div>
      </div>

      <div className="friend-code">
        <p className="friend-code__label" id="friend-code-label">
          Friend code
        </p>
        {code ? (
          <p className="friend-code__value" aria-labelledby="friend-code-label" data-friend-code={code}>
            {code}
          </p>
        ) : profile.kind === 'error' ? (
          <p className="status-line">Your friend code did not load. Open this screen again in a moment.</p>
        ) : (
          <p className="status-line">Loading your friend code…</p>
        )}
        <div className="px-actions">
          <PixelButton disabled={!code} onClick={() => code && void copy(code, 'code')}>
            Copy friend code
          </PixelButton>
          <PixelButton pressed={preview} onClick={() => setPreview((p) => !p)}>
            Preview as others see you
          </PixelButton>
        </div>
        {copied === 'code' ? <Notice>Friend code copied. A friend enters it on their Friends screen.</Notice> : null}
        {copied === 'id' ? <Notice>User ID copied.</Notice> : null}
        {copied === 'failed' ? <Notice tone="error">The browser blocked the clipboard. Select the code and copy it by hand.</Notice> : null}
      </div>

      {preview ? (
        <div className="player-card__preview" aria-label="Preview as others see you">
          <p className="status-line">This is your seat on an opponent's screen.</p>
          <PlayerPod side="them" name={name} chips={null} state="idle" label={look.title} spotlight={false} avatar={look} />
        </div>
      ) : null}

      <details className="player-card__details">
        <summary>Account details</summary>
        <dl className="score">
          <ScoreRow label="Display name" value={name} />
          <ScoreRow label="User ID" value={userId} />
          <ScoreRow label="Account type" value={accountTypeText(identity)} />
          <ScoreRow label="Linked sign-ins" value={linkedText(identity)} />
        </dl>
        <div className="px-actions">
          <PixelButton onClick={() => void copy(userId, 'id')}>Copy user ID</PixelButton>
        </div>
      </details>
    </PixelCard>
  );
}
