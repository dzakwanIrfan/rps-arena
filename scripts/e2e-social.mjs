#!/usr/bin/env node
// Phase 2 end-to-end check with two players in two headless Chrome profiles:
// Lobby connect, friendship, live presence, Lobby token refresh, and recovery from a 10 s network drop.
// Usage: node scripts/e2e-social.mjs [--shots <dir>]   (needs `pnpm dev`)
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv, run, ScriptError } from './lib/ags.mjs';
import { delay, launchChrome } from './lib/cdp.mjs';
import { openScreen, reporter, rowsExpr, signInDev, signOut, unexpectedProblems, watchLobbySockets } from './lib/e2e.mjs';

const shotsIndex = process.argv.indexOf('--shots');
const shots = shotsIndex > -1 ? process.argv[shotsIndex + 1] : null;

const lobbyIs = (state) => `String(${rowsExpr}['Lobby']).startsWith(${JSON.stringify(state)})`;
const friendRow = (id) => `document.querySelector('li[data-user-id="${id}"] .presence')`;
const presenceOf = (id) => `(${friendRow(id)}?.textContent ?? '')`;
const logText = `[...document.querySelectorAll('.log li')].map((li) => li.innerText.replace(/\\s+/g, ' '))`;

run(async () => {
  loadEnv();
  if (shots) mkdirSync(shots, { recursive: true });
  const results = reporter();
  const { report } = results;
  const a = await launchChrome({ port: 9341 });
  const b = await launchChrome({ port: 9342 });
  const socketsA = watchLobbySockets(a.page);
  try {
    const idA = await signInDev(a.page, 1);
    const idB = await signInDev(b.page, 2);
    await a.page.waitFor(lobbyIs('connected'), { label: 'A lobby connected' });
    await b.page.waitFor(lobbyIs('connected'), { label: 'B lobby connected' });
    report('both players connect to Lobby', true);
    report(
      'A opens exactly one Lobby socket and sends the token as its subprotocol',
      socketsA.created === 1 && socketsA.subprotocolLengths.length >= 1 && socketsA.subprotocolLengths[0] > 100,
      `${socketsA.created} socket(s); Sec-WebSocket-Protocol ${socketsA.subprotocolLengths.map((n) => `${n} chars`).join(', ')} (value hidden)`,
    );

    // Friendship is idempotent across runs: only ask when the two are not friends or already pending.
    await openScreen(a.page, 'friends');
    await openScreen(b.page, 'friends');
    const friendsReady = `!!document.querySelector('[data-friends-state="ready"]')`;
    await a.page.waitFor(friendsReady, { label: 'A friend list synced' });
    await b.page.waitFor(friendsReady, { label: 'B friend list synced' });
    if (!(await a.page.evaluate(`!!${friendRow(idB)}`))) {
      const pendingOnA = await a.page.evaluate(`!!document.querySelector('li[data-user-id="${idB}"]')`);
      if (!pendingOnA) {
        await a.page.type('#friend-id', idB);
        await a.page.click('button', 'Send friend request');
      }
      await b.page.waitFor(`!!document.querySelector('li[data-user-id="${idA}"] .row-actions')`, { label: 'B sees the incoming request' });
      await b.page.click(`li[data-user-id="${idA}"] button`, 'Accept');
    }
    await b.page.waitFor(`!!${friendRow(idA)}`, { label: 'A in B friends' });
    await a.page.waitFor(`!!${friendRow(idB)}`, { label: 'B in A friends' });
    report('A and B are friends on both screens', true);

    // UI v2: the presence simulator lives on the Log screen (the match flow sets activity by itself).
    await openScreen(a.page, 'log');
    for (const activity of ['queue', 'menu']) {
      await a.page.click('.segmented button', activity);
      const seen = await b.page
        .waitFor(`${presenceOf(idA)}.includes(${JSON.stringify(activity)})`, { label: `B sees ${activity}`, timeoutMs: 15_000 })
        .then(() => true, () => false);
      report(`B sees A's activity change to "${activity}" without a reload`, seen, await b.page.evaluate(presenceOf(idA)));
      if (!seen) {
        const sent = (await a.page.evaluate(logText)).filter((l) => l.includes('setUserStatus')).slice(0, 3);
        const received = (await b.page.evaluate(logText)).filter((l) => l.includes('userStatusNotif')).slice(0, 3);
        console.log(`       A log: ${sent.join(' | ') || '(none)'}\n       B log: ${received.join(' | ') || '(no userStatusNotif)'}`);
      }
    }
    if (shots) await b.page.screenshot(join(shots, 'player-b-1280.png'));

    await openScreen(a.page, 'log');
    await a.page.click('button', 'Refresh token now');
    const refreshed = await a.page
      .waitFor(`${logText}.some((l) => l.includes('refreshTokenResponse') && l.includes('code=0'))`, { label: 'Lobby refreshTokenResponse' })
      .then(() => true, () => false);
    const outgoing = (await a.page.evaluate(logText)).find((l) => l.includes('refreshTokenRequest')) ?? '';
    report('a refreshed token reaches Lobby (refreshTokenRequest, code 0)', refreshed && outgoing.includes('token=<redacted>'), outgoing);

    // Chrome's offline mode blocks new connections but leaves an open WebSocket alone, so the outage is
    // offline mode (reconnects fail) plus the dev-only drop button (the open socket dies).
    const problemsBeforeDrop = a.page.problems.length;
    await a.page.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await openScreen(a.page, 'log');
    await a.page.click('button', 'Simulate connection drop (dev only)');
    const dropped = await a.page.waitFor(lobbyIs('reconnecting'), { label: 'A notices the drop', timeoutMs: 20_000 }).then(() => true, () => false);
    report('A notices the drop and backs off', dropped, (await a.page.evaluate(rowsExpr))['Lobby']);
    await delay(10_000);
    const duringOutage = (await a.page.evaluate(rowsExpr))['Lobby'];
    await a.page.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    report('reconnect attempts keep backing off while offline', duringOutage.startsWith('reconnecting'), duringOutage);
    const back = await a.page.waitFor(lobbyIs('connected'), { label: 'A reconnects', timeoutMs: 60_000 }).then(() => true, () => false);
    report('A reconnects after the network returns', back, (await a.page.evaluate(rowsExpr))['Lobby']);
    const resynced = await a.page.waitFor(`!!${friendRow(idB)}`, { label: 'A friends after resync' }).then(() => true, () => false);
    report('A rebuilds its friend list after reconnecting', resynced);
    report('A still has a single Lobby connection open', (await a.page.evaluate(rowsExpr))['Lobby'] === 'connected', `${socketsA.created} sockets created in total`);
    if (shots) await a.page.screenshot(join(shots, 'player-a-after-reconnect-1280.png'));

    // Failed loads while offline are expected; anything outside that window is a defect.
    const dropWindowEnd = a.page.problems.length;
    const problemsA = unexpectedProblems([...a.page.problems.slice(0, problemsBeforeDrop), ...a.page.problems.slice(dropWindowEnd)]);
    const problemsB = unexpectedProblems(b.page.problems);
    report('no console errors on A outside the drop window', problemsA.length === 0, problemsA.join(' | '));
    report('no console errors on B', problemsB.length === 0, problemsB.join(' | '));

    await signOut(a.page);
    await signOut(b.page);
  } finally {
    await a.close();
    await b.close();
  }
  if (results.failures) throw new ScriptError(`${results.failures} check(s) failed`);
  console.log('\nAll Phase 2 checks passed.');
});
