import { useState, type ReactNode } from 'react';
import {
  acceptFriend,
  rejectFriend,
  sendFriendRequest,
  setActivity,
  simulateConnectionDrop,
  type Activity,
  type Connection,
  type Friend,
  type Person,
} from '../ags/lobby';
import { useAuth } from '../useAuth';
import { useLobby } from '../useLobby';
import { ScoreRow } from '../components/ui/ScoreRow';

const ACTIVITIES: Activity[] = ['menu', 'queue', 'match'];

export function SocialPanel() {
  const auth = useAuth();
  const lobby = useLobby();
  const [friendId, setFriendId] = useState('');
  const [sending, setSending] = useState(false);

  if (auth.kind !== 'signed-in') {
    return (
      <section className="panel" aria-labelledby="social-title">
        <h2 id="social-title">Friends and presence</h2>
        <p className="status-line">Sign in to connect to Lobby and see your friends.</p>
      </section>
    );
  }

  const connected = lobby.connection.kind === 'connected';
  return (
    <section className="panel" aria-labelledby="social-title">
      <h2 id="social-title">Friends and presence</h2>
      <dl className="score">
        <ScoreRow label="Lobby" value={connectionText(lobby.connection)} />
        <ScoreRow label="My activity" value={lobby.myActivity} />
      </dl>
      <div className="segmented" role="group" aria-label="Set my activity">
        {ACTIVITIES.map((activity) => (
          <button key={activity} type="button" className="btn" aria-pressed={lobby.myActivity === activity} onClick={() => void setActivity(activity)}>
            {activity}
          </button>
        ))}
        {import.meta.env.DEV ? (
          <button type="button" className="btn" disabled={!connected} onClick={simulateConnectionDrop}>
            Simulate connection drop (dev only)
          </button>
        ) : null}
      </div>
      {lobby.error ? (
        <p className="error" role="alert">
          {lobby.error}
        </p>
      ) : null}

      <form
        className="inline-form"
        onSubmit={async (event) => {
          event.preventDefault();
          setSending(true);
          if (await sendFriendRequest(friendId)) setFriendId('');
          setSending(false);
        }}
      >
        <div className="field">
          <label htmlFor="friend-id">Add a friend by user ID</label>
          <input
            id="friend-id"
            className="mono"
            value={friendId}
            onChange={(e) => setFriendId(e.target.value)}
            placeholder="32 hexadecimal characters"
            spellCheck={false}
            autoComplete="off"
          />
        </div>
        <button type="submit" className="btn" disabled={!connected || sending || !friendId.trim()}>
          Send friend request
        </button>
      </form>

      <PeopleList
        title="Incoming requests"
        empty="No pending requests."
        people={lobby.incoming}
        actions={(p) => (
          <>
            <button type="button" className="btn" disabled={!connected} aria-label={`Accept ${nameOf(p)}`} onClick={() => void acceptFriend(p.userId)}>
              Accept
            </button>
            <button type="button" className="btn" disabled={!connected} aria-label={`Reject ${nameOf(p)}`} onClick={() => void rejectFriend(p.userId)}>
              Reject
            </button>
          </>
        )}
      />
      <PeopleList title="Sent requests" empty="None waiting for an answer." people={lobby.outgoing} />

      <div data-friends-state={lobby.friendsSync}>
        <h3>Friends</h3>
        <FriendsList friends={lobby.friends} sync={lobby.friendsSync} />
      </div>
    </section>
  );
}

function FriendsList({ friends, sync }: { friends: Friend[]; sync: 'idle' | 'loading' | 'ready' | 'error' }) {
  if (sync === 'idle' || sync === 'loading') {
    return (
      <p className="status-line" role="status">
        Loading friends and their presence…
      </p>
    );
  }
  if (sync === 'error') return <p className="status-line">The friend list could not be loaded; it retries on the next reconnect.</p>;
  if (friends.length === 0) return <p className="status-line">No friends yet. Share your user ID from the Account panel and add each other.</p>;
  return (
    <ul className="people">
      {friends.map((friend) => (
        <li key={friend.userId} data-user-id={friend.userId}>
          <span className="person-name">{nameOf(friend)}</span>
          <span className="presence">{presenceText(friend)}</span>
        </li>
      ))}
    </ul>
  );
}

function PeopleList({ title, empty, people, actions }: { title: string; empty: string; people: Person[]; actions?: (p: Person) => ReactNode }) {
  return (
    <>
      <h3>{title}</h3>
      {people.length === 0 ? (
        <p className="status-line">{empty}</p>
      ) : (
        <ul className="people">
          {people.map((p) => (
            <li key={p.userId} data-user-id={p.userId}>
              <span className="person-name">{nameOf(p)}</span>
              {actions ? <span className="row-actions">{actions(p)}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const nameOf = (p: Person): string => p.displayName ?? p.userId;

function presenceText(friend: Friend): string {
  if (!friend.presence) return 'presence unknown';
  return `${friend.presence.availability} · ${friend.presence.activity || 'no activity'}`;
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
