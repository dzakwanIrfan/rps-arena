import type { FastifyPluginAsync } from 'fastify';

interface HealthReply {
  status: 'ok';
}

// SECURITY: the only public route; the Phase 1 auth plugin will skip it.
export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get<{ Reply: HealthReply }>(
    '/health',
    {
      schema: {
        // SECURITY: an allowlist; Fastify serializes only the fields declared here.
        response: {
          200: {
            type: 'object',
            properties: { status: { type: 'string' } },
            required: ['status'],
            additionalProperties: false,
          },
        },
      },
    },
    async () => ({ status: 'ok' }),
  );
};
