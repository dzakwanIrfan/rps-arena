import type { ServerConfig } from '../config.js';
import { BloomFilter } from '../lib/bloomFilter.js';
import type { RevocationCheck, RevocationReason } from '../plugins/auth.js';
import { AgsError, toAgsError } from './agsError.js';
import { basicAuthHeader } from './clientAuth.js';

const ENDPOINT = '/iam/v3/oauth/revocationlist';

interface Snapshot {
  tokens: BloomFilter;
  // userId -> latest revoked_at (ms). Tokens issued at or before that moment are revoked.
  users: Map<string, number>;
}

export interface RevocationList extends RevocationCheck {
  refresh(): Promise<void>;
  start(): void;
  stop(): void;
}

type Reviver = (key: string, value: unknown, context?: { source?: string }) => unknown;

// AGS: `bits` are unsigned 64-bit words; JSON.parse would round them to doubles and corrupt the filter.
// The reviver's source text (Node ≥ 21) keeps every integer exact as a BigInt.
const exactIntegers: Reviver = (_key, value, context) =>
  typeof value === 'number' && context?.source !== undefined && /^\d+$/.test(context.source) ? BigInt(context.source) : value;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseRevocationList(text: string): Snapshot {
  const body: unknown = JSON.parse(text, exactIntegers as (key: string, value: unknown) => unknown);
  if (!isRecord(body) || !isRecord(body.revoked_tokens) || !Array.isArray(body.revoked_users)) throw new Error('unexpected revocation list shape');
  const { bits, k, m } = body.revoked_tokens;
  if (!Array.isArray(bits) || !bits.every((w): w is bigint => typeof w === 'bigint') || typeof k !== 'bigint' || typeof m !== 'bigint') {
    throw new Error('unexpected revoked_tokens shape');
  }
  const users = new Map<string, number>();
  for (const entry of body.revoked_users) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.revoked_at !== 'string') continue;
    const at = Date.parse(entry.revoked_at);
    if (Number.isFinite(at)) users.set(entry.id, Math.max(at, users.get(entry.id) ?? 0));
  }
  return { tokens: BloomFilter.fromWords({ bits, k: Number(k), m: Number(m) }), users };
}

// AGS: the same mechanism the AccelByte server SDKs use. The backend fetches IAM's revocation list every
// `refreshMs` and checks tokens locally, so a revoked token is refused within one refresh interval and
// the per-request cost stays zero however many requests arrive.
export function createRevocationList(
  config: Pick<ServerConfig, 'baseUrl' | 'clientId' | 'clientSecret'>,
  {
    refreshMs,
    fetchImpl = fetch,
    onRefreshError = () => undefined,
  }: { refreshMs: number; fetchImpl?: typeof fetch; onRefreshError?: (err: unknown) => void },
): RevocationList {
  let snapshot: Snapshot | null = null;
  let inFlight: Promise<void> | null = null;
  let timer: NodeJS.Timeout | null = null;

  async function load(): Promise<void> {
    const res = await fetchImpl(`${config.baseUrl}${ENDPOINT}`, {
      headers: { Authorization: basicAuthHeader(config) },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw await toAgsError(res, ENDPOINT);
    try {
      snapshot = parseRevocationList(await res.text());
    } catch (err) {
      throw new AgsError(res.status, null, err instanceof Error ? err.message : 'unreadable revocation list', ENDPOINT);
    }
  }

  return {
    // Single-flight; a failed refresh keeps the last good list instead of dropping protection.
    refresh() {
      inFlight ??= load().finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
    start() {
      if (timer) return;
      timer = setInterval(() => void this.refresh().catch(onRefreshError), refreshMs);
      timer.unref();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
    isReady: () => snapshot !== null,
    revokedReason(token, { sub, iat }): RevocationReason | null {
      if (!snapshot) return null;
      const userRevokedAt = snapshot.users.get(sub);
      // A token without `iat` cannot prove it was issued after the revocation, so it is treated as revoked.
      if (userRevokedAt !== undefined && (iat === undefined || iat * 1000 <= userRevokedAt)) return 'user';
      return snapshot.tokens.mightContain(token) ? 'token' : null;
    },
  };
}
