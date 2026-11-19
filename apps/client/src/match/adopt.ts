import type { SessionView } from '../ags/session';

// Which JOINED duel a queueing player may adopt when the ticket itself cannot say (it matched and vanished).
// Found live 2026-11-19: queueing for AMS adopted an old rps-duel the player was still JOINED in, because the local
// backend had restarted and no longer knew that match was over. A duel from this queue has the pool's template and
// was created after the ticket; the slack absorbs clock drift between this browser and AGS.
const CLOCK_SLACK_MS = 30_000;

export interface QueueOrigin {
  template: string;
  since: number;
}

export function isFromThisQueue(duel: SessionView, origin: QueueOrigin): boolean {
  if (duel.template !== origin.template) return false;
  const created = Date.parse(duel.createdAt);
  return Number.isFinite(created) && created >= origin.since - CLOCK_SLACK_MS;
}
