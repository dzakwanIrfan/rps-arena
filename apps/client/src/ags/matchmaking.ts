import { MatchTicketsApi } from '@accelbyte/sdk-matchmaking';
import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import { sdk } from './sdk';

export interface TicketStatus {
  matchFound: boolean;
  sessionId: string | null;
}

// AGS: a ticket puts this player into a pool; the pool's ruleset (rps-1v1) decides who is matched and its session
// template shapes the game session Matchmaking creates: rps-duel (local referee) for rps-quick, rps-duel-ams (an
// AMS dedicated server, ADR 007) for rps-quick-ams.
export async function createTicket(matchPool: string = AGS_CONFIG.matchmaking.pool): Promise<string> {
  const { data } = await MatchTicketsApi(sdk).createMatchTicket({ matchPool, attributes: {}, latencies: {} });
  return data.matchTicketID;
}

export async function ticketStatus(ticketId: string): Promise<TicketStatus> {
  const { data } = await MatchTicketsApi(sdk).getMatchTicket_ByTicketid(ticketId);
  return { matchFound: data.matchFound, sessionId: data.sessionID || null };
}

export const cancelTicket = (ticketId: string) => MatchTicketsApi(sdk).deleteMatchTicket_ByTicketid(ticketId);

// AGS: an orphaned ticket can keep a player stuck in the queue. During unload axios cannot finish a request but a
// keepalive fetch can; this is best-effort, and the ticket's own expiry stays the safety net.
export function cancelTicketOnUnload(ticketId: string, accessToken: string): void {
  const { baseURL, namespace } = sdk.assembly().coreConfig;
  void fetch(`${baseURL}/match2/v1/namespaces/${namespace}/match-tickets/${ticketId}`, {
    method: 'DELETE',
    keepalive: true,
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}
