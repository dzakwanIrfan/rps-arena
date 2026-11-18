import { describe, expect, it, vi } from 'vitest';
import { BloomFilter } from '../lib/bloomFilter.js';
import { createRevocationList, parseRevocationList } from './revocationList.js';

const CONFIG = { baseUrl: 'https://ags.test', clientId: 'id', clientSecret: 'secret' };

// Serializes a filter the way IAM does: unsigned 64-bit words as plain JSON integers.
function listBody(revokedTokens: string[], revokedUsers: { id: string; revoked_at: string }[] = []): string {
  const filter = BloomFilter.empty(2048, 13);
  for (const token of revokedTokens) filter.add(token);
  const words = (filter as unknown as { words: bigint[] }).words;
  return `{"revoked_tokens":{"m":2048,"k":13,"bits":[${words.join(',')}]},"revoked_users":${JSON.stringify(revokedUsers)}}`;
}

const reply = (body: string, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'application/json' } });

describe('parseRevocationList', () => {
  it('keeps 64-bit words exact (no double rounding)', () => {
    const snapshot = parseRevocationList('{"revoked_tokens":{"m":64,"k":1,"bits":[18446744073709551615]},"revoked_users":[]}');
    // Every bit is set, so anything "might" be contained; a rounded double would have lost low bits.
    expect(snapshot.tokens.mightContain('anything')).toBe(true);
  });

  it('rejects an unexpected shape', () => {
    expect(() => parseRevocationList('{"revoked_tokens":{"m":"x"},"revoked_users":[]}')).toThrow('unexpected revoked_tokens shape');
  });
});

describe('createRevocationList', () => {
  it('is not ready until the first list arrives, then finds revoked tokens', async () => {
    const list = createRevocationList(CONFIG, { refreshMs: 1000, fetchImpl: async () => reply(listBody(['bad.token'])) });
    expect(list.isReady()).toBe(false);
    await list.refresh();
    expect(list.isReady()).toBe(true);
    expect(list.revokedReason('bad.token', { sub: 'u1', iat: 1 })).toBe('token');
    expect(list.revokedReason('good.token', { sub: 'u1', iat: 1 })).toBeNull();
  });

  it('authenticates as the confidential client with Basic auth', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => reply(listBody([])));
    await createRevocationList(CONFIG, { refreshMs: 1000, fetchImpl }).refresh();
    const init = fetchImpl.mock.calls[0]?.[1] as RequestInit | undefined;
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from('id:secret').toString('base64')}`);
  });

  it('revokes a user’s tokens issued at or before revoked_at, not newer ones', async () => {
    const list = createRevocationList(CONFIG, {
      refreshMs: 1000,
      fetchImpl: async () => reply(listBody([], [{ id: 'u1', revoked_at: '2026-11-18T10:00:00Z' }])),
    });
    await list.refresh();
    const revokedAt = Date.parse('2026-11-18T10:00:00Z') / 1000;
    expect(list.revokedReason('t', { sub: 'u1', iat: revokedAt - 60 })).toBe('user');
    expect(list.revokedReason('t', { sub: 'u1', iat: revokedAt + 60 })).toBeNull();
    expect(list.revokedReason('t', { sub: 'u1' })).toBe('user');
    expect(list.revokedReason('t', { sub: 'u2', iat: revokedAt - 60 })).toBeNull();
  });

  it('keeps the last good list when a refresh fails', async () => {
    let fail = false;
    const list = createRevocationList(CONFIG, {
      refreshMs: 1000,
      fetchImpl: async () => (fail ? reply('{"errorCode":20001,"errorMessage":"nope"}', 401) : reply(listBody(['bad.token']))),
    });
    await list.refresh();
    fail = true;
    await expect(list.refresh()).rejects.toMatchObject({ status: 401 });
    expect(list.revokedReason('bad.token', { sub: 'u1', iat: 1 })).toBe('token');
  });

  it('shares one request between concurrent refreshes', async () => {
    const fetchImpl = vi.fn(async () => reply(listBody([])));
    const list = createRevocationList(CONFIG, { refreshMs: 1000, fetchImpl });
    await Promise.all([list.refresh(), list.refresh(), list.refresh()]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
