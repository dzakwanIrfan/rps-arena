import { useEffect, useState, type ReactNode } from 'react';
import { displayNameOf } from '../ags/users';
import { isActiveStatus, type SessionView } from '../ags/session';
import { MOVES, type MatchResult, type Move } from '@rps-arena/shared/types';
import type { MatchState } from '../match/matchMachine';
import {
  acceptDuelInvite,
  playMove,
  acceptPartyInvite,
  cancelQuickMatch,
  createMyParty,
  declineDuelInvite,
  declinePartyInvite,
  inviteToMyParty,
  leaveDuel,
  leaveMyParty,
  quickMatch,
  removeFromMyParty,
  startPrivateDuel,
} from '../match/matchStore';
import { useAuth } from '../useAuth';
import { useLobby } from '../useLobby';
import { useMatch } from '../useMatch';
import { ScoreRow } from '../components/ui/ScoreRow';

const nameOf = (userId: string): string => displayNameOf(userId) ?? userId;
const shortId = (id: string): string => (id.length > 12 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id);

export function MatchPanel({ children }: { children?: ReactNode }) {
  const auth = useAuth();
  const lobby = useLobby();
  const store = useMatch();
  const now = useNow(store.match.phase === 'queueing' ? 1_000 : null);

  if (auth.kind !== 'signed-in') {
    return (
      <section className="panel panel-focus" aria-labelledby="match-title">
        <h2 id="match-title">Match</h2>
        <p className="status-line">Sign in, then find a Quick Match or challenge a friend from your party.</p>
      </section>
    );
  }

  const me = auth.session.userId;
  const connected = lobby.connection.kind === 'connected';
  const { match, duel, busy } = store;
  const opponent = duel?.members.find((m) => m.userId !== me && isActiveStatus(m.status));

  return (
    <section className="panel panel-focus" aria-labelledby="match-title" data-match-phase={match.phase}>
      <h2 id="match-title">Match</h2>
      <dl className="score">
        <ScoreRow label="Status" value={phaseText(match, now)} />
        {duel ? <ScoreRow label="Game session" value={shortId(duel.id)} /> : null}
        {duel ? <ScoreRow label="Opponent" value={opponent ? nameOf(opponent.userId) : 'waiting for the other player'} /> : null}
      </dl>
      {match.phase === 'idle' && match.notice ? <p className="status-line">{match.notice}</p> : null}
      {store.error ? (
        <p className="error" role="alert">
          {store.error}
        </p>
      ) : null}
      {!connected ? <p className="status-line">Waiting for the Lobby connection; match updates arrive through it.</p> : null}

      <div className="actions">
        {match.phase === 'idle' || match.phase === 'resolved' ? (
          <button type="button" className="btn btn-primary" disabled={!connected || busy} onClick={() => void quickMatch()}>
            Find a Quick Match
          </button>
        ) : null}
        {match.phase === 'queueing' ? (
          <button type="button" className="btn" disabled={busy} onClick={() => void cancelQuickMatch()}>
            Cancel matchmaking
          </button>
        ) : null}
        {match.phase === 'matched' || match.phase === 'in_session' || match.phase === 'resolved' ? (
          <button type="button" className="btn" disabled={busy} onClick={() => void leaveDuel()}>
            Leave the match
          </button>
        ) : null}
      </div>

      {match.phase === 'in_session' ? <MovePicker myMove={store.myMove} opponentMoved={store.opponentMoved} busy={busy} /> : null}
      {match.phase === 'resolved' ? <Verdict me={me} result={match.result} /> : null}

      {children}

      <PartySection me={me} party={store.party} busy={busy} friends={lobby.friends.map((f) => f.userId)} inMatch={match.phase !== 'idle'} />
      <InviteList title="Party invites" empty="No party invites." sessions={store.partyInvites} onAccept={acceptPartyInvite} onDecline={declinePartyInvite} busy={busy} />
      <InviteList title="Duel invites" empty="No duel invites." sessions={store.duelInvites} onAccept={acceptDuelInvite} onDecline={declineDuelInvite} busy={busy} />
    </section>
  );
}

function MovePicker({ myMove, opponentMoved, busy }: { myMove: Move | null; opponentMoved: boolean; busy: boolean }) {
  return (
    <div className="move-picker">
      <h3>Your move</h3>
      {myMove ? (
        <p className="status-line" role="status">
          You chose {myMove}. {opponentMoved ? 'Your opponent has chosen too; the referee is deciding.' : 'Waiting for your opponent to choose.'}
        </p>
      ) : (
        <>
          <p className="status-line">
            {opponentMoved ? 'Your opponent has chosen. ' : ''}Pick once; the referee keeps both choices hidden until the round is decided.
          </p>
          <div className="segmented" role="group" aria-label="Choose your move">
            {MOVES.map((move) => (
              <button key={move} type="button" className="btn move-button" disabled={busy} onClick={() => void playMove(move)}>
                {move}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// The one deliberate accent moment (docs/DESIGN.md): a referee's stamp on the result.
function Verdict({ me, result }: { me: string; result: MatchResult }) {
  const verdict = result.winnerUserId === null ? 'Draw' : result.winnerUserId === me ? 'You win' : 'You lose';
  const opponentId = Object.keys(result.moves).find((id) => id !== me);
  return (
    <div className="verdict-block" data-verdict={verdict}>
      <p className="verdict" role="status">
        {verdict}
      </p>
      <dl className="score">
        <ScoreRow label="Your move" value={result.moves[me] ?? 'none'} />
        <ScoreRow label={`${opponentId ? nameOf(opponentId) : 'Opponent'}'s move`} value={opponentId ? (result.moves[opponentId] ?? 'none') : 'none'} />
      </dl>
    </div>
  );
}

function PartySection({ me, party, busy, friends, inMatch }: { me: string; party: SessionView | null; busy: boolean; friends: string[]; inMatch: boolean }) {
  const [invitee, setInvitee] = useState('');
  if (!party) {
    return (
      <>
        <h3>Party</h3>
        <p className="status-line">
          No party yet. A party groups friends before a Private Duel; Quick Match queues you alone because the 1v1 ruleset has one seat per team.
        </p>
        <div className="actions">
          <button type="button" className="btn" disabled={busy} onClick={() => void createMyParty()}>
            Create a party
          </button>
        </div>
      </>
    );
  }
  const isLeader = party.leaderId === me;
  const memberIds = new Set(party.members.map((m) => m.userId));
  const invitable = friends.filter((id) => !memberIds.has(id));
  return (
    <>
      <h3>Party</h3>
      <ul className="people">
        {party.members.map((m) => (
          <li key={m.userId} data-user-id={m.userId}>
            <span className="person-name">
              {nameOf(m.userId)}
              {m.userId === party.leaderId ? ' (leader)' : ''}
            </span>
            <span className="row-actions">
              <span className="presence">{m.status.toLowerCase()}</span>
              {isLeader && m.userId !== me ? (
                <button type="button" className="btn" disabled={busy} aria-label={`Remove ${nameOf(m.userId)} from the party`} onClick={() => void removeFromMyParty(m.userId)}>
                  Remove
                </button>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      {isLeader ? (
        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (invitee) void inviteToMyParty(invitee).then(() => setInvitee(''));
          }}
        >
          <div className="field">
            <label htmlFor="party-invitee">Invite a friend to the party</label>
            <select id="party-invitee" value={invitee} onChange={(e) => setInvitee(e.target.value)} disabled={invitable.length === 0}>
              <option value="">{invitable.length ? 'Choose a friend' : 'All your friends are already in the party'}</option>
              {invitable.map((id) => (
                <option key={id} value={id}>
                  {nameOf(id)}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="btn" disabled={busy || !invitee}>
            Send party invite
          </button>
        </form>
      ) : null}
      <div className="actions">
        {isLeader ? (
          <button type="button" className="btn" disabled={busy || inMatch} onClick={() => void startPrivateDuel()}>
            Start a Private Duel
          </button>
        ) : null}
        <button type="button" className="btn" disabled={busy} onClick={() => void leaveMyParty()}>
          Leave the party
        </button>
      </div>
    </>
  );
}

function InviteList({
  title,
  empty,
  sessions,
  onAccept,
  onDecline,
  busy,
}: {
  title: string;
  empty: string;
  sessions: SessionView[];
  onAccept: (id: string) => Promise<void>;
  onDecline: (id: string) => Promise<void>;
  busy: boolean;
}) {
  return (
    <>
      <h3>{title}</h3>
      {sessions.length === 0 ? (
        <p className="status-line">{empty}</p>
      ) : (
        <ul className="people">
          {sessions.map((s) => (
            <li key={s.id} data-session-id={s.id}>
              <span className="person-name">From {nameOf(s.leaderId)}</span>
              <span className="row-actions">
                <button type="button" className="btn" disabled={busy} aria-label={`Accept the invite from ${nameOf(s.leaderId)}`} onClick={() => void onAccept(s.id)}>
                  Accept
                </button>
                <button type="button" className="btn" disabled={busy} aria-label={`Decline the invite from ${nameOf(s.leaderId)}`} onClick={() => void onDecline(s.id)}>
                  Decline
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function phaseText(match: MatchState, now: number): string {
  switch (match.phase) {
    case 'idle':
      return 'not in a match';
    case 'queueing': {
      const seconds = Math.max(0, Math.floor((now - match.since) / 1000));
      return `looking for an opponent (${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')})`;
    }
    case 'matched':
      return 'opponent found, joining the session…';
    case 'in_session':
      return 'in a duel';
    case 'resolved':
      return 'match finished';
  }
}

function useNow(intervalMs: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (intervalMs === null) return;
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
