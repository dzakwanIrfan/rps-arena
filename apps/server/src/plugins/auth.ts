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

export type RevocationReason = 'token' | 'user';

// What the auth hook needs to know about revocations; the IAM revocation list implements it (ags/revocationList.ts).
export interface RevocationCheck {
  isReady(): boolean;
  revokedReason(token: string, claims: { sub: string; iat?: number }): RevocationReason | null;
}

export interface AuthOptions {
  getKey: JWTVerifyGetKey;
  namespace: string;
  revocation: RevocationCheck;
}

// AGS: IAM publishes its signing keys here; jose caches them and refetches when a token names an unknown key.
export function remoteJwks(baseUrl: string): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL('/iam/v3/oauth/jwks', baseUrl));
}

// Every route registered after this call in the same scope requires a verified, unrevoked player token.
export function registerAuth(scope: FastifyInstance, { getKey, namespace, revocation }: AuthOptions): void {
  scope.decorateRequest('user', null);
  scope.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    const header = request.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    if (!token) return reply.code(401).send({ error: 'missing_token' });
    let payload;
    try {
      // Checks the signature against the JWKS plus `exp`/`nbf`. AGS: player tokens are RS256 (confirmed with a real token).
      ({ payload } = await jwtVerify(token, getKey, { algorithms: ['RS256'] }));
    } catch (err) {
      // Log the jose error code (e.g. ERR_JWT_EXPIRED) to diagnose rejections; never the token itself.
      const reason = err instanceof Error ? ((err as Error & { code?: string }).code ?? err.name) : 'unknown';
      request.log.info({ reason }, 'player token rejected');
      return reply.code(401).send({ error: 'invalid_token' });
    }
    // SECURITY: a token from another namespace, or a client token without a user `sub`, is not a player.
    if (payload.namespace !== namespace || typeof payload.sub !== 'string' || payload.sub === '') {
      return reply.code(401).send({ error: 'invalid_token' });
    }
    // SECURITY: fail closed. Without a revocation list the backend cannot tell a logged-out token from a live one.
    if (!revocation.isReady()) return reply.code(503).send({ error: 'auth_unavailable' });
    const revoked = revocation.revokedReason(token, { sub: payload.sub, ...(payload.iat === undefined ? {} : { iat: payload.iat }) });
    if (revoked) {
      request.log.info({ reason: `revoked_${revoked}` }, 'player token rejected');
      return reply.code(401).send({ error: 'token_revoked' });
    }
    request.user = { userId: payload.sub, namespace, tokenExpiresAt: (payload.exp ?? 0) * 1000 };
  });
}
