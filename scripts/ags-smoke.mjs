#!/usr/bin/env node
// Smoke test AGS IAM without printing tokens.
// Usage: pnpm smoke                 -> JWKS + server token (rps-backend)
//        pnpm smoke --user 1     -> + test player login, refresh, revoke (rps-web)
import {
  ScriptError,
  baseUrl,
  decodeJwt,
  errorSummary,
  loadEnv,
  mask,
  minutesLeft,
  refreshUserToken,
  request,
  revokeToken,
  run,
  serverToken,
  userToken,
} from './lib/ags.mjs';

const args = process.argv.slice(2);
const userIdx = args.indexOf('--user');
const userN = userIdx >= 0 ? Number(args[userIdx + 1]) : null;

let failures = 0;
const ok = (msg) => console.log(`[OK]   ${msg}`);
const bad = (msg) => {
  failures += 1;
  console.log(`[FAIL] ${msg}`);
};
const info = (msg) => console.log(`[INFO] ${msg}`);

run(async () => {
  if (userIdx >= 0 && ![1, 2, 3].includes(userN)) throw new ScriptError('Pakai --user 1, --user 2, atau --user 3');
  loadEnv();
  const base = baseUrl();
  const ns = process.env.AB_NAMESPACE;
  info(`Environment ${new URL(base).host}, namespace ${ns}`);

  // 1) JWKS: public keys used to verify JWT signatures
  const jwks = await request('GET', `${base}/iam/v3/oauth/jwks`);
  if (jwks.ok && Array.isArray(jwks.data?.keys) && jwks.data.keys.length > 0) {
    ok(`JWKS tersedia: ${jwks.data.keys.length} key (${jwks.ms} ms)`);
  } else {
    bad(`JWKS gagal: HTTP ${jwks.status} ${errorSummary(jwks)}`);
  }

  // 2) Confidential client: client_credentials
  const server = await serverToken();
  if (server.res.ok && server.accessToken) {
    const c = decodeJwt(server.accessToken) ?? {};
    const perms = Array.isArray(c.permissions) ? c.permissions.length : 'n/a';
    ok(`Token server (rps-backend) diterbitkan, expires_in ${server.expiresIn}s, token <redacted>`);
    info(`  claims: client_id=${mask(c.client_id)} namespace=${c.namespace ?? 'n/a'} permissions=${perms} sisa=${minutesLeft(c.exp)}`);
    if (c.namespace && ns && c.namespace !== ns) {
      info(`  catatan: claim namespace (${c.namespace}) berbeda dari AB_NAMESPACE (${ns}); cek namespace IAM client`);
    }
  } else {
    bad(`Token server gagal: HTTP ${server.res.status} ${errorSummary(server.res)}`);
    info(
      server.res.status === 0
        ? '  cek AB_BASE_URL dan koneksi jaringan/VPN'
        : '  cek AB_BACKEND_CLIENT_ID/SECRET dan bahwa client bertipe Confidential',
    );
  }

  // 3) Optional: test player token lifecycle with the public client
  if (userN) {
    const user = await userToken(userN);
    if (!user.res.ok || !user.accessToken) {
      bad(`Login test user ${userN} gagal: HTTP ${user.res.status} ${errorSummary(user.res)}`);
      info('  jika environment menolak password grant, login lewat UI (PKCE) saja');
    } else {
      const c = decodeJwt(user.accessToken) ?? {};
      ok(`Login test user ${userN}: userId=${c.sub ?? 'n/a'} namespace=${c.namespace ?? 'n/a'} sisa=${minutesLeft(c.exp)}`);
      info(`  refresh token ${user.refreshToken ? 'diterima' : 'TIDAK diterima'} (nilai tidak ditampilkan)`);

      let access = user.accessToken;
      if (user.refreshToken) {
        const r = await refreshUserToken(user.refreshToken);
        if (r.res.ok && r.accessToken) {
          access = r.accessToken;
          ok(`Refresh berhasil; access token baru ${r.accessToken !== user.accessToken ? 'berbeda' : 'SAMA'} dari yang lama`);
        } else {
          bad(`Refresh gagal: HTTP ${r.res.status} ${errorSummary(r.res)}`);
        }
      }

      const me = await request('GET', `${base}/iam/v3/public/users/me`, { headers: { Authorization: `Bearer ${access}` } });
      if (me.ok) ok(`GET /iam/v3/public/users/me dengan token aktif: HTTP ${me.status}`);
      else bad(`GET /iam/v3/public/users/me: HTTP ${me.status} ${errorSummary(me)}`);

      const rv = await revokeToken(access);
      if (rv.ok) ok(`Revoke token: HTTP ${rv.status}`);
      else bad(`Revoke gagal: HTTP ${rv.status} ${errorSummary(rv)}`);

      const after = await request('GET', `${base}/iam/v3/public/users/me`, { headers: { Authorization: `Bearer ${access}` } });
      info(`Setelah revoke, /users/me -> HTTP ${after.status} (401 = revocation langsung berlaku; 200 = ada cache, catat di journal)`);
    }
  }

  console.log(failures ? `\n${failures} langkah gagal` : '\nSemua langkah lolos');
  process.exit(failures ? 1 : 0);
});
