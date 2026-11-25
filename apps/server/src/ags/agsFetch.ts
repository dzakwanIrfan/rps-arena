import type { ServerConfig } from '../config.js';
import { AgsError, toAgsError } from './agsError.js';
import type { ServerTokenSource } from './serverToken.js';

export interface AgsRequest {
  method?: string;
  body?: unknown;
  // Values for {placeholders} in the path template other than {namespace}.
  params?: Record<string, string>;
}

// Returns parsed JSON as `unknown`: each wrapper in agsClient.ts checks the fields it uses (no `any` on AGS responses).
export type AgsFetch = (template: string, request?: AgsRequest) => Promise<unknown>;

const TIMEOUT_MS = 10_000;

// No response at all (timeout, refused connection, DNS) becomes an AgsError too, so routes answer 502 ags_unavailable
// instead of a bare 500. Status 0 means "AGS never answered"; the cause is dropped because it can carry hosts and IPs.
function unreachable(err: unknown, endpoint: string): AgsError {
  const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
  return timedOut
    ? new AgsError(0, 'timeout', `no response within ${TIMEOUT_MS / 1000} s`, endpoint)
    : new AgsError(0, 'network', 'AGS could not be reached', endpoint);
}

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
    const url = `${config.baseUrl}${fillPath(template, config.namespace, params)}`;
    // SECURITY: errors are labeled with the template, so logs never carry user or session IDs from the path.
    const endpoint = `${method} ${template}`;
    let text: string;
    try {
      const res = await fetchImpl(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      // The timeout also covers reading the body, so a reply that stalls halfway is caught here as well.
      if (!res.ok) throw await toAgsError(res, endpoint);
      text = await res.text();
    } catch (err) {
      if (err instanceof AgsError) throw err;
      throw unreachable(err, endpoint);
    }
    return text ? (JSON.parse(text) as unknown) : null;
  };
}
