import { describe, expect, it } from 'vitest';
import { AgsError } from './agsError.js';
import { createServerTokenSource } from './serverToken.js';

const config = { baseUrl: 'https://ags.example', clientId: 'client-id', clientSecret: 'test-secret-not-real' };

function tokenResponse(token: string, expiresIn = 3600): Response {
  return new Response(JSON.stringify({ access_token: token, expires_in: expiresIn, token_type: 'Bearer' }), { status: 200 });
}

function fakeFetch(...replies: Array<() => Response>) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const impl: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    const reply = replies.shift();
    if (!reply) throw new Error('unexpected extra request');
    return reply();
  };
  return { impl, calls };
}

describe('createServerTokenSource', () => {
  it('shares one IAM request between concurrent callers', async () => {
    const { impl, calls } = fakeFetch(() => tokenResponse('tok-1'));
    const source = createServerTokenSource(config, { fetchImpl: impl, now: () => 0 });
    const [a, b] = await Promise.all([source.getToken(), source.getToken()]);
    expect([a, b]).toEqual(['tok-1', 'tok-1']);
    expect(calls).toHaveLength(1);
  });

  it('reuses the cached token until 80% of its lifetime, then fetches a new one', async () => {
    let clock = 0;
    const { impl, calls } = fakeFetch(() => tokenResponse('tok-1'), () => tokenResponse('tok-2'));
    const source = createServerTokenSource(config, { fetchImpl: impl, now: () => clock });
    expect(await source.getToken()).toBe('tok-1');
    clock = 2_879_999;
    expect(await source.getToken()).toBe('tok-1');
    clock = 2_880_000;
    expect(await source.getToken()).toBe('tok-2');
    expect(calls).toHaveLength(2);
  });

  it('sends the client credentials as Basic auth and asks for the client_credentials grant', async () => {
    const { impl, calls } = fakeFetch(() => tokenResponse('tok-1'));
    await createServerTokenSource(config, { fetchImpl: impl }).getToken();
    const [call] = calls;
    expect(call?.url).toBe('https://ags.example/iam/v3/oauth/token');
    expect(new Headers(call?.init?.headers).get('authorization')).toBe(
      `Basic ${Buffer.from('client-id:test-secret-not-real').toString('base64')}`,
    );
    expect(String(call?.init?.body)).toBe('grant_type=client_credentials');
  });

  it('turns an IAM rejection into an AgsError that does not carry the secret', async () => {
    const { impl } = fakeFetch(
      () => new Response(JSON.stringify({ error: 'invalid_client', error_description: 'client authentication failed' }), { status: 401 }),
    );
    const error = await createServerTokenSource(config, { fetchImpl: impl }).getToken().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AgsError);
    expect(error).toMatchObject({ status: 401, errorCode: 'invalid_client', endpoint: '/iam/v3/oauth/token' });
    expect(JSON.stringify(error) + String(error)).not.toContain(config.clientSecret);
  });

  it('does not cache a failure: the next call asks IAM again', async () => {
    const { impl, calls } = fakeFetch(
      () => new Response('{}', { status: 503 }),
      () => tokenResponse('tok-after-outage'),
    );
    const source = createServerTokenSource(config, { fetchImpl: impl });
    await expect(source.getToken()).rejects.toBeInstanceOf(AgsError);
    expect(await source.getToken()).toBe('tok-after-outage');
    expect(calls).toHaveLength(2);
  });
});
