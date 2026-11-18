import { useState } from 'react';
import { acceptFriend, rejectFriend, sendFriendRequest, type Person } from '../ags/lobby';
import { ScreenIcon } from '../components/pixel-art/icons';
import { Field } from '../components/ui/Field';
import { Notice } from '../components/ui/Notice';
import { PixelButton } from '../components/ui/PixelButton';
import { PixelCard } from '../components/ui/PixelCard';
import { RowList, type Row } from '../components/ui/RowList';
import { useLobby } from '../useLobby';
import { friendIdProblem, presenceText } from './friends';

const nameOf = (p: Person): string => p.displayName ?? `player ${p.userId.slice(0, 6)}`;

// Friends: add one, answer requests, see who is online. The connection status lives in the status bar (UX-19);
// the presence simulator and the connection-drop button live on the Log screen (UX-16).
export function SocialPanel() {
  const lobby = useLobby();
  const [friendId, setFriendId] = useState('');
  const [touched, setTouched] = useState(false);
  const [sending, setSending] = useState(false);
  const connected = lobby.connection.kind === 'connected';
  const problem = touched ? friendIdProblem(friendId) : null;

  // Request rows carry no .presence element: the E2E scripts treat a row with .presence as a confirmed friend.
  const requests: Row[] = [
    ...lobby.incoming.map((p) => ({
      key: `in-${p.userId}`,
      name: (
        <>
          {nameOf(p)} <span className="row-note">wants to be friends</span>
        </>
      ),
      data: { 'data-user-id': p.userId },
      actions: (
        <>
          <PixelButton variant="primary" disabled={!connected} aria-label={`Accept ${nameOf(p)}`} onClick={() => void acceptFriend(p.userId)}>
            Accept
          </PixelButton>
          <PixelButton disabled={!connected} aria-label={`Reject ${nameOf(p)}`} onClick={() => void rejectFriend(p.userId)}>
            Reject
          </PixelButton>
        </>
      ),
    })),
    ...lobby.outgoing.map((p) => ({
      key: `out-${p.userId}`,
      name: (
        <>
          {nameOf(p)} <span className="row-note">waiting for an answer</span>
        </>
      ),
      data: { 'data-user-id': p.userId },
    })),
  ];

  return (
    <PixelCard titleId="friends-title" title="Friends" icon={<ScreenIcon screen="friends" />}>
      <form
        className="inline-form"
        onSubmit={async (event) => {
          event.preventDefault();
          setTouched(true);
          if (friendIdProblem(friendId)) return;
          setSending(true);
          if (await sendFriendRequest(friendId)) {
            setFriendId('');
            setTouched(false);
          }
          setSending(false);
        }}
      >
        <Field id="friend-id" label="Friend's user ID" hint="32 characters, from their Account screen." error={problem}>
          <input className="mono" value={friendId} onChange={(e) => setFriendId(e.target.value)} onBlur={() => setTouched(true)} spellCheck={false} autoComplete="off" />
        </Field>
        <PixelButton type="submit" disabled={!connected || sending || !friendId.trim()}>
          Send friend request
        </PixelButton>
      </form>
      {!connected ? <Notice live={false}>Friend requests need the Lobby connection; the status bar shows when it is back.</Notice> : null}

      {requests.length ? <RowList title="Requests" empty="" rows={requests} /> : null}

      <div className="px-rowlist" data-friends-state={lobby.friendsSync}>
        <FriendList />
      </div>
    </PixelCard>
  );
}

function FriendList() {
  const { friends, friendsSync, incoming, outgoing } = useLobby();
  if (friendsSync === 'idle' || friendsSync === 'loading') {
    return (
      <p className="status-line" role="status">
        Loading your friends and who is online…
      </p>
    );
  }
  if (friendsSync === 'error') {
    return (
      <Notice tone="error" live={false}>
        The friend list could not be loaded. It reloads on the next Lobby reconnect.
      </Notice>
    );
  }
  // One empty state for the whole screen when there is nothing at all (UX-18).
  const empty = incoming.length || outgoing.length ? 'No friends yet. Answer the requests above.' : 'No friends yet. Share your user ID from the Account screen, or paste a friend’s ID above.';
  return (
    <RowList
      title="Friends"
      empty={empty}
      rows={friends.map((friend) => ({ key: friend.userId, name: nameOf(friend), meta: presenceText(friend), data: { 'data-user-id': friend.userId } }))}
    />
  );
}
