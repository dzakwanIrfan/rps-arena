import { displayNameOf } from '../ags/users';
import { inviteExpiresAt, type SessionView } from '../ags/session';
import { InviteIcon } from '../components/pixel-art/icons';
import { PixelButton } from '../components/ui/PixelButton';
import { RowList } from '../components/ui/RowList';
import { useNow } from '../lib/time';
import { acceptDuelInvite, acceptPartyInvite, declineDuelInvite, declinePartyInvite } from '../match/matchStore';
import { useAuth } from '../useAuth';
import { useMatch } from '../useMatch';
import { goToScreen } from './useScreen';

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
  const { partyInvites, duelInvites, busy } = useMatch();
  const me = auth.kind === 'signed-in' ? auth.session.userId : '';
  const all: OpenInvite[] = [
    ...duelInvites.map((session) => ({ kind: 'duel' as const, session, expiresAt: inviteExpiresAt(session, me) })),
    ...partyInvites.map((session) => ({ kind: 'party' as const, session, expiresAt: inviteExpiresAt(session, me) })),
  ];
  const now = useNow(all.length ? 1_000 : null);
  const open = all.filter((i) => i.expiresAt === null || i.expiresAt > now);
  if (open.length === 0) return null;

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
        Invites
      </h2>
      <p className="sr-only" role="status">
        {open.map(label).join('. ')}
      </p>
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
    </section>
  );
}
