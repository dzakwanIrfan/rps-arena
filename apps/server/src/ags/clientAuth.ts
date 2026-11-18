import type { ServerConfig } from '../config.js';

// SECURITY: the confidential client's credentials exist only inside this Basic header and are never logged.
// Shared by every IAM call that authenticates as rps-backend itself (token grant, revocation list).
export function basicAuthHeader(config: Pick<ServerConfig, 'clientId' | 'clientSecret'>): string {
  return `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')}`;
}
