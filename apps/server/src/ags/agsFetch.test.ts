import { describe, expect, it } from 'vitest';
import { AgsError } from './agsError.js';
import { createAgsFetch, fillPath } from './agsFetch.js';

const tokens = { getToken: async () => 'server-token' };

describe('agsFetch', () => {
  it('fills {namespace} and encodes path parameters', () => {
    expect(fillPath('/a/{namespace}/users/{userId}', 'ns', { userId: 'x/y' })).toBe('/a/ns/users/x%2Fy');
    expect(() => fillPath('/a/{sessionId}', 'ns')).toThrow('missing path parameter sessionId');
  });

  it('labels errors with the template so IDs never reach the logs', async () => {
    const fetchImpl: typeof fetch = async () => new Response(JSON.stringify({ errorCode: 20013, errorMessage: 'insufficient permissions' }), { status: 403 });
    const agsFetch = createAgsFetch({ baseUrl: 'https://ags.example', namespace: 'ns' }, tokens, fetchImpl);
    const error = await agsFetch('/s/{namespace}/gamesessions/{sessionId}', { params: { sessionId: 'secret-session-id' } }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AgsError);
    expect(error).toMatchObject({ status: 403, errorCode: 20013, endpoint: 'GET /s/{namespace}/gamesessions/{sessionId}' });
    expect(JSON.stringify(error)).not.toContain('secret-session-id');
  });

  it('turns a timeout into an AgsError labeled with the template, not a bare error', async () => {
    const fetchImpl: typeof fetch = async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    };
    const agsFetch = createAgsFetch({ baseUrl: 'https://ags.example', namespace: 'ns' }, tokens, fetchImpl);
    const error = await agsFetch('/s/{namespace}/gamesessions/{sessionId}', { params: { sessionId: 'secret-session-id' } }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AgsError);
    expect(error).toMatchObject({ status: 0, errorCode: 'timeout', endpoint: 'GET /s/{namespace}/gamesessions/{sessionId}' });
    expect(JSON.stringify(error)).not.toContain('secret-session-id');
  });

  it('turns a network failure into an AgsError without the low-level cause', async () => {
    const fetchImpl: typeof fetch = async () => {
      throw new TypeError('fetch failed', { cause: new Error('connect ETIMEDOUT 10.0.0.7:443') });
    };
    const agsFetch = createAgsFetch({ baseUrl: 'https://ags.example', namespace: 'ns' }, tokens, fetchImpl);
    const error = await agsFetch('/x/{namespace}').catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 0, errorCode: 'network', endpoint: 'GET /x/{namespace}' });
    expect(String((error as AgsError).message)).not.toContain('10.0.0.7');
  });

  it('turns a reply body that stalls past the timeout into an AgsError', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(
        new ReadableStream({
          pull() {
            throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
          },
        }),
        { status: 200 },
      );
    const agsFetch = createAgsFetch({ baseUrl: 'https://ags.example', namespace: 'ns' }, tokens, fetchImpl);
    await expect(agsFetch('/x/{namespace}')).rejects.toMatchObject({ status: 0, errorCode: 'timeout' });
  });

  it('sends the server token and a JSON body, and parses the JSON reply', async () => {
    let seen: RequestInit | undefined;
    const fetchImpl: typeof fetch = async (_url, init) => {
      seen = init;
      return new Response('{"ok":true}', { status: 200 });
    };
    const agsFetch = createAgsFetch({ baseUrl: 'https://ags.example', namespace: 'ns' }, tokens, fetchImpl);
    expect(await agsFetch('/x/{namespace}', { method: 'POST', body: { a: 1 } })).toEqual({ ok: true });
    expect(new Headers(seen?.headers).get('authorization')).toBe('Bearer server-token');
    expect(seen?.body).toBe('{"a":1}');
  });
});
