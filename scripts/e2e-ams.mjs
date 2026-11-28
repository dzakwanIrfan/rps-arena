#!/usr/bin/env node
// ADR 007 end-to-end check: two players switch the Match server to AMS, Quick Match into rps-quick-ams, and play on
// the dedicated server Session claimed for them. Proves the claim, the direct client-to-server calls, the hidden
// first move, and both verdicts.
// Usage: node scripts/e2e-ams.mjs --local    while `pnpm ams:local` runs (server reported as localhost)
//        node scripts/e2e-ams.mjs --cloud    with the AMS fleet active (server reported as a public IP)
// Needs `pnpm dev`, the rps-duel-ams template and rps-quick-ams pool. Exit 2 = BLOCKED (no server claimed in time).
import { loadEnv, run, ScriptError } from './lib/ags.mjs';
import { launchChrome } from './lib/cdp.mjs';
import { bothInSession, dumpState, leaveDuelIfAny, lobbyConnected, openScreen, playDuel, rematchIs, reportConsole, reporter, roundIs, rowsExpr, signInDev, signOut } from './lib/e2e.mjs';

const mode = process.argv.includes('--cloud') ? 'cloud' : process.argv.includes('--local') ? 'local' : null;
const referee = `document.querySelector('[data-match-phase]')?.dataset.referee`;
const serverSetting = `document.querySelector('[data-match-server]')?.dataset.matchServer`;

async function useMatchServer(page, wanted) {
  await openScreen(page, 'log');
  await page.waitFor(`${serverSetting} !== undefined`, { label: 'Match server card' });
  if ((await page.evaluate(serverSetting)) !== wanted) await page.click('[data-match-server] button', 'AMS dedicated server');
  await page.waitFor(`${serverSetting} === ${JSON.stringify(wanted)}`, { label: `Match server ${wanted}` });
}

run(async () => {
  if (!mode) throw new ScriptError('pass --local (with pnpm ams:local running) or --cloud (with the fleet active)');
  loadEnv();
  const results = reporter();
  const { report } = results;
  const a = await launchChrome({ port: 9401 });
  const b = await launchChrome({ port: 9402 });
  try {
    await signInDev(a.page, 1);
    await signInDev(b.page, 2);
    for (const page of [a.page, b.page]) await useMatchServer(page, 'ams');
    for (const page of [a.page, b.page]) await openScreen(page, 'arena');
    await a.page.waitFor(lobbyConnected, { label: 'A lobby' });
    await b.page.waitFor(lobbyConnected, { label: 'B lobby' });

    await a.page.click('button', 'Find a Quick Match');
    await b.page.click('button', 'Find a Quick Match');
    await bothInSession(results, a.page, b.page);

    // AMS: Session claims a server with claim key rps-arena-v1; each client waits for StatusV2 AVAILABLE.
    const claimed = await Promise.all(
      [a.page, b.page].map((page, i) =>
        page.waitFor(`${referee} === 'server' || ${referee} === 'failed' ? ${referee} : null`, { label: `${'AB'[i]} server`, timeoutMs: 180_000 }).catch(() => 'timeout'),
      ),
    );
    if (claimed.some((r) => r !== 'server')) {
      await dumpState([['A', a.page], ['B', b.page]]);
      console.log(`[BLOCKED] no dedicated server became AVAILABLE (A ${claimed[0]}, B ${claimed[1]}). Check pnpm ams:local or the fleet buffer.`);
      process.exitCode = 2;
      return;
    }
    await openScreen(a.page, 'log');
    const where = (await a.page.evaluate(rowsExpr))['Current referee'] ?? '';
    await openScreen(a.page, 'arena');
    const local = where.includes('localhost');
    report(`Session claimed an AMS server (${mode})`, where.startsWith('AMS server') && (mode === 'local' ? local : !local), where);

    await playDuel(results, a.page, b.page, { moveA: 'paper', moveB: 'rock' });

    // SECURITY: the moves went to the claimed server, never to the local backend's /api/matches.
    const moves = (page) => page.network.filter((r) => r.method === 'POST' && r.url.includes('/matches/') && r.url.endsWith('/moves'));
    const toServer = [a.page, b.page].every((page) => moves(page).length > 0 && moves(page).every((r) => !r.url.includes('/api/matches') && r.status === 200));
    report('both moves went straight to the dedicated server', toServer, moves(a.page).map((r) => `${r.url.split('/matches/')[0]} ${r.status}`).join(', '));

    // ADR 012 (phase 4): a rematch is round 2 of the same session on the same dedicated server.
    const session = (await a.page.evaluate(rowsExpr))['Session ID'];
    await Promise.all([a.page, b.page].map((page) => page.waitFor(rematchIs('idle'), { label: 'Play again open', timeoutMs: 20_000 })));
    await a.page.click('button', 'Play again');
    await b.page.waitFor(rematchIs('incoming'), { label: 'B sees the offer', timeoutMs: 15_000 });
    await b.page.click('button', 'Accept rematch');
    await Promise.all([a.page, b.page].map((page) => page.waitFor(roundIs(2), { label: 'round 2', timeoutMs: 20_000 })));
    report('a rematch opens round 2 of the same session', (await a.page.evaluate(rowsExpr))['Session ID'] === session, session.slice(0, 8));
    await playDuel(results, a.page, b.page, { moveA: 'scissors', moveB: 'paper' });
    const sameServer = [a.page, b.page].every((page) => moves(page).length >= 2 && moves(page).every((r) => !r.url.includes('/api/matches') && r.status === 200));
    const rematches = (page) => page.network.filter((r) => r.method === 'POST' && r.url.endsWith('/rematch'));
    report(
      'round 2 is refereed by the same dedicated server',
      sameServer && [a.page, b.page].every((page) => rematches(page).every((r) => !r.url.includes('/api/') && r.status === 200)),
      `${moves(a.page).length + moves(b.page).length} moves, ${rematches(a.page).length + rematches(b.page).length} rematch calls`,
    );

    reportConsole(results, [['A', a.page], ['B', b.page]]);
    await leaveDuelIfAny(a.page);
    await leaveDuelIfAny(b.page);
  } catch (err) {
    await dumpState([['A', a.page], ['B', b.page]]);
    throw err;
  } finally {
    // Leave both browsers' setting on the default, whatever happened above.
    for (const page of [a.page, b.page]) await useMatchServer(page, 'backend').catch(() => undefined);
    await signOut(a.page).catch(() => undefined);
    await signOut(b.page).catch(() => undefined);
    await a.close();
    await b.close();
  }
  if (results.failures) throw new ScriptError(`${results.failures} check(s) failed`);
  if (!process.exitCode) console.log('\nAll AMS checks passed.');
});
