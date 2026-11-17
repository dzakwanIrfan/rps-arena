#!/usr/bin/env node
// Call an AGS REST endpoint as the backend (server token) or a test player,
// without ever printing tokens. Non-GET requests are a dry-run unless --confirm.
//
// Usage:
//   node scripts/ags-call.mjs GET  /iam/v3/public/users/me --as user:1
//   node scripts/ags-call.mjs GET  /session/v1/admin/namespaces/{namespace}/gamesessions/<id> --as server
//   node scripts/ags-call.mjs POST <path> --as user:2 --data '{"k":"v"}'           (dry-run)
//   node scripts/ags-call.mjs POST <path> --as user:2 --data @body.json --confirm  (sends)
// Placeholders: {namespace} / {ns} -> AB_NAMESPACE, {userId} -> sub of the user token.
// Paths here are examples; verify real endpoints with `ags describe` or the API Explorer.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import {
  ScriptError,
  baseUrl,
  decodeJwt,
  env,
  errorSummary,
  loadEnv,
  redact,
  request,
  run,
  serverToken,
  userToken,
} from './lib/ags.mjs';

const USAGE =
  'Usage: node scripts/ags-call.mjs <GET|POST|PUT|PATCH|DELETE> <path> [--as server|user:N] [--data JSON|@file.json] [--confirm] [--max N]';

function parseArgs(argv) {
  const [method, path, ...rest] = argv;
  const opts = { as: 'server', data: undefined, confirm: false, max: 4000 };
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (a === '--as') opts.as = rest[++i];
    else if (a === '--data') opts.data = rest[++i];
    else if (a === '--confirm') opts.confirm = true;
    else if (a === '--max') opts.max = Number(rest[++i]);
    else throw new ScriptError(`Argumen tidak dikenal: ${a}\n${USAGE}`);
  }
  if (!method || !path) throw new ScriptError(USAGE);
  const m = method.toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(m)) throw new ScriptError(`Method tidak valid: ${method}`);
  if (!path.startsWith('/')) throw new ScriptError('Path harus diawali "/" (tanpa base URL)');
  if (!/^(server|user:[123])$/.test(opts.as)) throw new ScriptError('--as harus "server" atau "user:1|2|3"');
  return { method: m, path, ...opts };
}

function readBody(data) {
  if (data === undefined) return undefined;
  if (data.startsWith('@')) {
    const file = data.slice(1);
    if (/^\.env/.test(basename(file))) throw new ScriptError('Menolak membaca file .env sebagai body');
    data = readFileSync(file, 'utf8');
  }
  try {
    return JSON.stringify(JSON.parse(data));
  } catch {
    throw new ScriptError('--data harus JSON valid');
  }
}

run(async () => {
  const opts = parseArgs(process.argv.slice(2));
  loadEnv();
  const body = readBody(opts.data);

  // Acquire a token (never printed)
  let token;
  let userId;
  if (opts.as === 'server') {
    const t = await serverToken();
    if (!t.accessToken) throw new ScriptError(`Token server gagal: HTTP ${t.res.status} ${errorSummary(t.res)}`);
    token = t.accessToken;
  } else {
    const n = Number(opts.as.split(':')[1]);
    const t = await userToken(n);
    if (!t.accessToken) throw new ScriptError(`Login test user ${n} gagal: HTTP ${t.res.status} ${errorSummary(t.res)}`);
    token = t.accessToken;
    userId = decodeJwt(token)?.sub;
  }

  const ns = env('AB_NAMESPACE');
  let path = opts.path.replaceAll('{namespace}', ns).replaceAll('{ns}', ns);
  if (path.includes('{userId}')) {
    if (!userId) throw new ScriptError('{userId} hanya tersedia dengan --as user:N');
    path = path.replaceAll('{userId}', userId);
  }

  console.log(`-> ${opts.method} ${path}  (as ${opts.as}${userId ? `, userId=${userId}` : ''}, token <redacted>)`);
  if (body) console.log(`   body: ${body.length > 500 ? `${body.slice(0, 500)}…` : body}`);

  if (opts.method !== 'GET' && !opts.confirm) {
    console.log('\n[DRY-RUN] Request TIDAK dikirim. Tambahkan --confirm setelah kamu yakin.');
    return;
  }

  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  const res = await request(opts.method, `${baseUrl()}${path}`, { headers, body });

  console.log(`<- HTTP ${res.status} (${res.ms} ms)`);
  if (!res.ok) console.log(`   ${errorSummary(res)}`);
  if (res.data !== null && res.data !== '') {
    const out = typeof res.data === 'string' ? res.data : JSON.stringify(redact(res.data), null, 2);
    console.log(out.length > opts.max ? `${out.slice(0, opts.max)}\n… (dipotong, ${out.length} karakter; pakai --max)` : out);
  }
  process.exit(res.ok ? 0 : 1);
});
