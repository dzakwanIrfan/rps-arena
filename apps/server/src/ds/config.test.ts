import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadDsConfig } from './config.js';

const dirs: string[] = [];
function dirWith(files: Record<string, unknown>) {
  const dir = mkdtempSync(join(tmpdir(), 'rps-ds-'));
  dirs.push(dir);
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), JSON.stringify(body));
  return dir;
}
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('dedicated server config', () => {
  it('reads the packaged files', () => {
    const dir = dirWith({
      'ds-config.json': { baseUrl: 'https://example.test/', namespace: 'ns', allowedOrigins: ['http://localhost:5173', '*'] },
      'ds-credentials.json': { clientId: 'id', clientSecret: 'fake-test-value' },
    });
    expect(loadDsConfig(dir, {})).toEqual({
      baseUrl: 'https://example.test',
      namespace: 'ns',
      clientId: 'id',
      clientSecret: 'fake-test-value',
      allowedOrigins: ['http://localhost:5173'],
      revocationRefreshMs: 30_000,
    });
  });

  it('falls back to the environment on a dev machine', () => {
    const config = loadDsConfig(dirWith({}), { AB_BASE_URL: 'https://example.test', AB_NAMESPACE: 'ns', AB_DS_CLIENT_ID: 'id', AB_DS_CLIENT_SECRET: 'fake-test-value' });
    expect(config).toMatchObject({ namespace: 'ns', clientId: 'id', allowedOrigins: ['http://localhost:5173'] });
  });

  it('names missing fields without printing any value', () => {
    let message = '';
    try {
      loadDsConfig(dirWith({ 'ds-credentials.json': { clientSecret: 'fake-test-value' } }), {});
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/baseUrl, namespace, clientId/);
    expect(message).not.toContain('fake-test-value');
  });
});
