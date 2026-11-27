import type { MeResponse } from '@rps-arena/shared/types';
import { useState } from 'react';
import { refreshNow } from '../ags/auth';
import { describeError } from '../ags/errors';
import { setActivity, simulateConnectionDrop, type Activity, type Connection, type LogEntry } from '../ags/lobby';
import { fetchMe } from '../api';
import { ScreenIcon } from '../components/pixel-art/icons';
import { Notice } from '../components/ui/Notice';
import { PixelButton } from '../components/ui/PixelButton';
import { PixelCard } from '../components/ui/PixelCard';
import { ScoreRow } from '../components/ui/ScoreRow';
import { formatDuration, useNow } from '../lib/time';
import type { Referee } from '../match/referee';
import { reloadIdentity, useIdentity } from '../state/identity';
import { setMatchServer, useMatchServer } from '../state/matchServer';
import type { Load } from '../state/load';
import { usePlayer } from '../state/player';
import { useAuth } from '../useAuth';
import { useLobby } from '../useLobby';
import { useMatch } from '../useMatch';
import { accountTypeText } from './account';

// The Inspector: what the client and AGS exchange, for learning and debugging (docs/study-guide.md). Players never
// need it, so the technical rows that used to crowd Account and Friends live here (UX-01, UX-16, UX-22, UX-29).
// The score-row labels are a contract with the E2E scripts.
export function LogPanel() {
  return (
    <>
      <PixelCard titleId="log-title" title="Log" icon={<ScreenIcon screen="log" />}>
        <p className="status-line">What the client and AGS exchange: tokens, the backend check, presence, and every Lobby frame. Token fields are redacted.</p>
      </PixelCard>
      <Diagnostics />
      <IdentityCard />
      <MatchServerCard />
      <PresenceSimulator />
      <LobbyFrames />
    </>
  );
}

function connectionText(connection: Connection): string {
  switch (connection.kind) {
    case 'connected':
      return 'connected';
    case 'connecting':
      return 'connecting…';
    case 'reconnecting':
      return `reconnecting (attempt ${connection.attempt})`;
    default:
      return 'offline';
  }
}

function Diagnostics() {
  const auth = useAuth();
  const { connection } = useLobby();
  const { profile } = usePlayer();
  const now = useNow(1_000);
  const [me, setMe] = useState<Load<MeResponse> | { kind: 'idle' }>({ kind: 'idle' });
  const [refreshing, setRefreshing] = useState(false);
  if (auth.kind !== 'signed-in') return null;
  const session = auth.session;

  const askBackend = async () => {
    setMe({ kind: 'loading' });
    try {
      setMe({ kind: 'ready', value: await fetchMe() });
    } catch (err) {
      setMe({ kind: 'error', message: describeError(err, 'The backend check') });
    }
  };

  let meText = 'not checked yet';
  if (me.kind === 'loading') meText = 'checking…';
  if (me.kind === 'error') meText = 'failed, see below';
  if (me.kind === 'ready') meText = me.value.userId === session.userId ? 'verified, same userId as the token' : `verified, but userId ${me.value.userId} differs`;

  let profileText = 'loading…';
  if (profile.kind === 'error') profileText = 'failed, see below';
  if (profile.kind === 'ready') profileText = `${profile.value.created ? 'created now' : 'loaded'} (${profile.value.language ?? 'no language'})`;

  return (
    <PixelCard titleId="diag-title" title="Session diagnostics" level={3}>
      <dl className="score">
        <ScoreRow label="Lobby" value={connectionText(connection)} />
        <ScoreRow label="Token expires in" value={formatDuration((session.expiresAtMs - now) / 1000)} />
        <ScoreRow label="Token refreshes" value={String(session.refreshCount)} />
        <ScoreRow label="Basic profile" value={profileText} />
        <ScoreRow label="Backend /me" value={meText} />
      </dl>
      {profile.kind === 'error' ? <Notice tone="error" live={false}>{profile.message}</Notice> : null}
      {me.kind === 'error' ? <Notice tone="error">{me.message}</Notice> : null}
      <div className="px-actions">
        <PixelButton
          disabled={refreshing}
          onClick={async () => {
            setRefreshing(true);
            await refreshNow();
            setRefreshing(false);
          }}
        >
          Refresh token now
        </PixelButton>
        <PixelButton disabled={me.kind === 'loading'} onClick={() => void askBackend()}>
          Ask the backend who I am
        </PixelButton>
      </div>
    </PixelCard>
  );
}

// ADR 008: the two user IDs one AccelByte account has. Developer detail, so it lives here and not on Account (§8).
function IdentityCard() {
  const identity = useIdentity();
  const value = identity.kind === 'ready' ? identity.value : null;
  const placeholder = identity.kind === 'error' ? 'not loaded' : 'loading…';
  return (
    <PixelCard titleId="identity-title" title="Identity" level={3}>
      <p className="status-line">
        The game user ID is the token&apos;s sub: the backend keys stats, wallet, and Cloud Save by it. The publisher user ID sits above it and is shared by
        every game this account plays.
      </p>
      <dl className="score">
        <ScoreRow label="Game user ID" value={value ? value.gameUserId : placeholder} />
        <ScoreRow label="Game namespace" value={value ? value.gameNamespace : placeholder} />
        <ScoreRow label="Publisher user ID" value={value ? (value.publisher?.userId ?? 'none') : placeholder} />
        <ScoreRow label="Publisher namespace" value={value ? (value.publisher?.namespace ?? 'none') : placeholder} />
        <ScoreRow label="Account type" value={accountTypeText(identity)} />
      </dl>
      {identity.kind === 'error' ? (
        <Notice tone="error" live={false} action={<PixelButton onClick={() => void reloadIdentity()}>Load again</PixelButton>}>
          {identity.message}
        </Notice>
      ) : null}
    </PixelCard>
  );
}

const ACTIVITIES: Activity[] = ['menu', 'queue', 'match'];

function refereeText(referee: Referee, inDuel: boolean): string {
  if (!inDuel) return 'no duel';
  switch (referee.kind) {
    case 'backend':
      return 'local backend';
    case 'server':
      return `AMS server ${referee.baseUrl.replace('http://', '')}`;
    case 'waiting':
      return `AMS server ${referee.status ? referee.status.toLowerCase() : 'not requested yet'}`;
    case 'table':
      return 'Extend Service Extension rps-liars-table';
    default:
      return `AMS server failed (${referee.status})`;
  }
}

// ADR 007: which referee Quick Match uses. Off is the local backend (rps-quick, rps-duel); on is rps-quick-ams,
// whose rps-duel-ams sessions claim a dedicated server from the AMS fleet. Private Duels always use the backend.
function MatchServerCard() {
  const server = useMatchServer();
  const { match, referee } = useMatch();
  const inDuel = match.phase === 'in_session' || match.phase === 'resolved';
  return (
    <PixelCard titleId="match-server-title" title="Match server" level={3} data-match-server={server}>
      <p className="status-line">
        Off: Quick Match is refereed by the local backend. On: it queues in rps-quick-ams, and Session claims a dedicated server from the AMS fleet for
        each duel. Takes effect on the next Quick Match.
      </p>
      <dl className="score">
        <ScoreRow label="Current referee" value={refereeText(referee, inDuel)} />
      </dl>
      <div className="px-actions">
        <PixelButton pressed={server === 'ams'} onClick={() => setMatchServer(server === 'ams' ? 'backend' : 'ams')}>
          AMS dedicated server
        </PixelButton>
      </div>
    </PixelCard>
  );
}

function PresenceSimulator() {
  const { myActivity, connection } = useLobby();
  return (
    <PixelCard titleId="presence-title" title="Presence simulator" level={3}>
      <p className="status-line">
        The match flow sets your activity by itself. These buttons override it until the next match event, so a friend&apos;s screen shows the change
        (Phase 2 exercise).
      </p>
      <div className="segmented" role="group" aria-label="Set my activity">
        {ACTIVITIES.map((activity) => (
          <PixelButton key={activity} pressed={myActivity === activity} onClick={() => void setActivity(activity)}>
            {activity}
          </PixelButton>
        ))}
        {import.meta.env.DEV ? (
          <PixelButton disabled={connection.kind !== 'connected'} onClick={simulateConnectionDrop}>
            Simulate connection drop (dev only)
          </PixelButton>
        ) : null}
      </div>
    </PixelCard>
  );
}

// Newest first. Paused keeps a snapshot so the rows stop moving while you read (UX-29). A divider marks where an
// earlier sign-in ended, since ags/lobby.ts keeps the log across accounts.
function LobbyFrames() {
  const { log } = useLobby();
  const [snapshot, setSnapshot] = useState<LogEntry[] | null>(null);
  const shown = snapshot ?? log;
  // Counted by sequence number, not by length: the log is capped at 100 frames.
  const newer = snapshot ? log.filter((e) => e.seq > (snapshot[0]?.seq ?? 0)).length : 0;
  return (
    <PixelCard
      titleId="frames-title"
      title="Lobby frames"
      level={3}
      aside={
        <PixelButton pressed={snapshot !== null} onClick={() => setSnapshot(snapshot ? null : log)}>
          Pause
        </PixelButton>
      }
    >
      {shown.length === 0 ? (
        <p className="status-line">No Lobby frames yet. They appear once the connection opens.</p>
      ) : (
        <>
          <p className="status-line">
            Newest first, up to 100 frames.{snapshot ? ` Paused: ${newer > 0 ? `${newer} newer ${newer === 1 ? 'frame' : 'frames'} hidden` : 'no newer frames yet'}.` : ''}
          </p>
          {/* Focusable so keyboard users can scroll the list. */}
          <ol className="log" tabIndex={0} aria-label="Lobby frames">
            {shown.map((entry) => (
              <li key={entry.seq} className={entry.type === 'socketClosed' && entry.summary.includes('signed out') ? 'log__divider' : undefined}>
                <span>{new Date(entry.at).toLocaleTimeString([], { hour12: false })}</span>
                <span>{entry.direction}</span>
                <span className="log-type">{entry.type}</span>
                <span className="log-summary">{entry.summary}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </PixelCard>
  );
}
