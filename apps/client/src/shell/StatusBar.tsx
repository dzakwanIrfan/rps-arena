import type { Connection } from '../ags/lobby';
import { CoinIcon, ConnectionIcon, Logo, ScreenIcon } from '../components/pixel-art/icons';
import { PixelBadge } from '../components/ui/PixelBadge';
import { formatDuration, useNow } from '../lib/time';
import type { MatchState } from '../match/matchMachine';
import { usePlayer } from '../state/player';
import { PixelAvatar } from '../components/game/PixelAvatar';
import { useAuth } from '../useAuth';
import { useLobby } from '../useLobby';
import { currentRematch } from '../match/matchStore';
import { useMatch } from '../useMatch';
import type { ScreenId } from './screens';
import { SoundControl } from './SoundControl';

const lobbyLabel = (c: Connection): string =>
  c.kind === 'connected' ? 'Online' : c.kind === 'connecting' ? 'Connecting' : c.kind === 'reconnecting' ? `Reconnecting (${c.attempt})` : 'Offline';

// rematchOffer (ADR 012): the opponent asked for a rematch, worth a look from any screen.
function matchLabel(match: MatchState, now: number, rematchOffer = false): string | null {
  switch (match.phase) {
    case 'queueing':
      return `Queue ${formatDuration((now - match.since) / 1000)}`;
    case 'matched':
      return 'Match found';
    case 'in_session':
      return 'In a duel';
    case 'resolved':
      return rematchOffer ? 'Rematch offer' : 'Result';
    default:
      return null;
  }
}

// AGS state at a glance on every screen: the Lobby connection (which gates matchmaking, UX-19), the match, and the
// wallet. Compact on phones (icons and numbers; the words stay for screen readers), at most 56 px tall (UX-23).
export function StatusBar({ screen }: { screen: ScreenId }) {
  const auth = useAuth();
  const { connection } = useLobby();
  const store = useMatch();
  const { match } = store;
  const { wallet, profile } = usePlayer();
  // ADR 011: the player's own avatar on the chip that opens the Account screen.
  const look = profile.kind === 'ready' ? profile.value.look : null;
  const now = useNow(match.phase === 'queueing' ? 1_000 : null);
  const name = auth.kind === 'signed-in' ? (auth.session.displayName ?? 'player') : '';
  const matchText = matchLabel(match, now, currentRematch(store).kind === 'incoming');
  const coins = wallet.kind === 'ready' ? String(wallet.value) : wallet.kind === 'loading' ? '…' : '?';

  return (
    <header className="statusbar">
      <h1 className="statusbar__brand">
        <Logo variant="emblem" />
        <span className="statusbar__logo-bar">
          <Logo variant="bar" />
        </span>
        <span className="sr-only">RPS Arena</span>
      </h1>

      <div className="statusbar__group">
        <PixelBadge icon={<ConnectionIcon kind={connection.kind} />} data-lobby={connection.kind}>
          <span className="sr-only">Lobby: </span>
          <span className="statusbar__narrow-hide">{lobbyLabel(connection)}</span>
        </PixelBadge>
        {matchText && screen !== 'arena' ? (
          <a className="px-badge px-badge--info statusbar__link" href="#arena">
            {matchText}
          </a>
        ) : null}
      </div>

      <div className="statusbar__group statusbar__end">
        <a className="px-badge px-badge--coin statusbar__link" href="#store">
          <span className="px-badge__icon" aria-hidden="true">
            <CoinIcon />
          </span>
          {coins}
          <span className="statusbar__narrow-hide"> RPSC</span>
        </a>
        <SoundControl />
        <a className="px-btn px-frame px-btn--secondary statusbar__log" href="#log">
          Log
        </a>
        <a className="statusbar__player statusbar__link" href="#account">
          <span aria-hidden="true">{look ? <PixelAvatar icon={look.icon} bg={look.bg} scale={1} /> : <ScreenIcon screen="account" />}</span>
          <span className="sr-only">Signed in as </span>
          <span className="statusbar__narrow-hide">{name}</span>
        </a>
      </div>
    </header>
  );
}
