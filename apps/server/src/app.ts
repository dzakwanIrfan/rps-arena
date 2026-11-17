import Fastify, { type FastifyServerOptions } from 'fastify';
import type { JWTVerifyGetKey } from 'jose';
import { registerAuth } from './plugins/auth.js';
import { healthRoutes } from './routes/health.js';
import { meRoutes } from './routes/me.js';

export interface AppDeps {
  getKey: JWTVerifyGetKey;
  namespace: string;
}

// Builds the app without listening, so tests can drive it through app.inject() with their own keys.
export function buildApp(options: FastifyServerOptions, deps: AppDeps) {
  const app = Fastify(options);
  app.register(healthRoutes);
  // SECURITY: Fastify encapsulation keeps the auth hook inside this scope; /health above stays public.
  app.register(async (scope) => {
    registerAuth(scope, deps.getKey, deps.namespace);
    await scope.register(meRoutes);
  });
  return app;
}
