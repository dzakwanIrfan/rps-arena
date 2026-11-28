import { displayNameOf } from '../ags/users';
import { inviteExpiresAt, type SessionView } from '../ags/session';
import { InviteIcon } from '../components/pixel-art/icons';
import { PixelButton } from '../components/ui/PixelButton';
import { RowList } from '../components/ui/RowList';
import { useNow } from '../lib/time';
import { acceptDuelInvite, acceptPartyInvite, currentRematch, declineDuelInvite, declinePartyInvite, requestRematch, withdrawRematch } from '../match/matchStore';
import { opponentStatus } from '../panels/arena';
import { secondsLeft } from '../panels/rematchCopy';
import { useAuth } from '../useAuth';
import { useMatch } from '../useMatch';
import { goToScreen, useScreen } from './useScreen';

interface OpenInvite {
  kind: 'party' | 'duel';
  session: SessionView;
  expiresAt: number | null;
}

const nameOf = (userId: string) => displayNameOf(userId) ?? `player ${userId.slice(0, 6)}`;

// Invites expire after the template's timeout (60 s), so they sit above every screen with a countdown, not at the
// bottom of one panel (UX-07). The live region announces who invited; the ticking countdown stays out of it.
export function InviteTray() {
  const auth = useAuth();
  const store = useMatch();
  const { partyInvites, duelInvites, busy } = store;
  const me = auth.kind === 'signed-in' ? auth.session.userId : '';
  const screen = useScreen();
  // ADR 012: a rematch offer reaches a player on another screen here; on the Arena the result card shows it.
  const rematch = currentRematch(store);
  const offer = rematch.kind === 'incoming' && screen !== 'arena' && store.match.phase === 'resolved' ? store.match : null;
  const opponent = opponentStatus(store.duel, me);
  const rematchFrom = opponent.kind === 'waiting' ? 'your opponent' : nameOf(opponent.userId);
  const all: OpenInvite[] = [
    ...duelInvites.map((session) => ({ kind: 'duel' as const, session, expiresAt: inviteExpiresAt(session, me) })),
    ...partyInvites.map((session) => ({ kind: 'party' as const, session, expiresAt: inviteExpiresAt(session, me) })),
  ];
  const now = useNow(all.length || offer ? 1_000 : null);
  const open = all.filter((i) => i.expiresAt === null || i.expiresAt > now);
  const rematchLeft = offer ? secondsLeft(store.rematchReceivedAt, store.rematch?.expiresInMs ?? null, now) : null;
  if (open.length === 0 && !offer) return null;

  const accept = (i: OpenInvite) => {
    if (i.kind === 'duel') {
      goToScreen('arena');
      void acceptDuelInvite(i.session.id);
    } else void acceptPartyInvite(i.session.id);
  };
  const decline = (i: OpenInvite) => void (i.kind === 'duel' ? declineDuelInvite(i.session.id) : declinePartyInvite(i.session.id));
  const label = (i: OpenInvite) => `${i.kind === 'duel' ? 'Duel' : 'Party'} invite from ${nameOf(i.session.leaderId)}`;

  return (
    <section className="tray px-frame" aria-labelledby="tray-title">
      <h2 id="tray-title" className="tray__title">
        <InviteIcon />
        {offer && open.length === 0 ? 'Rematch' : 'Invites'}
      </h2>
      <p className="sr-only" role="status">
        {[...(offer ? [`Rematch from ${rematchFrom}`] : []), ...open.map(label)].join('. ')}
      </p>
      {offer ? (
        // Not data-session-id: e2e-duel picks duel invites by that attribute (docs/rematch-clash-audio/02 §8.6).
        <RowList
          empty=""
          rows={[
            {
              key: `rematch-${offer.sessionId}`,
              name: `Rematch from ${rematchFrom}`,
              meta: rematchLeft ? `${rematchLeft} s left` : 'checking',
              data: { 'data-rematch-session': offer.sessionId },
              actions: (
                <>
                  <PixelButton
                    variant="primary"
                    disabled={busy || rematch.busy}
                    data-sfx="hover"
                    aria-label={`Accept the rematch from ${rematchFrom}`}
                    onClick={() => {
                      goToScreen('arena');
                      void requestRematch();
                    }}
                  >
                    Accept
                  </PixelButton>
                  <PixelButton disabled={busy || rematch.busy} aria-label={`Decline the rematch from ${rematchFrom}`} onClick={() => void withdrawRematch()}>
                    Decline
                  </PixelButton>
                </>
              ),
            },
          ]}
        />
      ) : null}
      {open.length ? (
        <RowList
          empty=""
          rows={open.map((i) => ({
            key: i.session.id,
            name: label(i),
            meta: i.expiresAt === null ? 'expires soon' : `${Math.max(0, Math.ceil((i.expiresAt - now) / 1000))} s left`,
            data: { 'data-session-id': i.session.id },
            actions: (
              <>
                <PixelButton variant="primary" disabled={busy} aria-label={`Accept the ${label(i).toLowerCase()}`} onClick={() => accept(i)}>
                  Accept
                </PixelButton>
                <PixelButton disabled={busy} aria-label={`Decline the ${label(i).toLowerCase()}`} onClick={() => decline(i)}>
                  Decline
                </PixelButton>
              </>
            ),
          }))}
        />
      ) : null}
    </section>
  );
}
