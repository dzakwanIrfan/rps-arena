import type { ServerConfig } from '../config.js';
import { toAgsError } from './agsError.js';
import type { ServerTokenSource } from './serverToken.js';

export interface AgsRequest {
  method?: string;
  body?: unknown;
  // Values for {placeholders} in the path template other than {namespace}.
  params?: Record<string, string>;
}

// Returns parsed JSON as `unknown`: each wrapper in agsClient.ts checks the fields it uses (no `any` on AGS responses).
export type AgsFetch = (template: string, request?: AgsRequest) => Promise<unknown>;

export function fillPath(template: string, namespace: string, params: Record<string, string> = {}): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    if (key === 'namespace') return namespace;
    const value = params[key];
    if (value === undefined) throw new Error(`missing path parameter ${key}`);
    return encodeURIComponent(value);
  });
}

// AGS: REST calls the backend makes as itself (rps-backend token), for endpoints it calls directly.
export function createAgsFetch(
  config: Pick<ServerConfig, 'baseUrl' | 'namespace'>,
  tokens: ServerTokenSource,
  fetchImpl: typeof fetch = fetch,
): AgsFetch {
  return async (template, { method = 'GET', body, params } = {}) => {
    const headers: Record<string, string> = { Authorization: `Bearer ${await tokens.getToken()}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetchImpl(`${config.baseUrl}${fillPath(template, config.namespace, params)}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    // SECURITY: errors are labeled with the template, so logs never carry user or session IDs from the path.
    if (!res.ok) throw await toAgsError(res, `${method} ${template}`);
    const text = await res.text();
    return text ? (JSON.parse(text) as unknown) : null;
  };
}
