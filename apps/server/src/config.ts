export interface ServerConfig {
  baseUrl: string;
  namespace: string;
  clientId: string;
  clientSecret: string;
  port: number;
  // How often the IAM revocation list is refetched; the longest a revoked token can still be accepted.
  revocationRefreshMs: number;
}

const REQUIRED = ['AB_BASE_URL', 'AB_NAMESPACE', 'AB_BACKEND_CLIENT_ID', 'AB_BACKEND_CLIENT_SECRET'] as const;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const value = (key: string) => env[key]?.trim() ?? '';
  const missing = REQUIRED.filter((key) => !value(key));
  // SECURITY: the error names missing variables only; values never reach logs.
  if (missing.length) throw new Error(`Missing env: ${missing.join(', ')}. Run pnpm check:env.`);
  return {
    baseUrl: value('AB_BASE_URL').replace(/\/+$/, ''),
    namespace: value('AB_NAMESPACE'),
    clientId: value('AB_BACKEND_CLIENT_ID'),
    clientSecret: value('AB_BACKEND_CLIENT_SECRET'),
    // `||` rather than `??`: an empty or invalid PORT must fall back to 3001, not to Fastify's random port 0.
    port: Number(value('PORT')) || 3001,
    revocationRefreshMs: (Number(value('AB_REVOCATION_REFRESH_SECONDS')) || 30) * 1000,
  };
}
