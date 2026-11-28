#!/usr/bin/env node
// Phase 8: try to cheat with the test players and record what stops each attempt. Needs `pnpm dev` (backend on :3001).
// Usage: node scripts/cheat-tests.mjs
// Players 1 and 2 get a REAL game session through Matchmaking v2 (REST, like the client); player 3 is the outsider.
// Every attempt targets the sandbox namespace from env. Tokens are never printed; only status codes and error codes.
// OK = refused for the RIGHT reason · FAIL = the cheat worked or was refused for the wrong reason ·
// BLOCKED = missing config makes the result meaningless · NOTE = a known, documented gap.
import { baseUrl, env, errorSummary, loadEnv, request, revokeToken, run, ScriptError, serverToken, userToken } from './lib/ags.mjs';

const BACKEND = 'http://localhost:3001';
const lines = [];
const log = (tag, name, detail) => {
  lines.push(tag);
  console.log(`[${tag}] ${name}: ${detail}`);
};
const bearer = (token) => ({ Authorization: `Bearer ${token}` });
const json = { 'Content-Type': 'application/json' };
const codeOf = (res) => res.data?.errorCode ?? res.data?.code ?? res.data?.error ?? '-';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function player(n) {
  const login = await userToken(n);
  if (!login.accessToken) throw new ScriptError(`test user ${n} login failed: ${errorSummary(login.res)}`);
  const me = await request('GET', `${BACKEND}/me`, { headers: bearer(login.accessToken) });
  if (!me.data?.userId) throw new ScriptError(`backend /me failed (${me.status}); is \`pnpm dev\` running?`);
  return { token: login.accessToken, userId: me.data.userId };
}

// ADR 012: every move names its round; round 1 unless the attempt says otherwise.
const rematch = (p, sessionId, body) =>
  request('POST', `${BACKEND}/matches/${sessionId}/rematch`, { headers: { ...bearer(p.token), ...json }, body: JSON.stringify(body) });
const move = (p, sessionId, body) =>
  request('POST', `${BACKEND}/matches/${sessionId}/moves`, { headers: { ...bearer(p.token), ...json }, body: JSON.stringify({ round: 1, ...body }) });

run(async () => {
  loadEnv();
  const ns = env('AB_NAMESPACE');
  const ags = baseUrl();
  const [p1, p2, outsider] = [await player(1), await player(2), await player(3)];

  // A real 1v1 session: both players queue in rps-quick, exactly like the Quick Match button.
  const mm = `${ags}/match2/v1/namespaces/${ns}/match-tickets`;
  const tickets = [];
  for (const p of [p1, p2]) {
    const t = await request('POST', mm, { headers: { ...bearer(p.token), ...json }, body: JSON.stringify({ matchPool: 'rps-quick', attributes: {}, latencies: {} }) });
    if (!t.data?.matchTicketID) throw new ScriptError(`match ticket failed (${t.status} ${codeOf(t)}); run \`pnpm ags:setup\``);
    tickets.push({ p, id: t.data.matchTicketID });
  }
  let sessionId = null;
  for (let i = 0; i < 45 && !sessionId; i++) {
    await wait(2_000);
    const t = await request('GET', `${mm}/${tickets[0].id}`, { headers: bearer(p1.token) });
    if (t.data?.matchFound && t.data.sessionID) sessionId = t.data.sessionID;
  }
  if (!sessionId) {
    for (const t of tickets) await request('DELETE', `${mm}/${t.id}`, { headers: bearer(t.p.token) });
    throw new ScriptError('no match within 90 s (same limit as e2e-match.mjs)');
  }
  console.log(`[INFO] players 1 and 2 matched into session ${sessionId.slice(0, 8)}…\n`);

  // 1. The outsider sends a move into that session, smuggling player 1's userId.
  const foreign = await move(outsider, sessionId, { move: 'rock', userId: p1.userId });
  log(foreign.status === 403 && codeOf(foreign) === 'not_a_member' ? 'OK' : 'FAIL', 'outsider moves in a real session (userId smuggled)', `backend ${foreign.status} ${codeOf(foreign)}`);

  // 4. Player 2 names a skin they never bought (for the right move, so only ownership can stop it).
  const skin = await move(p2, sessionId, { move: 'rock', equippedSkin: 'skin-rock-gold' });
  log(skin.status === 403 && codeOf(skin) === 'skin_not_owned' ? 'OK' : 'FAIL', 'player 2 uses a skin they do not own', `backend ${skin.status} ${codeOf(skin)}`);

  // 4b. A skin drawn for another move (ADR 006): paper wearing a scissors skin would show the wrong object on the
  //     opponent's result card. Refused before any entitlement lookup.
  const wrongMove = await move(p2, sessionId, { move: 'paper', equippedSkin: 'skin-scissors-crab' });
  log(wrongMove.status === 400 && codeOf(wrongMove) === 'skin_wrong_move' ? 'OK' : 'FAIL', 'player 2 sends paper with a scissors skin', `backend ${wrongMove.status} ${codeOf(wrongMove)}`);

  // 2. Player 1 moves, then tries to change their mind.
  const first = await move(p1, sessionId, { move: 'rock' });
  const second = await move(p1, sessionId, { move: 'paper' });
  log(first.status === 200 && second.status === 409 ? 'OK' : 'FAIL', 'player 1 sends a second move', `first ${first.status}, second ${second.status} ${codeOf(second)}`);

  // 2b (ADR 012). Player 2 aims a move at a round that has not started: the referee only takes the current round.
  const future = await move(p2, sessionId, { move: 'paper', round: 2 });
  log(future.status === 409 && codeOf(future) === 'stale_round' ? 'OK' : 'FAIL', 'player 2 sends a move for round 2 while round 1 runs', `backend ${future.status} ${codeOf(future)}`);

  // 2 (schema half). A move outside rock/paper/scissors never reaches the referee.
  const lizard = await move(p2, sessionId, { move: 'lizard' });
  log(lizard.status === 400 ? 'OK' : 'FAIL', 'move "lizard"', `backend ${lizard.status}`);

  // Finish the match honestly so the session does not linger.
  const last = await move(p2, sessionId, { move: 'paper' });
  log(last.status === 200 ? 'OK' : 'FAIL', 'player 2 finishes the match without the skin', `backend ${last.status}`);

  // 7 (ADR 012). Rematch: only the two players can ask, only for the round that just ended, and only both together
  //    start the next round.
  const outsiderAsk = await rematch(outsider, sessionId, { round: 1, intent: 'request' });
  log(outsiderAsk.status === 403 && codeOf(outsiderAsk) === 'not_a_member' ? 'OK' : 'FAIL', 'outsider asks for a rematch', `backend ${outsiderAsk.status} ${codeOf(outsiderAsk)}`);
  const forged = await rematch(p1, sessionId, { round: 5, intent: 'request' });
  log(forged.status === 409 && codeOf(forged) === 'stale_round' ? 'OK' : 'FAIL', 'player 1 asks for a rematch after a forged round', `backend ${forged.status} ${codeOf(forged)}`);
  const ask1 = await rematch(p1, sessionId, { round: 1, intent: 'request' });
  const ask2 = await rematch(p1, sessionId, { round: 1, intent: 'request' });
  log(ask2.status === 200 && ask2.data?.round === 1 && ask2.data?.rematch?.state === 'offered_by_you' ? 'OK' : 'FAIL', 'player 1 alone tries to start round 2 (asks twice)', `backend ${ask1.status}/${ask2.status}, round ${ask2.data?.round}, offer ${ask2.data?.rematch?.state}`);
  const early = await move(p2, sessionId, { move: 'rock', round: 2 });
  log(early.status === 409 && codeOf(early) === 'stale_round' ? 'OK' : 'FAIL', 'player 2 moves in round 2 before both agreed', `backend ${early.status} ${codeOf(early)}`);
  const back = await rematch(p1, sessionId, { round: 1, intent: 'withdraw' });
  log(back.status === 200 && back.data?.rematch?.ended?.reason === 'cancelled' ? 'OK' : 'FAIL', 'player 1 takes the offer back', `backend ${back.status} ${back.data?.rematch?.ended?.reason ?? '-'}`);

  // The refused skin is evidence in an admin record: the server can read it, the player can neither read nor edit it.
  await wait(1_500);
  const server = await serverToken();
  const seen = await request('GET', `${ags}/cloudsave/v1/admin/namespaces/${ns}/users/${p2.userId}/adminrecords/rps-integrity`, { headers: bearer(server.accessToken) });
  const recorded = Number(seen.data?.value?.rejected?.skin_not_owned ?? 0) > 0;
  const recordedWrongMove = Number(seen.data?.value?.rejected?.skin_wrong_move ?? 0) > 0;
  const hidden = await request('GET', `${ags}/cloudsave/v1/namespaces/${ns}/users/${p2.userId}/records/rps-integrity`, { headers: bearer(p2.token) });
  log(recorded && recordedWrongMove && hidden.status === 404 ? 'OK' : 'FAIL', 'refused skins are recorded in rps-integrity, hidden from the player', `server sees skin_not_owned: ${recorded}, skin_wrong_move: ${recordedWrongMove} · player read ${hidden.status}`);

  // 3. Raise rps-wins with the player's own token.
  const stat = await request('PUT', `${ags}/social/v2/public/namespaces/${ns}/users/${p1.userId}/statitems/value/bulk`, {
    headers: { ...bearer(p1.token), ...json },
    body: JSON.stringify([{ statCode: 'rps-wins', updateStrategy: 'INCREMENT', value: 100 }]),
  });
  const item = Array.isArray(stat.data) ? stat.data[0] : undefined;
  const itemCode = item?.details?.errorCode ?? item?.errorCode ?? codeOf(stat);
  if (item?.success === true) log('FAIL', 'player raises rps-wins', 'AGS accepted the increment');
  else if (String(itemCode) === '12241' || String(itemCode) === '12243') log('BLOCKED', 'player raises rps-wins', `refused only because the stat does not exist (${itemCode})`);
  else log('OK', 'player raises rps-wins', `HTTP ${stat.status}, success=${item?.success ?? '-'}, code ${itemCode}`);

  // Credit coins to yourself through the admin wallet endpoint.
  const credit = await request('PUT', `${ags}/platform/admin/namespaces/${ns}/users/${p1.userId}/wallets/RPSC/credit`, {
    headers: { ...bearer(p1.token), ...json },
    body: JSON.stringify({ amount: 1000, source: 'REWARD', reason: 'cheat test' }),
  });
  log(credit.status === 401 || credit.status === 403 ? 'OK' : 'FAIL', 'player credits own wallet', `AGS ${credit.status} ${codeOf(credit)}`);

  // 5. Buy the skin for 1 coin (player 2, who does not own it).
  const offer = await request('GET', `${ags}/platform/public/namespaces/${ns}/items/bySku?sku=skin-rock-gold`, { headers: bearer(p2.token) });
  if (offer.status !== 200) log('BLOCKED', 'order with a forged price', `skin-rock-gold not in the published store (AGS ${offer.status} ${codeOf(offer)})`);
  else {
    const order = await request('POST', `${ags}/platform/public/namespaces/${ns}/users/${p2.userId}/orders`, {
      headers: { ...bearer(p2.token), ...json },
      body: JSON.stringify({ itemId: offer.data.itemId, quantity: 1, price: 1, discountedPrice: 1, currencyCode: 'RPSC' }),
    });
    log(order.status >= 400 ? 'OK' : 'FAIL', 'order with a forged price (1 RPSC instead of 50)', `AGS ${order.status} ${codeOf(order)}`);
  }

  // Leave the session before the revoke below: AGS keeps both players JOINED otherwise, and a backend restart forgets
  // that the round ended, so the next sign-in would adopt it as an unfinished duel (seen in e2e-all, 2026-11-28).
  const leaveSession = (p) => request('DELETE', `${ags}/session/v1/public/namespaces/${ns}/gamesessions/${sessionId}/leave`, { headers: bearer(p.token) });
  const left = [await leaveSession(p1), await leaveSession(p2)].map((r) => r.status);
  console.log(`[INFO] players 1 and 2 left the session (${left.join(', ')})`);

  // 6. Revoke the token, then use it: AGS checks revocation, the backend verifies the signature locally.
  const revoked = await revokeToken(p1.token);
  if (revoked.status !== 200) throw new ScriptError(`revoke failed (${revoked.status})`);
  // Revocation is eventually consistent: a token that was just used can still pass for a moment. Poll for up to 15 s.
  const revokedAt = Date.now();
  let agsStatus = 0;
  while (Date.now() - revokedAt < 15_000) {
    agsStatus = (await request('GET', `${ags}/iam/v3/public/users/me`, { headers: bearer(p1.token) })).status;
    if (agsStatus === 401) break;
    await wait(1_000);
  }
  log(agsStatus === 401 ? 'OK' : 'FAIL', 'revoked token at AGS', `AGS ${agsStatus} after ${((Date.now() - revokedAt) / 1000).toFixed(1)} s`);
  // The backend learns about revocations from IAM's revocation list, refreshed every 30 s (ADR 005).
  let backendAfter = null;
  while (Date.now() - revokedAt < 45_000) {
    backendAfter = await request('GET', `${BACKEND}/me`, { headers: bearer(p1.token) });
    if (backendAfter.status === 401) break;
    await wait(2_000);
  }
  log(
    backendAfter?.status === 401 && codeOf(backendAfter) === 'token_revoked' ? 'OK' : 'FAIL',
    'revoked token at the backend',
    `backend ${backendAfter?.status} ${codeOf(backendAfter ?? {})} after ${((Date.now() - revokedAt) / 1000).toFixed(1)} s`,
  );
  // Bloom filters can report false positives; a fresh, unrevoked token must still pass.
  const fresh = await player(1);
  const freshMe = await request('GET', `${BACKEND}/me`, { headers: bearer(fresh.token) });
  log(freshMe.status === 200 ? 'OK' : 'FAIL', 'a fresh token is not mistaken for a revoked one', `backend ${freshMe.status}`);

  const count = (tag) => lines.filter((t) => t === tag).length;
  console.log(`\n${count('OK')} OK · ${count('BLOCKED')} BLOCKED · ${count('NOTE')} NOTE · ${count('FAIL')} FAIL`);
  if (count('FAIL') > 0) process.exitCode = 1;
});
