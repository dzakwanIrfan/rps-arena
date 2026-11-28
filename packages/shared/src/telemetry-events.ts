// AGS Game Telemetry events: snake_case names, a schema_version in every payload, and no PII or tokens.
export const TELEMETRY_SCHEMA_VERSION = 2;
// Version 2 (ADR 012): rps_match_resolved carries the round of the session it resolved.

export const TELEMETRY_EVENTS = {
  // Client: a player entered the Quick Match queue.
  queueStarted: 'rps_queue_started',
  // Backend: the referee resolved a match.
  matchResolved: 'rps_match_resolved',
  // Backend: a rematch offer ended (ADR 012), so the acceptance rate is measurable.
  rematch: 'rps_rematch',
} as const;

export interface QueueStartedPayload {
  schema_version: number;
  pool: string;
}

export interface MatchResolvedPayload {
  schema_version: number;
  sessionId: string;
  round: number;
  result: 'decisive' | 'draw';
  durationMs: number;
}

export interface RematchPayload {
  schema_version: number;
  sessionId: string;
  // The round the offer followed.
  round: number;
  outcome: 'started' | 'declined' | 'cancelled' | 'expired' | 'opponent_left';
  waitedMs: number;
}
