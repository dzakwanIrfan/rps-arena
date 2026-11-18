#!/usr/bin/env node
// Phase 8: try to cheat as test player 1 and record what stops it. Needs `pnpm dev` (backend on :3001).
// Usage: node scripts/cheat-tests.mjs
// Every attempt targets the sandbox namespace from env. Tokens are never printed; only status codes and AGS error codes.
// A line is OK when the cheat was refused for the RIGHT reason, BLOCKED when missing config makes the result meaningless,
// and NOTE when the behaviour is a known, documented gap.
import { baseUrl, env, errorSummary, loadEnv, request, revokeToken, run, userToken } from './lib/ags.mjs';

const BACKEND = 'http://localhost:3001';
const lines = [];
const log = (tag, name, detail) => {
  lines.push(tag);
  console.log(`[${tag}] ${name}: ${detail}`);
};
const bearer = (token) => ({ Authorization: `Bearer ${token}` });
const json = { 'Content-Type': 'application/json' };
const agsCode = (res) => res.data?.errorCode ?? res.data?.code ?? res.data?.error ?? '-';

run(async () => {
  loadEnv();
  const ns = env('AB_NAMESPACE');
  const ags = baseUrl();
  const login = await userToken(1);
  if (!login.accessToken) throw new Error(`test user 1 login failed: ${errorSummary(login.res)}`);
  const token = login.accessToken;
  const me = await request('GET', `${BACKEND}/me`, { headers: bearer(token) });
  const userId = me.data?.userId;
  if (!userId) throw new Error(`backend /me failed (${me.status}); is \`pnpm dev\` running?`);

  // 1 + 4. A move for a session the player is not in, smuggling another userId and an unowned skin.
  const fakeSession = '00000000000000000000000000000000';
  const smuggled = await request('POST', `${BACKEND}/matches/${fakeSession}/moves`, {
    headers: { ...bearer(token), ...json },
    body: JSON.stringify({ move: 'rock', userId: 'someone-else', equippedSkin: 'skin-rock-gold' }),
  });
  if (smuggled.status === 502) log('BLOCKED', 'move into a foreign session', `backend 502 ${agsCode(smuggled)}: rps-backend cannot read sessions yet`);
  else log(smuggled.status === 403 || smuggled.status === 404 ? 'OK' : 'FAIL', 'move into a foreign session', `backend ${smuggled.status} ${agsCode(smuggled)}`);

  // 2 (schema half). A move outside rock/paper/scissors never reaches the referee.
  const lizard = await request('POST', `${BACKEND}/matches/${fakeSession}/moves`, { headers: { ...bearer(token), ...json }, body: JSON.stringify({ move: 'lizard' }) });
  log(lizard.status === 400 ? 'OK' : 'FAIL', 'move "lizard"', `backend ${lizard.status}`);

  // 3. Raise rps-wins with the player's own token.
  const stat = await request('PUT', `${ags}/social/v2/public/namespaces/${ns}/users/${userId}/statitems/value/bulk`, {
    headers: { ...bearer(token), ...json },
    body: JSON.stringify([{ statCode: 'rps-wins', updateStrategy: 'INCREMENT', value: 100 }]),
  });
  const item = Array.isArray(stat.data) ? stat.data[0] : undefined;
  const itemCode = item?.details?.errorCode ?? item?.errorCode ?? '-';
  if (item?.success === true) log('FAIL', 'player raises rps-wins', 'AGS accepted the increment');
  else if (String(itemCode) === '12241' || String(agsCode(stat)) === '12241') log('BLOCKED', 'player raises rps-wins', `refused, but because the stat does not exist yet (12241), not because it is Set By Server`);
  else log('OK', 'player raises rps-wins', `HTTP ${stat.status}, item success=${item?.success}, code ${itemCode}`);

  // Extra. Credit coins to yourself through the admin wallet endpoint.
  const credit = await request('PUT', `${ags}/platform/admin/namespaces/${ns}/users/${userId}/wallets/RPSC/credit`, {
    headers: { ...bearer(token), ...json },
    body: JSON.stringify({ amount: 1000, source: 'REWARD', reason: 'cheat test' }),
  });
  log(credit.status === 401 || credit.status === 403 ? 'OK' : 'FAIL', 'player credits own wallet', `AGS ${credit.status} ${agsCode(credit)}`);

  // 5. Buy the skin for 1 coin.
  const offer = await request('GET', `${ags}/platform/public/namespaces/${ns}/items/bySku?sku=skin-rock-gold`, { headers: bearer(token) });
  if (offer.status !== 200) log('BLOCKED', 'order with a forged price', `skin-rock-gold not in the published store (AGS ${offer.status} ${agsCode(offer)})`);
  else {
    const order = await request('POST', `${ags}/platform/public/namespaces/${ns}/users/${userId}/orders`, {
      headers: { ...bearer(token), ...json },
      body: JSON.stringify({ itemId: offer.data.itemId, quantity: 1, price: 1, discountedPrice: 1, currencyCode: 'RPSC' }),
    });
    log(order.status >= 400 ? 'OK' : 'FAIL', 'order with a forged price', `AGS ${order.status} ${agsCode(order)}`);
  }

  // 6. Revoke the token, then use it: AGS checks revocation, the backend verifies the signature locally.
  const revoked = await revokeToken(token);
  if (revoked.status !== 200) throw new Error(`revoke failed (${revoked.status})`);
  // Revocation is eventually consistent: a token that was just used can still pass for a moment. Poll for up to 15 s.
  const revokedAt = Date.now();
  let agsStatus = 0;
  while (Date.now() - revokedAt < 15_000) {
    agsStatus = (await request('GET', `${ags}/iam/v3/public/users/me`, { headers: bearer(token) })).status;
    if (agsStatus === 401) break;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  log(agsStatus === 401 ? 'OK' : 'FAIL', 'revoked token at AGS', `AGS ${agsStatus} after ${((Date.now() - revokedAt) / 1000).toFixed(1)} s`);
  const backendAfter = await request('GET', `${BACKEND}/me`, { headers: bearer(token) });
  log(backendAfter.status === 200 ? 'NOTE' : 'OK', 'revoked token at the backend', `backend ${backendAfter.status}${backendAfter.status === 200 ? ' (JWKS check is local, so revocation is not seen until exp)' : ''}`);

  console.log(`\n${lines.filter((t) => t === 'OK').length} OK · ${lines.filter((t) => t === 'BLOCKED').length} BLOCKED · ${lines.filter((t) => t === 'NOTE').length} NOTE · ${lines.filter((t) => t === 'FAIL').length} FAIL`);
  if (lines.includes('FAIL')) process.exitCode = 1;
});
