import { useState, type ReactNode } from 'react';
import { parseFriendInput } from '@rps-arena/shared/profile';
import { describeError } from '../ags/errors';
import { acceptFriend, rejectFriend, sendFriendRequest, type Person } from '../ags/lobby';
import { findByFriendCode } from '../ags/profiles';
import { PixelAvatar } from '../components/game/PixelAvatar';
import { ScreenIcon } from '../components/pixel-art/icons';
import { Field } from '../components/ui/Field';
import { Notice } from '../components/ui/Notice';
import { PixelButton } from '../components/ui/PixelButton';
import { PixelCard } from '../components/ui/PixelCard';
import { RowList, type Row } from '../components/ui/RowList';
import { useLooks } from '../state/looks';
import { useAuth } from '../useAuth';
import { useLobby } from '../useLobby';
import { friendIdProblem, presenceText } from './friends';

const nameOf = (p: Person): string => p.displayName ?? `player ${p.userId.slice(0, 6)}`;

// A name with the player's pixel avatar in front (ADR 011). The avatar is decorative: the name says who it is.
function PersonName({ person, look, children }: { person: Person; look: ReturnType<ReturnType<typeof useLooks>>; children?: ReactNode }) {
  return (
    <span className="row-person">
      <span aria-hidden="true">
        <PixelAvatar icon={look.icon} bg={look.bg} scale={1} />
      </span>
      {nameOf(person)}
      {children}
    </span>
  );
}

// Friends: add one, answer requests, see who is online. The connection status lives in the status bar (UX-19);
// the presence simulator and the connection-drop button live on the Log screen (UX-16).
export function SocialPanel() {
  const lobby = useLobby();
  const auth = useAuth();
  const me = auth.kind === 'signed-in' ? auth.session.userId : '';
  const [friendId, setFriendId] = useState('');
  const [touched, setTouched] = useState(false);
  const [sending, setSending] = useState(false);
  const [lookupProblem, setLookupProblem] = useState<string | null>(null);
  const connected = lobby.connection.kind === 'connected';
  const problem = (touched ? friendIdProblem(friendId) : null) ?? lookupProblem;
  const lookFor = useLooks([...lobby.incoming, ...lobby.outgoing, ...lobby.friends].map((p) => p.userId));

  // A friend code is looked up in this game's profiles first (Basic publicId); a user ID goes straight to Lobby.
  const submit = async () => {
    setTouched(true);
    setLookupProblem(null);
    const input = parseFriendInput(friendId);
    if (!input) return;
    setSending(true);
    try {
      let userId = input.kind === 'userId' ? input.userId : null;
      if (input.kind === 'code') {
        userId = await findByFriendCode(input.code);
        if (!userId) return setLookupProblem(`No player in this game has the friend code ${input.code}. Check it with your friend.`);
      }
      if (userId === me) return setLookupProblem('That is your own code. Enter a friend’s code instead.');
      if (userId && (await sendFriendRequest(userId))) {
        setFriendId('');
        setTouched(false);
      }
    } catch (err) {
      setLookupProblem(describeError(err, 'Looking up the friend code'));
    } finally {
      setSending(false);
    }
  };

  // Request rows carry no .presence element: the E2E scripts treat a row with .presence as a confirmed friend.
  const requests: Row[] = [
    ...lobby.incoming.map((p) => ({
      key: `in-${p.userId}`,
      name: (
        <PersonName person={p} look={lookFor(p.userId)}>
          {' '}
          <span className="row-note">wants to be friends</span>
        </PersonName>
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
        <PersonName person={p} look={lookFor(p.userId)}>
          {' '}
          <span className="row-note">waiting for an answer</span>
        </PersonName>
      ),
      data: { 'data-user-id': p.userId },
    })),
  ];

  return (
    <PixelCard titleId="friends-title" title="Friends" icon={<ScreenIcon screen="friends" />}>
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Field id="friend-id" label="Friend code or user ID" hint="On your friend's Account screen, for example DKBC11RU." error={problem}>
          <input
            className="mono"
            value={friendId}
            onChange={(e) => {
              setFriendId(e.target.value);
              setLookupProblem(null);
            }}
            onBlur={() => setTouched(true)}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="characters"
          />
        </Field>
        <PixelButton type="submit" disabled={!connected || sending || !friendId.trim()}>
          Send friend request
        </PixelButton>
      </form>
      {!connected ? <Notice live={false}>Friend requests need the Lobby connection; the status bar shows when it is back.</Notice> : null}

      {requests.length ? <RowList title="Requests" empty="" rows={requests} /> : null}

      <div className="px-rowlist" data-friends-state={lobby.friendsSync}>
        <FriendList lookFor={lookFor} />
      </div>
    </PixelCard>
  );
}

function FriendList({ lookFor }: { lookFor: ReturnType<typeof useLooks> }) {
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
  const empty = incoming.length || outgoing.length ? 'No friends yet. Answer the requests above.' : 'No friends yet. Share your friend code from the Account screen, or enter a friend’s code above.';
  return (
    <RowList
      title="Friends"
      empty={empty}
      rows={friends.map((friend) => ({ key: friend.userId, name: <PersonName person={friend} look={lookFor(friend.userId)} />, meta: presenceText(friend), data: { 'data-user-id': friend.userId } }))}
    />
  );
}
