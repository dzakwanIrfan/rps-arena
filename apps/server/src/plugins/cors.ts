import type { FastifyInstance } from 'fastify';

// ADR 007: on AMS the game page (http://localhost:5173 in dev) calls the dedicated server at another origin
// (http://<ip>:<port>), so the browser asks first. SECURITY: an allowlist, never "*", and credentials are a bearer
// header, not cookies. The local backend sits behind the Vite proxy (same origin) and does not register this.
export function registerCors(app: FastifyInstance, allowedOrigins: readonly string[]): void {
  const allowed = new Set(allowedOrigins);
  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (!origin || !allowed.has(origin)) return;
    reply.header('Access-Control-Allow-Origin', origin);
    reply.header('Vary', 'Origin');
    if (request.method === 'OPTIONS') {
      // Answered here, before the auth hook: a preflight carries no token by design.
      reply
        .header('Access-Control-Allow-Methods', 'GET, POST')
        .header('Access-Control-Allow-Headers', 'Authorization, Content-Type')
        .header('Access-Control-Max-Age', '600')
        .code(204)
        .send();
    }
  });
}
