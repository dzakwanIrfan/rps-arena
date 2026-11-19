// Shared helpers for RPS Arena dev scripts.
// Rule #1: never print secrets, access tokens, refresh tokens, or Authorization headers.
import { existsSync } from 'node:fs';
import { relative, resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '..', '..');

export class ScriptError extends Error {}

const SENSITIVE_KEY = /token|secret|password|authorization|cookie/i;

/** Load the repo-root .env (or RPS_ENV_FILE) into process.env. Returns the file path. */
export function loadEnv({ optional = false } = {}) {
  const file = process.env.RPS_ENV_FILE ? resolve(process.env.RPS_ENV_FILE) : resolve(ROOT, '.env');
  if (!existsSync(file)) {
    if (optional) return null;
    const shown = relative(ROOT, file).startsWith('..') ? file : relative(ROOT, file);
    throw new ScriptError(
      `File env tidak ditemukan (${shown}). Jalankan di terminalmu: cp .env.example .env, lalu isi nilainya.`,
    );
  }
  process.loadEnvFile(file);
  return file;
}

/** Read a variable; throws a friendly error when a required one is empty. */
export function env(name, { required = true } = {}) {
  const value = (process.env[name] ?? '').trim();
  if (required && !value) throw new ScriptError(`Variabel ${name} kosong atau tidak ada di .env`);
  return value;
}

export function baseUrl() {
  return env('AB_BASE_URL').replace(/\/+$/, '');
}

export function basicAuth(clientId, clientSecret = '') {
  return `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
}

/** Decode a JWT payload WITHOUT verifying it. Only for printing non-secret claims. */
export function decodeJwt(token) {
  const parts = String(token ?? '').split('.');
  if (parts.length < 2) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

export function mask(value, keep = 4) {
  if (!value) return '(kosong)';
  const s = String(value);
  return s.length <= keep ? '****' : `${s.slice(0, keep)}…`;
}

/** Deep-copy a JSON value, replacing sensitive fields with <redacted>. */
export function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, SENSITIVE_KEY.test(k) ? '<redacted>' : redact(v)]),
    );
  }
  return value;
}

/** fetch wrapper with timeout; never throws on HTTP errors. */
export async function request(method, url, { headers = {}, body, timeoutMs = 10_000 } = {}) {
  const started = Date.now();
  let res;
  try {
    res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const reason = err?.name === 'TimeoutError' ? `timeout ${timeoutMs} ms` : err?.cause?.code ?? err?.message;
    return { ok: false, status: 0, ms: Date.now() - started, data: null, error: String(reason) };
  }
  const text = await res.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // keep raw text
  }
  return { ok: res.ok, status: res.status, ms: Date.now() - started, data };
}

/** Short, non-secret summary of an AGS/OAuth error body. */
export function errorSummary(res) {
  if (res.error) return res.error;
  const data = res.data;
  if (typeof data === 'string') return data.slice(0, 300);
  if (!data || typeof data !== 'object') return '';
  const keys = ['errorCode', 'errorMessage', 'error', 'error_description', 'message'];
  return keys
    .filter((k) => data[k] !== undefined)
    .map((k) => `${k}=${JSON.stringify(data[k])}`)
    .join(' ');
}

const form = (params) => ({
  'Content-Type': 'application/x-www-form-urlencoded',
  body: new URLSearchParams(params),
});

/** OAuth2 client_credentials grant for a confidential client whose ID and secret are in the named env vars. */
export async function clientToken(idVar, secretVar) {
  const { body, ...ct } = form({ grant_type: 'client_credentials' });
  const res = await request('POST', `${baseUrl()}/iam/v3/oauth/token`, {
    headers: { ...ct, Authorization: basicAuth(env(idVar), env(secretVar)) },
    body,
  });
  return { res, accessToken: res.data?.access_token, expiresIn: res.data?.expires_in };
}

/** Confidential client "rps-backend". */
export const serverToken = () => clientToken('AB_BACKEND_CLIENT_ID', 'AB_BACKEND_CLIENT_SECRET');

/**
 * Dev-only test player login with the PUBLIC client "rps-web" (password grant).
 * The real app uses Authorization Code + PKCE in the browser. VERIFY: if your
 * environment rejects this grant, log in through the UI instead.
 */
export async function userToken(n) {
  const username = env(`AB_TEST_USER_${n}_USERNAME`);
  const password = env(`AB_TEST_USER_${n}_PASSWORD`);
  const { body, ...ct } = form({ grant_type: 'password', username, password });
  const res = await request('POST', `${baseUrl()}/iam/v3/oauth/token`, {
    headers: { ...ct, Authorization: basicAuth(env('VITE_AB_CLIENT_ID')) },
    body,
  });
  return {
    res,
    accessToken: res.data?.access_token,
    refreshToken: res.data?.refresh_token,
    expiresIn: res.data?.expires_in,
  };
}

export async function refreshUserToken(refreshToken) {
  const { body, ...ct } = form({ grant_type: 'refresh_token', refresh_token: refreshToken });
  const res = await request('POST', `${baseUrl()}/iam/v3/oauth/token`, {
    headers: { ...ct, Authorization: basicAuth(env('VITE_AB_CLIENT_ID')) },
    body,
  });
  return { res, accessToken: res.data?.access_token, refreshToken: res.data?.refresh_token };
}

export async function revokeToken(token) {
  const { body, ...ct } = form({ token });
  return request('POST', `${baseUrl()}/iam/v3/oauth/revoke`, {
    headers: { ...ct, Authorization: basicAuth(env('VITE_AB_CLIENT_ID')) },
    body,
  });
}

export function minutesLeft(exp) {
  if (!exp) return 'n/a';
  return `${Math.round((exp * 1000 - Date.now()) / 60_000)} menit`;
}

/** Run main() and turn errors into readable output + exit code 1. */
export function run(main) {
  main().catch((err) => {
    const msg = err instanceof ScriptError ? err.message : `${err?.name ?? 'Error'}: ${err?.message ?? err}`;
    console.error(`[FAIL] ${msg}`);
    process.exit(1);
  });
}
