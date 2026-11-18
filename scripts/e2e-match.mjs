#!/usr/bin/env node
// Phase 3+ end-to-end check with two players: cancel a ticket, Quick Match both into one game session, play a round,
// then close a queued tab and prove its ticket did not stay behind.
// Usage: node scripts/e2e-match.mjs   (needs `pnpm dev` and `pnpm ags:setup`)
// Exit code 2 means BLOCKED: AGS reports missing configuration, so the run proves nothing about the code yet.
import { loadEnv, run, ScriptError } from './lib/ags.mjs';
import { delay, launchChrome } from './lib/cdp.mjs';
import {
  bothInSession,
  dumpState,
  leaveDuelIfAny,
  lobbyConnected,
  matchError,
  phaseIs,
  playDuel,
  reportConsole,
  reporter,
  signInDev,
  signOut,
} from './lib/e2e.mjs';

const ticketDeletes = (page) => page.network.filter((r) => r.method === 'DELETE' && r.url.includes('/match-tickets/'));

run(async () => {
  loadEnv();
  const results = reporter();
  const { report } = results;
  const a = await launchChrome({ port: 9351 });
  const b = await launchChrome({ port: 9352 });
  try {
    await signInDev(a.page, 1);
    await signInDev(b.page, 2);
    await a.page.waitFor(lobbyConnected, { label: 'A lobby' });
    await b.page.waitFor(lobbyConnected, { label: 'B lobby' });

    // 1. A queues alone, then cancels: the ticket must be deleted, not left behind.
    await a.page.click('button', 'Find a Quick Match');
    const queued = await a.page.waitFor(`${phaseIs('queueing')} || ${matchError}.length > 0`, { label: 'A queueing or error' });
    const error = await a.page.evaluate(matchError);
    if (error) {
      console.log(`[BLOCKED] Quick Match is not available yet: ${error}`);
      console.log('          Run `pnpm ags:setup` (docs/admin-portal-checklist.md), then this script again.');
      process.exitCode = 2;
      return;
    }
    report('A enters the queue', Boolean(queued));
    const deletesBefore = ticketDeletes(a.page).length;
    await a.page.click('button', 'Cancel matchmaking');
    await a.page.waitFor(phaseIs('idle'), { label: 'A back to idle' });
    const deleted = ticketDeletes(a.page).slice(deletesBefore);
    report('canceling deletes the match ticket', deleted.some((r) => r.status >= 200 && r.status < 300), deleted.map((r) => r.status).join(', '));

    // 2. Both queue: Matchmaking pairs them into one rps-duel session; 3. the referee decides the round.
    await a.page.click('button', 'Find a Quick Match');
    await b.page.click('button', 'Find a Quick Match');
    await bothInSession(results, a.page, b.page);
    await playDuel(results, a.page, b.page, { moveA: 'rock', moveB: 'scissors' });
    reportConsole(results, [['A', a.page], ['B', b.page]]);
    await leaveDuelIfAny(a.page);
    await leaveDuelIfAny(b.page);

    // 4. A queues and closes the tab. beforeunload cancels the ticket, so B, queueing alone, must not be
    //    matched with A's ghost ticket.
    await a.page.click('button', 'Find a Quick Match');
    await a.page.waitFor(phaseIs('queueing'), { label: 'A queueing before closing' });
    await a.page.closeTab();
    await b.page.click('button', 'Find a Quick Match');
    await b.page.waitFor(phaseIs('queueing'), { label: 'B queueing alone' });
    await delay(20_000);
    const ghost = !(await b.page.evaluate(phaseIs('queueing')));
    report("closing a queued tab cancels its ticket (B is not matched with A's ghost)", !ghost, ghost ? 'B left the queue: matched with a stale ticket' : 'B still queueing after 20 s');
    await b.page.click('button', 'Cancel matchmaking');
    await b.page.waitFor(phaseIs('idle'), { label: 'B back to idle' });
    await leaveDuelIfAny(b.page);
    await signOut(b.page);
  } catch (err) {
    await dumpState([['A', a.page], ['B', b.page]]);
    throw err;
  } finally {
    await a.close();
    await b.close();
  }
  if (results.failures) throw new ScriptError(`${results.failures} check(s) failed`);
  if (!process.exitCode) console.log('\nAll match checks passed.');
});
