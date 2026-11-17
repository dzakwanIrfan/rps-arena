import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export interface AuthUser {
  userId: string;
  namespace: string;
  tokenExpiresAt: number;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

// AGS: IAM publishes its signing keys here; jose caches them and refetches when a token names an unknown key.
export function remoteJwks(baseUrl: string): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL('/iam/v3/oauth/jwks', baseUrl));
}

// Every route registered after this call in the same scope requires a verified player token.
export function registerAuth(scope: FastifyInstance, getKey: JWTVerifyGetKey, namespace: string): void {
  scope.decorateRequest('user', null);
  scope.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    const header = request.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    if (!token) return reply.code(401).send({ error: 'missing_token' });
    try {
      // Checks the signature against the JWKS plus `exp`/`nbf`. AGS: player tokens are RS256 (confirmed with a real token).
      const { payload } = await jwtVerify(token, getKey, { algorithms: ['RS256'] });
      // SECURITY: a token from another namespace, or a client token without a user `sub`, is not a player.
      if (payload.namespace !== namespace || typeof payload.sub !== 'string' || payload.sub === '') {
        return reply.code(401).send({ error: 'invalid_token' });
      }
      request.user = { userId: payload.sub, namespace, tokenExpiresAt: (payload.exp ?? 0) * 1000 };
    } catch (err) {
      // Log the jose error code (e.g. ERR_JWT_EXPIRED) to diagnose rejections; never the token itself.
      const reason = err instanceof Error ? ((err as Error & { code?: string }).code ?? err.name) : 'unknown';
      request.log.info({ reason }, 'player token rejected');
      return reply.code(401).send({ error: 'invalid_token' });
    }
  });
}
