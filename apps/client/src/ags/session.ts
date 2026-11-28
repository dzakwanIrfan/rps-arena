import {
  GameSessionApi,
  PartyApi,
  type CreateGameSessionRequest,
  type CreatePartyRequest,
  type GameSessionResponse,
  type PartySessionResponse,
  type SessionInviteRequest,
} from '@accelbyte/sdk-session';
import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import { memberStatus, presenceOf } from '@rps-arena/shared/session-status';
import { sdk } from './sdk';

export interface SessionView {
  id: string;
  template: string;
  leaderId: string;
  // status: status and statusV2 combined by memberStatus (shared/session-status.ts). updatedAt: when this member's
  // status last changed (ISO 8601). For an INVITED member that is the invitation.
  members: { userId: string; status: string; updatedAt: string }[];
  // AGS: seconds an invite stays open, from the session template (rps-party and rps-duel use 60).
  inviteTimeout: number;
  // ADR 007: the dedicated server Session claimed for a DS game session (rps-duel-ams); null for parties and rps-duel.
  ds: { status: string | null; host: string | null; port: number | null } | null;
  // When AGS created the session (ISO 8601); tells a fresh Quick Match duel from an old one still JOINED.
  createdAt: string;
}

// ADR 009: an rps-table session is a duel too; its referee is the Liar's Table Service Extension.
const DUEL_TEMPLATES = new Set<string>([AGS_CONFIG.sessionTemplates.duel, AGS_CONFIG.sessionTemplates.duelAms, AGS_CONFIG.sessionTemplates.table]);

// AGS: members stay in the list after they leave; only JOINED and CONNECTED mean "in the session now" (ADR 012).
export const isActiveStatus = (status: string): boolean => presenceOf(status) === 'active';

export const isActiveMember = (session: SessionView, userId: string): boolean =>
  session.members.some((m) => m.userId === userId && isActiveStatus(m.status));

// AGS: DSInformation.StatusV2 is the current DS status (Status is kept for backward compatibility). The fleet's TCP
// port is named "default" (scripts/ams-fleet.mjs); `port` is the fallback when no named ports are reported.
function dsOf(s: GameSessionResponse | PartySessionResponse): SessionView['ds'] {
  if (!('DSInformation' in s) || s.configuration.type !== 'DS') return null;
  const info = s.DSInformation;
  const server = info.Server ?? null;
  return {
    status: info.StatusV2 || info.Status || null,
    host: server?.ip || null,
    port: server?.ports?.default ?? server?.port ?? null,
  };
}

const view = (s: GameSessionResponse | PartySessionResponse): SessionView => ({
  id: s.id,
  template: s.configuration.name,
  leaderId: s.leaderID,
  members: s.members.map((m) => ({ userId: m.id, status: memberStatus(m), updatedAt: m.updatedAt })),
  inviteTimeout: s.configuration.inviteTimeout,
  ds: dsOf(s),
  createdAt: s.createdAt,
});

// When this player's invite to a session stops being valid, in epoch ms; null when they hold no open invite.
// VERIFY: that AGS stamps member.updatedAt when the INVITED status is set (the template's timeout counts from there).
export function inviteExpiresAt(session: SessionView, userId: string): number | null {
  const me = session.members.find((m) => m.userId === userId && m.status === 'INVITED');
  const since = me ? Date.parse(me.updatedAt) : Number.NaN;
  return Number.isFinite(since) && session.inviteTimeout > 0 ? since + session.inviteTimeout * 1000 : null;
}

// AGS: the session template fills every field we omit. The SDK type marks those fields required, the API does not,
// and the SDK validates only responses, so the minimal body is sent as-is.
const minimal = <T>(body: Partial<T>): T => body as T;
const invite = (userId: string) => minimal<SessionInviteRequest>({ userID: userId });

// Party: a session of type None that groups friends before they queue or start a Private Duel.
export async function createParty(): Promise<SessionView> {
  return view((await PartyApi(sdk).createParty(minimal<CreatePartyRequest>({ configurationName: AGS_CONFIG.sessionTemplates.party }))).data);
}

// Parties this player is in (JOINED) or invited to (INVITED). VERIFY: the status filter values.
export async function myParties(status: 'JOINED' | 'INVITED'): Promise<SessionView[]> {
  const { data } = await PartyApi(sdk).getUsersMeParties({ status });
  return data.data.map(view);
}

export const inviteToParty = (partyId: string, userId: string) => PartyApi(sdk).createInvite_ByPartyId(partyId, invite(userId));
export const joinParty = async (partyId: string) => view((await PartyApi(sdk).createUserMeJoin_ByPartyId(partyId)).data);
export const rejectParty = (partyId: string) => PartyApi(sdk).deleteUserMeReject_ByPartyId(partyId);
export const leaveParty = (partyId: string) => PartyApi(sdk).deleteUserMeLeave_ByPartyId(partyId);
export const kickFromParty = (partyId: string, userId: string) => PartyApi(sdk).deleteKick_ByPartyId_ByUserId(partyId, userId);

// Game session: where the duel happens. Created by matchmaking (Quick Match) or by a party leader (Private Duel).
export const getGameSession = async (sessionId: string) => view((await GameSessionApi(sdk).getGamesession_BySessionId(sessionId)).data);
export const joinGameSession = async (sessionId: string) => view((await GameSessionApi(sdk).createJoin_BySessionId(sessionId)).data);
export const leaveGameSession = (sessionId: string) => GameSessionApi(sdk).deleteLeave_BySessionId(sessionId);
export const rejectGameSession = (sessionId: string) => GameSessionApi(sdk).deleteReject_BySessionId(sessionId);

export async function myDuels(status: 'JOINED' | 'INVITED'): Promise<SessionView[]> {
  const { data } = await GameSessionApi(sdk).getUsersMeGamesessions({ status });
  return data.data.map(view).filter((s) => DUEL_TEMPLATES.has(s.template));
}

export async function createPrivateDuel(inviteUserIds: string[]): Promise<SessionView> {
  const api = GameSessionApi(sdk);
  const session = view((await api.createGamesession(minimal<CreateGameSessionRequest>({ configurationName: AGS_CONFIG.sessionTemplates.duel }))).data);
  for (const userId of inviteUserIds) await api.createInvite_BySessionId(session.id, invite(userId));
  return session;
}
