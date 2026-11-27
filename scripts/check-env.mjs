#!/usr/bin/env node
// Validate .env WITHOUT printing secret values.
// Usage: pnpm check:env
import { execFileSync } from 'node:child_process';
import { ROOT, loadEnv, mask, run } from './lib/ags.mjs';

run(async () => {
  loadEnv();
  const v = (k) => (process.env[k] ?? '').trim();
  const rows = [];
  const add = (name, status, note = '') => rows.push({ name, status, note });

  const placeholder = (s) => /your-|<[^>]*>|changeme/i.test(s);
  const isUrl = (s) => {
    try {
      return new URL(s);
    } catch {
      return null;
    }
  };

  // 1. Base URL (non-secret)
  const base = v('AB_BASE_URL');
  const baseUrl = isUrl(base);
  if (!base || placeholder(base)) add('AB_BASE_URL', 'ERROR', 'kosong atau masih placeholder');
  else if (!baseUrl) add('AB_BASE_URL', 'ERROR', 'bukan URL valid');
  else if (baseUrl.protocol !== 'https:') add('AB_BASE_URL', 'ERROR', 'harus https');
  else if (base.endsWith('/')) add('AB_BASE_URL', 'WARN', 'hapus garis miring di akhir');
  else add('AB_BASE_URL', 'OK', baseUrl.host);

  if (v('VITE_AB_BASE_URL') !== base) add('VITE_AB_BASE_URL', 'WARN', 'berbeda dengan AB_BASE_URL');
  else add('VITE_AB_BASE_URL', 'OK', 'sama dengan AB_BASE_URL');

  // 2. Namespace (non-secret)
  const ns = v('AB_NAMESPACE');
  if (!ns || placeholder(ns)) add('AB_NAMESPACE', 'ERROR', 'kosong atau masih placeholder');
  else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(ns)) add('AB_NAMESPACE', 'WARN', 'format tidak lazim (huruf kecil, angka, tanda minus)');
  else add('AB_NAMESPACE', 'OK', ns);
  if (v('VITE_AB_NAMESPACE') !== ns) add('VITE_AB_NAMESPACE', 'ERROR', 'harus sama dengan AB_NAMESPACE');
  else add('VITE_AB_NAMESPACE', 'OK', 'sama dengan AB_NAMESPACE');

  // 3. Public client rps-web
  const publicId = v('VITE_AB_CLIENT_ID');
  if (!publicId || placeholder(publicId)) add('VITE_AB_CLIENT_ID', 'ERROR', 'kosong atau masih placeholder');
  else add('VITE_AB_CLIENT_ID', 'OK', `public client ${mask(publicId)}`);

  const redirect = isUrl(v('VITE_AB_REDIRECT_URI'));
  if (!redirect) add('VITE_AB_REDIRECT_URI', 'ERROR', 'bukan URL valid');
  else add('VITE_AB_REDIRECT_URI', 'OK', `${redirect.origin}${redirect.pathname} (harus sama persis dengan IAM client)`);

  // 3b. Discord app for account linking (ADR 008, optional). The client ID is public; the Discord client secret belongs
  // only in the AGS Discord login method, so a DISCORD_*SECRET key in .env is an error.
  const discordId = v('VITE_DISCORD_CLIENT_ID');
  if (!discordId) add('VITE_DISCORD_CLIENT_ID', 'WARN', 'kosong: tombol Link Discord disembunyikan');
  else if (!/^\d{17,20}$/.test(discordId)) add('VITE_DISCORD_CLIENT_ID', 'ERROR', 'bukan application ID Discord (17-20 digit)');
  else add('VITE_DISCORD_CLIENT_ID', 'OK', `Discord app ${mask(discordId)}`);
  const discordSecrets = Object.keys(process.env).filter((k) => /DISCORD/i.test(k) && /SECRET/i.test(k));
  if (discordSecrets.length) add('DISCORD secret', 'ERROR', `${discordSecrets.join(', ')}: secret Discord hanya diisi di Admin Portal, hapus dari .env`);

  // 3c. Liar's Table Service Extension (ADR 009, optional). Unset, dev proxies /table to the deployed app in AGS.
  for (const key of ['VITE_LIARS_TABLE_URL', 'VITE_LIARS_TABLE_DEV_TARGET']) {
    const raw = v(key);
    if (!raw) continue;
    if (!isUrl(raw) && !raw.startsWith('/')) add(key, 'ERROR', 'bukan URL valid');
    else add(key, 'OK', raw.startsWith('/') ? raw : isUrl(raw).origin);
  }

  // 4. Confidential client rps-backend (secret: never printed)
  const backendId = v('AB_BACKEND_CLIENT_ID');
  if (!backendId) add('AB_BACKEND_CLIENT_ID', 'ERROR', 'kosong');
  else if (backendId === publicId) add('AB_BACKEND_CLIENT_ID', 'ERROR', 'sama dengan public client; buat client Confidential terpisah');
  else add('AB_BACKEND_CLIENT_ID', 'OK', `confidential client ${mask(backendId)}`);
  add('AB_BACKEND_CLIENT_SECRET', v('AB_BACKEND_CLIENT_SECRET') ? 'OK' : 'ERROR', v('AB_BACKEND_CLIENT_SECRET') ? 'terisi (tidak ditampilkan)' : 'kosong');

  // 5. Secrets must never be exposed to the browser bundle
  const leaked = Object.keys(process.env).filter((k) => k.startsWith('VITE_') && /SECRET|PASSWORD|TOKEN|PRIVATE/i.test(k));
  if (leaked.length) add('VITE_*', 'ERROR', `nama berbau secret ber-prefiks VITE_: ${leaked.join(', ')}`);
  else add('VITE_*', 'OK', 'tidak ada secret dengan prefiks VITE_');

  // 6. Test players (optional, used by --user N)
  let users = 0;
  for (const n of [1, 2, 3]) {
    const u = v(`AB_TEST_USER_${n}_USERNAME`);
    const p = v(`AB_TEST_USER_${n}_PASSWORD`);
    if (u && p) users += 1;
    else if (u || p) add(`AB_TEST_USER_${n}_*`, 'WARN', 'username/password tidak lengkap');
  }
  add('AB_TEST_USER_*', users >= 2 ? 'OK' : 'WARN', `${users} akun uji lengkap (butuh minimal 2 untuk uji multiplayer)`);

  // 7. AMS (ADR 007, optional until Phase 9): rps-ds runs on AMS VMs, rps-ams-tools uploads and registers local servers.
  for (const [label, prefix] of [
    ['rps-ds', 'AB_DS_CLIENT'],
    ['rps-ams-tools', 'AB_AMS_TOOLS_CLIENT'],
  ]) {
    const id = v(`${prefix}_ID`);
    const secret = v(`${prefix}_SECRET`);
    if (!id && !secret) add(`${prefix}_*`, 'WARN', `kosong: ${label} belum dibuat (hanya dibutuhkan untuk AMS)`);
    else if (!id || !secret) add(`${prefix}_*`, 'ERROR', 'ID dan secret harus terisi berdua');
    else if ([publicId, backendId].includes(id)) add(`${prefix}_ID`, 'ERROR', `${label} harus IAM client terpisah dari rps-web dan rps-backend`);
    else add(`${prefix}_*`, 'OK', `confidential client ${mask(id)}, secret terisi (tidak ditampilkan)`);
  }

  // 8. .env must be ignored by git
  try {
    execFileSync('git', ['check-ignore', '-q', '.env'], { cwd: ROOT, stdio: 'ignore' });
    add('.gitignore', 'OK', '.env diabaikan git');
  } catch (err) {
    if (err?.status === 1) add('.gitignore', 'ERROR', '.env TIDAK diabaikan git');
    else add('.gitignore', 'WARN', 'bukan repo git (jalankan git init)');
  }

  const width = Math.max(...rows.map((r) => r.name.length));
  console.log('Hasil validasi .env (nilai secret tidak ditampilkan)\n');
  for (const r of rows) console.log(`[${r.status.padEnd(5)}] ${r.name.padEnd(width)}  ${r.note}`);

  const errors = rows.filter((r) => r.status === 'ERROR').length;
  const warns = rows.filter((r) => r.status === 'WARN').length;
  console.log(`\n${errors} error, ${warns} warning`);
  process.exit(errors ? 1 : 0);
});
