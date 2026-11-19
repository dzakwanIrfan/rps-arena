import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ServerConfig } from '../config.js';

// The dedicated server's settings. On an AMS VM they come from two files packaged next to the bundle
// (scripts/ams-package.mjs); on a dev machine from the environment, like the local backend.
//   ds-config.json       { baseUrl, namespace, allowedOrigins }   not secret
//   ds-credentials.json  { clientId, clientSecret }               SECURITY: the rps-ds client, mode 600 (ADR 007)

export interface DsConfig extends Omit<ServerConfig, 'port'> {
  // Browser origins allowed to call this server (CORS); the game page, never "*".
  allowedOrigins: string[];
}

export const CONFIG_FILE = 'ds-config.json';
export const CREDENTIALS_FILE = 'ds-credentials.json';
const DEFAULT_ORIGINS = ['http://localhost:5173'];

function readJson(path: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`${path.split('/').pop()} is not a JSON object`);
  return parsed as Record<string, unknown>;
}

export function loadDsConfig(dir: string, env: NodeJS.ProcessEnv = process.env): DsConfig {
  const file = existsSync(join(dir, CONFIG_FILE)) ? readJson(join(dir, CONFIG_FILE)) : {};
  const creds = existsSync(join(dir, CREDENTIALS_FILE)) ? readJson(join(dir, CREDENTIALS_FILE)) : {};
  const pick = (value: unknown, fallback: string | undefined) => (typeof value === 'string' && value.trim() ? value.trim() : (fallback?.trim() ?? ''));

  const config = {
    baseUrl: pick(file.baseUrl, env.AB_BASE_URL).replace(/\/+$/, ''),
    namespace: pick(file.namespace, env.AB_NAMESPACE),
    clientId: pick(creds.clientId, env.AB_DS_CLIENT_ID),
    clientSecret: pick(creds.clientSecret, env.AB_DS_CLIENT_SECRET),
  };
  // SECURITY: the error names the missing fields only; values never reach the log that AMS keeps for crashes.
  const missing = Object.entries(config)
    .filter(([, value]) => !value)
    .map(([key]) => key);
  if (missing.length) throw new Error(`dedicated server config incomplete: ${missing.join(', ')} (${CONFIG_FILE}, ${CREDENTIALS_FILE}, or AB_* env)`);
  if (!config.baseUrl.startsWith('https://')) throw new Error('baseUrl must be https');

  const origins = Array.isArray(file.allowedOrigins) ? file.allowedOrigins.filter((o): o is string => typeof o === 'string' && o !== '*') : [];
  return { ...config, allowedOrigins: origins.length ? origins : DEFAULT_ORIGINS, revocationRefreshMs: 30_000 };
}
