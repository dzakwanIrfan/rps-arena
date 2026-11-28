// AGS Game Telemetry events: snake_case names, a schema_version in every payload, and no PII or tokens.
export const TELEMETRY_SCHEMA_VERSION = 2;
// Version 2 (ADR 012): rps_match_resolved carries the round of the session it resolved.

export const TELEMETRY_EVENTS = {
  // Client: a player entered the Quick Match queue.
  queueStarted: 'rps_queue_started',
  // Backend: the referee resolved a match.
  matchResolved: 'rps_match_resolved',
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
