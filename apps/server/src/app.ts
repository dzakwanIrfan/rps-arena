import Fastify, { type FastifyServerOptions } from 'fastify';
import type { JWTVerifyGetKey } from 'jose';
import { handleError } from './errors.js';
import { registerAuth, type RevocationCheck } from './plugins/auth.js';
import { registerCors } from './plugins/cors.js';
import { healthRoutes } from './routes/health.js';
import { matchRoutes } from './routes/matches.js';
import { meRoutes } from './routes/me.js';
import type { MatchService } from './services/match.js';

export interface AppDeps {
  getKey: JWTVerifyGetKey;
  namespace: string;
  revocation: RevocationCheck;
  matches: MatchService;
  // ADR 007: only the AMS dedicated server is called cross-origin; the local backend leaves this unset.
  allowedOrigins?: readonly string[];
}

// Builds the app without listening, so tests can drive it through app.inject() with their own keys and fake AGS.
export function buildApp(options: FastifyServerOptions, deps: AppDeps) {
  const app = Fastify(options);
  if (deps.allowedOrigins?.length) registerCors(app, deps.allowedOrigins);
  app.register(healthRoutes);
  // SECURITY: Fastify encapsulation keeps the auth hook inside this scope; /health above stays public.
  app.register(async (scope) => {
    registerAuth(scope, { getKey: deps.getKey, namespace: deps.namespace, revocation: deps.revocation });
    scope.setErrorHandler(handleError);
    await scope.register(meRoutes);
    await scope.register(matchRoutes(deps.matches));
  });
  return app;
}
