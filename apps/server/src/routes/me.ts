import type { MeResponse } from '@rps-arena/shared/types';
import type { FastifyPluginAsync } from 'fastify';

export const meRoutes: FastifyPluginAsync = async (app) => {
  app.get<{ Reply: MeResponse | { error: string } }>(
    '/me',
    {
      schema: {
        response: {
          200: {
            type: 'object',
            properties: {
              userId: { type: 'string' },
              namespace: { type: 'string' },
              tokenExpiresAt: { type: 'number' },
            },
            required: ['userId', 'namespace', 'tokenExpiresAt'],
            additionalProperties: false,
          },
        },
      },
    },
    async (request, reply) => {
      // SECURITY: identity comes only from the verified token, never from the URL, query, or body.
      if (!request.user) return reply.code(401).send({ error: 'missing_token' });
      return request.user;
    },
  );
};
