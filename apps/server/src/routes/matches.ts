import { SKIN_SKUS } from '@rps-arena/shared/skins';
import { MOVES, type MatchStatusResponse, type RematchRequest, type SubmitMoveRequest } from '@rps-arena/shared/types';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { HttpError } from '../errors.js';
import type { MatchService } from '../services/match.js';

const params = {
  type: 'object',
  properties: { sessionId: { type: 'string', pattern: '^[A-Za-z0-9-]{1,64}$' } },
  required: ['sessionId'],
  additionalProperties: false,
} as const;

// SECURITY: the response schema is an allowlist; nothing beyond these fields (no early opponent move) is serialized.
const statusReply = {
  type: 'object',
  properties: {
    sessionId: { type: 'string' },
    round: { type: 'integer' },
    status: { type: 'string', enum: ['waiting', 'resolved'] },
    youMoved: { type: 'boolean' },
    opponentMoved: { type: 'boolean' },
    result: {
      type: ['object', 'null'],
      properties: {
        sessionId: { type: 'string' },
        round: { type: 'integer' },
        moves: { type: 'object', additionalProperties: { type: 'string' } },
        // Only verified skins, only in a resolved result (services/match.ts).
        skins: { type: 'object', additionalProperties: { type: 'string' } },
        winnerUserId: { type: ['string', 'null'] },
        resolvedAt: { type: 'string' },
      },
    },
    // ADR 012: the rematch offer from the caller's side. No move or skin of any round lives here.
    rematch: {
      type: 'object',
      properties: {
        state: { type: 'string', enum: ['none', 'offered_by_you', 'offered_by_them', 'closed'] },
        forRound: { type: 'integer' },
        expiresInMs: { type: ['integer', 'null'] },
        ended: {
          type: ['object', 'null'],
          properties: {
            reason: { type: 'string', enum: ['expired', 'cancelled', 'declined', 'opponent_left'] },
            by: { type: ['string', 'null'], enum: ['you', 'them', null] },
          },
        },
      },
    },
  },
  required: ['sessionId', 'round', 'status', 'youMoved', 'opponentMoved', 'result', 'rematch'],
  additionalProperties: false,
} as const;

function playerOf(request: FastifyRequest): string {
  if (!request.user) throw new HttpError(401, 'missing_token', 'Sign in first.');
  return request.user.userId;
}

export function matchRoutes(service: MatchService): FastifyPluginAsync {
  return async (app) => {
    app.post<{ Params: { sessionId: string }; Body: SubmitMoveRequest; Reply: MatchStatusResponse }>(
      '/matches/:sessionId/moves',
      {
        schema: {
          params,
          // SECURITY: only a move (and a skin) is accepted. With additionalProperties false, Fastify strips a smuggled
          // userId or result before the handler runs; the player is always the token's `sub`.
          body: {
            type: 'object',
            // An unknown SKU never reaches the handler; whether the skin fits the move is checked in services/match.ts.
            // ADR 012: the round the move is for, so a move from a screen that fell behind never lands in another round.
            properties: {
              move: { type: 'string', enum: [...MOVES] },
              equippedSkin: { type: 'string', enum: [...SKIN_SKUS] },
              round: { type: 'integer', minimum: 1, maximum: 100_000 },
            },
            required: ['move', 'round'],
            additionalProperties: false,
          },
          response: { 200: statusReply },
        },
      },
      async (request) => service.submitMove(request.params.sessionId, playerOf(request), request.body.move, request.body.round, request.body.equippedSkin),
    );

    // ADR 012: ask for the next round with the same opponent, or take the offer back (cancel your own, decline theirs).
    // POST for both intents, so the AMS server's CORS rule (GET, POST) stays as it is.
    app.post<{ Params: { sessionId: string }; Body: RematchRequest; Reply: MatchStatusResponse }>(
      '/matches/:sessionId/rematch',
      {
        schema: {
          params,
          body: {
            type: 'object',
            properties: { round: { type: 'integer', minimum: 1, maximum: 100_000 }, intent: { type: 'string', enum: ['request', 'withdraw'] } },
            required: ['round', 'intent'],
            additionalProperties: false,
          },
          response: { 200: statusReply },
        },
      },
      async (request) => service.rematch(request.params.sessionId, playerOf(request), request.body),
    );

    app.get<{ Params: { sessionId: string }; Reply: MatchStatusResponse }>(
      '/matches/:sessionId',
      { schema: { params, response: { 200: statusReply } } },
      async (request) => service.status(request.params.sessionId, playerOf(request)),
    );
  };
}
