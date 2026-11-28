// AGS: Session v2 member status, shared by the client and the referee so both read a member the same way (ADR 012).
// statusV2 is the current field; `status` is kept for backward compatibility and folds DISCONNECTED into LEFT. Probed
// live 2026-11-28 (a JOINED player closed the tab): 5 s and 20 s later status=LEFT, statusV2=DISCONNECTED,
// previousStatus=CONNECTED; 70 s later status=LEFT, statusV2=DROPPED. Reading `status` alone calls a player who is only
// disconnected (and may come back within the inactive timeout) "gone".

export type Presence = 'active' | 'disconnected' | 'invited' | 'gone';

export interface MemberStatusFields {
  status: string;
  statusV2?: string | null;
  previousStatus?: string | null;
}

export function memberStatus(member: MemberStatusFields): string {
  const current = member.statusV2 || member.status;
  // AGS: an invitee who disconnects goes back to INVITED on reconnect, so they never held a playing seat.
  if (current === 'DISCONNECTED' && member.previousStatus === 'INVITED') return 'INVITED';
  return current;
}

// AGS: JOINED and CONNECTED are "in the session now". DISCONNECTED keeps the seat while the player's Lobby socket is
// down, until the template's inactiveTimeout turns it into DROPPED. Every other status (LEFT, DROPPED, KICKED, REJECTED,
// TIMEOUT, CANCELLED, TERMINATED, or a value AGS adds later) means the seat is gone.
export function presenceOf(status: string): Presence {
  switch (status) {
    case 'JOINED':
    case 'CONNECTED':
      return 'active';
    case 'DISCONNECTED':
      return 'disconnected';
    case 'INVITED':
      return 'invited';
    default:
      return 'gone';
  }
}

// SECURITY: a disconnected player still holds the seat, and their HTTP request proves they are there, so a move from
// them is accepted. An invited or departed player never plays.
export const canMove = (presence: Presence): boolean => presence === 'active' || presence === 'disconnected';
