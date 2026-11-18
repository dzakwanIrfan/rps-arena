#!/usr/bin/env node
// Phase 3+ end-to-end check with two players: cancel a ticket, then Quick Match both into the same game session.
// Usage: node scripts/e2e-match.mjs   (needs `pnpm dev` and the Admin Portal setup in docs/admin-portal-checklist.md)
// Exit code 2 means BLOCKED: AGS reports missing configuration, so the run proves nothing about the code yet.
import { loadEnv, run, ScriptError } from './lib/ags.mjs';
import { launchChrome } from './lib/cdp.mjs';
import { reporter, rowsExpr, signInDev, signOut, unexpectedProblems } from './lib/e2e.mjs';

const phaseIs = (phase) => `document.querySelector('[data-match-phase]')?.dataset.matchPhase === ${JSON.stringify(phase)}`;
const matchError = `(document.querySelector('[data-match-phase] .error')?.textContent ?? '')`;
const lobbyConnected = `String(${rowsExpr}['Lobby']).startsWith('connected')`;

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
      console.log('          Finish the Phase 3 part of docs/admin-portal-checklist.md, then run this script again.');
      process.exitCode = 2;
      return;
    }
    report('A enters the queue', Boolean(queued));
    const deletesBefore = a.page.network.filter((r) => r.method === 'DELETE' && r.url.includes('/match-tickets/')).length;
    await a.page.click('button', 'Cancel matchmaking');
    await a.page.waitFor(phaseIs('idle'), { label: 'A back to idle' });
    const deleted = a.page.network.filter((r) => r.method === 'DELETE' && r.url.includes('/match-tickets/')).slice(deletesBefore);
    report('canceling deletes the match ticket', deleted.some((r) => r.status >= 200 && r.status < 300), deleted.map((r) => r.status).join(', '));

    // 2. Both queue: Matchmaking pairs them and both end up in the same rps-duel session.
    await a.page.click('button', 'Find a Quick Match');
    await b.page.click('button', 'Find a Quick Match');
    const inA = await a.page.waitFor(phaseIs('in_session'), { label: 'A in session', timeoutMs: 90_000 }).then(() => true, () => false);
    const inB = await b.page.waitFor(phaseIs('in_session'), { label: 'B in session', timeoutMs: 90_000 }).then(() => true, () => false);
    const rowsA = await a.page.evaluate(rowsExpr);
    const rowsB = await b.page.evaluate(rowsExpr);
    report('both players reach the game session through Quick Match', inA && inB, `A: ${rowsA['Status']} | B: ${rowsB['Status']}`);
    report('both see the same game session', rowsA['Game session'] && rowsA['Game session'] === rowsB['Game session'], `${rowsA['Game session']} / ${rowsB['Game session']}`);
    report('each sees the other as opponent', rowsA['Opponent'] === rowsB['Display name'] && rowsB['Opponent'] === rowsA['Display name'], `${rowsA['Opponent']} / ${rowsB['Opponent']}`);

    // 3. Phase 4: the referee keeps A's move hidden from B until both have chosen, then both see the verdict.
    await a.page.click('.move-button', 'rock');
    await b.page.waitFor(`document.body.innerText.includes('Your opponent has chosen')`, { label: 'B sees that A chose' });
    const leak = await b.page.evaluate(`[...document.querySelectorAll('[data-match-phase] .status-line')].some((p) => p.textContent.includes('rock'))`);
    report("B is told A has chosen, but not what A chose", !leak);
    await b.page.click('.move-button', 'scissors');
    const verdictA = await a.page.waitFor(`document.querySelector('.verdict')?.textContent`, { label: 'A verdict', timeoutMs: 30_000 }).catch(() => null);
    const verdictB = await b.page.waitFor(`document.querySelector('.verdict')?.textContent`, { label: 'B verdict', timeoutMs: 30_000 }).catch(() => null);
    report('the referee decides: rock beats scissors on both screens', verdictA === 'You win' && verdictB === 'You lose', `${verdictA} / ${verdictB}`);

    for (const [name, page] of [['A', a.page], ['B', b.page]]) {
      const problems = unexpectedProblems(page.problems);
      report(`no console errors on ${name}`, problems.length === 0, problems.join(' | '));
    }
    for (const page of [a.page, b.page]) {
      if (await page.evaluate(`document.body.innerText.includes('Leave the match')`)) await page.click('button', 'Leave the match');
      await signOut(page);
    }
  } catch (err) {
    // Leave evidence for flaky runs: each player's match phase and on-screen error (no tokens, no IDs beyond the page text).
    for (const [name, side] of [['A', a], ['B', b]]) {
      const state = await side.page.evaluate(`JSON.stringify({ phase: document.querySelector('[data-match-phase]')?.dataset.matchPhase, error: document.querySelector('[data-match-phase] .error')?.textContent ?? null })`).catch(() => '?');
      console.log(`[STATE] ${name}: ${state}`);
    }
    throw err;
  } finally {
    await a.close();
    await b.close();
  }
  if (results.failures) throw new ScriptError(`${results.failures} check(s) failed`);
  if (!process.exitCode) console.log('\nAll match checks passed.');
});
