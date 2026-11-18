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
  // SECURITY: the skin each player's move wore, only after the referee checked the entitlement and that the skin
  // belongs to that move. Part of the result only, because a per-move skin seen earlier would reveal the move.
  // A player without a skin has no entry; results from before skins existed may lack the field.
  skins?: Readonly<Record<string, string>>;
  // ISO 8601 timestamp.
  resolvedAt: string;
}

// Body of POST /matches/:sessionId/moves. The player's identity is never part of it; it comes from the token.
export interface SubmitMoveRequest {
  move: Move;
  equippedSkin?: string;
}

// Reply of GET /matches/:sessionId and of a submitted move.
export interface MatchStatusResponse {
  sessionId: string;
  status: 'waiting' | 'resolved';
  youMoved: boolean;
  opponentMoved: boolean;
  // SECURITY: null until both moves are in, so the opponent's choice is never visible early.
  result: MatchResult | null;
}

// Reply of the backend's GET /me: what the server learned from the verified player token.
export interface MeResponse {
  userId: string;
  namespace: string;
  // Epoch milliseconds of the token's `exp` claim.
  tokenExpiresAt: number;
}
