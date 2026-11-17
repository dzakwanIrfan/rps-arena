// A runtime list, so the Move type and the Phase 4 JSON schema enum share one source.
export const MOVES = ['rock', 'paper', 'scissors'] as const;

export type Move = (typeof MOVES)[number];

// SECURITY: only the backend builds this, after both moves are in; no move is visible before that.
export interface MatchResult {
  // AGS: game session ID, also the idempotency key for stat updates and wallet credit.
  sessionId: string;
  // SECURITY: keyed by the userId from the token's `sub` claim, never from a request body.
  moves: Readonly<Record<string, Move>>;
  // null means a draw.
  winnerUserId: string | null;
  // ISO 8601 timestamp.
  resolvedAt: string;
}

// Reply of the backend's GET /me: what the server learned from the verified player token.
export interface MeResponse {
  userId: string;
  namespace: string;
  // Epoch milliseconds of the token's `exp` claim.
  tokenExpiresAt: number;
}
