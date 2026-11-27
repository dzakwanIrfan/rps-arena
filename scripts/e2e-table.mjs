#!/usr/bin/env node
// Phase 11 end-to-end check (ADR 009): two players at a Liar's Table, refereed by the Extend apps in AGS.
//   1. both queue the rps-table pool and land in one rps-table session with the "table" referee;
//   2. both sit: each wallet loses the 20 RPSC buy-in;
//   3. hands are played until the table ends: declarations stay hidden until both are in, the opponent's lock never
//      shows before the reveal, A calls B's bluff each hand;
//   4. both screens agree on the result, chips add up to 40, and after rps_table_settled each wallet equals
//      before - 20 + final chips (paid by the Event Handler);
//   5. a table where only one player sits is cancelled after 60 s and that player's buy-in comes back.
// Usage: node scripts/e2e-table.mjs [--skip-cancel] [--reduced-motion]   (needs `pnpm dev`, the three Extend apps running, and
// `pnpm ags:setup --apply`; see docs/admin-portal-checklist.md Phase 11). Test users 1 and 2 need 20 RPSC each.
// Exit code 2 means BLOCKED: configuration or funds are missing, so the run proves nothing about the code yet.
import { loadEnv, run, ScriptError } from './lib/ags.mjs';
import { delay, launchChrome } from './lib/cdp.mjs';
import { bothInSession, dumpState, lobbyConnected, matchError, phaseIs, reportConsole, reporter, signInDev, signOut, waitBeatsIdle } from './lib/e2e.mjs';

const BUY_IN = 20;
const MOVES = ['rock', 'paper', 'scissors'];
const PLAY = "Play Liar's Table · 20 RPSC";

const balance = (page) => page.evaluate(`Number(document.querySelector('[data-balance]')?.dataset.balance ?? NaN)`);
const tableStatus = (page) => page.evaluate(`document.querySelector('.table-view')?.dataset.tableStatus ?? ''`);
const tablePhase = (page) => page.evaluate(`document.querySelector('.table-view')?.dataset.tablePhase ?? ''`);
const handsShown = (page) => page.evaluate(`document.querySelectorAll('.table-view [data-hand]').length`);
const claim = (page) => page.evaluate(`document.querySelector('[data-role="table-claim"]')?.dataset.move ?? null`);
const tableError = `(document.querySelector('.table-view .error')?.textContent ?? '')`;
const canPick = (move) => `[...document.querySelectorAll('.table-view .move-button')].some((el) => el.textContent.includes(${JSON.stringify(move)}) && !el.disabled)`;
// ADR 010: record every beat the Visual Sequencer plays, on the page itself, so a short beat is never missed by a poll.
const recordBeats = (page) =>
  page.evaluate(`(() => {
    window.__beats = [];
    const seen = () => { const el = document.querySelector('.table-view'); const b = el?.dataset.beat; if (b && window.__beats.at(-1) !== b) window.__beats.push(b); };
    new MutationObserver(seen).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-beat'] });
  })()`);
const beatsSeen = (page) => page.evaluate(`window.__beats ?? []`);
const banned = (page) => page.evaluate(`[...document.querySelectorAll('.table-view .move-button')].find((el) => el.disabled && el.textContent.includes('banned'))?.querySelector('.move-button__label')?.textContent ?? null`);

async function waitBalance(page, want, label) {
  return page.waitFor(`Number(document.querySelector('[data-balance]')?.dataset.balance) === ${want}`, { label, timeoutMs: 60_000 }).then(
    () => true,
    () => false,
  );
}

async function queueBoth(a, b) {
  await a.page.click('button', PLAY);
  await b.page.click('button', PLAY);
  const answered = await a.page.waitFor(`${phaseIs('queueing')} || ${phaseIs('in_session')} || ${matchError}.length > 0`, { label: 'A queueing or error' });
  const error = await a.page.evaluate(matchError);
  return answered && !error ? null : error;
}

run(async () => {
  loadEnv();
  const results = reporter();
  const { report } = results;
  const skipCancel = process.argv.includes('--skip-cancel');
  // --reduced-motion: both browsers ask for prefers-reduced-motion: reduce, so every beat runs at its reduced length.
  const reducedMotion = process.argv.includes('--reduced-motion');
  if (reducedMotion) console.log('[INFO] prefers-reduced-motion: reduce');
  const a = await launchChrome({ port: 9361, reducedMotion });
  const b = await launchChrome({ port: 9362, reducedMotion });
  try {
    await signInDev(a.page, 1);
    await signInDev(b.page, 2);
    await a.page.waitFor(lobbyConnected, { label: 'A lobby' });
    await b.page.waitFor(lobbyConnected, { label: 'B lobby' });
    await a.page.waitFor(`!Number.isNaN(Number(document.querySelector('[data-balance]')?.dataset.balance))`, { label: 'A wallet' });
    await b.page.waitFor(`!Number.isNaN(Number(document.querySelector('[data-balance]')?.dataset.balance))`, { label: 'B wallet' });
    const before = { a: await balance(a.page), b: await balance(b.page) };
    if (before.a < BUY_IN || before.b < BUY_IN) {
      console.log(`[BLOCKED] both players need ${BUY_IN} RPSC (A ${before.a}, B ${before.b}). Win a few Quick Matches first.`);
      process.exitCode = 2;
      return;
    }

    // 1. Matchmaking pairs both into one rps-table session, refereed by the Service Extension.
    const queueError = await queueBoth(a, b);
    if (queueError) {
      console.log(`[BLOCKED] Liar's Table queue is not available yet: ${queueError}`);
      console.log('          Follow docs/admin-portal-checklist.md Phase 11, then run this script again.');
      process.exitCode = 2;
      return;
    }
    await bothInSession(results, a.page, b.page);
    const referees = [await a.page.evaluate(`document.querySelector('[data-match-phase]').dataset.referee`), await b.page.evaluate(`document.querySelector('[data-match-phase]').dataset.referee`)];
    report('the rps-table session is refereed by the Service Extension', referees.every((r) => r === 'table'), referees.join(' / '));

    // 2. Both sit; each buy-in leaves the wallet once.
    await a.page.waitFor(`[...document.querySelectorAll('button')].some((el) => el.textContent.startsWith('Take a seat') && !el.disabled)`, { label: 'A can sit' });
    await a.page.click('button', 'Take a seat');
    await b.page.waitFor(`[...document.querySelectorAll('button')].some((el) => el.textContent.startsWith('Take a seat') && !el.disabled)`, { label: 'B can sit' });
    await b.page.click('button', 'Take a seat');
    const active = await Promise.all([a.page, b.page].map((p, i) => p.waitFor(`document.querySelector('.table-view')?.dataset.tableStatus === 'ACTIVE'`, { label: `${'AB'[i]} table active`, timeoutMs: 30_000 }).then(() => true, () => false)));
    report('both players sit and the table starts', active.every(Boolean), (await Promise.all([tableError, tableError].map((e, i) => [a, b][i].page.evaluate(e)))).join(' | '));
    if (!active.every(Boolean)) throw new Error('the table did not start');
    const debited = [await waitBalance(a.page, before.a - BUY_IN, 'A debited'), await waitBalance(b.page, before.b - BUY_IN, 'B debited')];
    report(`each wallet loses the ${BUY_IN} RPSC buy-in once`, debited.every(Boolean), `A ${await balance(a.page)} (was ${before.a}), B ${await balance(b.page)} (was ${before.b})`);
    // UI overhaul F3: the house rule is a plaque ([data-house-rule]), no longer a score row.
    const rule = await a.page.evaluate(`document.querySelector('.table-view [data-house-rule] summary')?.textContent ?? ''`);
    console.log(`[INFO] house rule from the Session Manager override: ${rule || '(none shown)'}`);

    await recordBeats(a.page);
    // 3. Play until the table ends. A is honest and calls; B bluffs and lets A's declaration stand.
    let hiddenWhileDeclaring = true;
    let lockNeverShown = true;
    let claimsMatch = true;
  // The leak check must look at something: their seat has to be on screen, or it passes by reading nothing.
  let leakCheckSawSeat = true;
    for (let hand = 1; hand <= 5 && (await tableStatus(a.page)) === 'ACTIVE'; hand += 1) {
      const out = await banned(a.page);
      const allowed = MOVES.filter((m) => m !== out);
      const [aMove, bSays, bPlays] = [allowed[0], allowed[1] ?? allowed[0], allowed[0]];

      await a.page.waitFor(canPick(aMove), { label: `hand ${hand}: A can declare`, timeoutMs: 40_000 });
      await a.page.click('.table-view .move-button', aMove);
      // Declarations open together: B must not see A's declaration while B has not declared.
      await delay(1_500);
      if ((await claim(b.page)) !== null) hiddenWhileDeclaring = false;
      await b.page.waitFor(canPick(bSays), { label: `hand ${hand}: B can declare`, timeoutMs: 40_000 });
      await b.page.click('.table-view .move-button', bSays);

      await Promise.all([a.page, b.page].map((p) => p.waitFor(`document.querySelector('.table-view')?.dataset.tablePhase === 'LOCK'`, { label: `hand ${hand}: lock phase`, timeoutMs: 40_000 })));
      // The seats show the sequencer's snapshot: let the "claims are open" beat land before reading them.
      await Promise.all([a.page, b.page].map((p) => waitBeatsIdle(p)));
      if ((await claim(a.page)) !== bSays || (await claim(b.page)) !== aMove) claimsMatch = false;
      await b.page.waitFor(canPick(bPlays), { label: `hand ${hand}: B can lock` });
      await b.page.click('.table-view .move-button', bPlays);
      await a.page.waitFor(canPick(aMove), { label: `hand ${hand}: A can lock` });
      // SECURITY: before the reveal, nothing on A's screen may carry B's locked move (only B's public declaration).
      // UI overhaul F3: everything about B on A's screen lives in B's seat ([data-seat="them"]). A's own seat is left out
      // on purpose: A's cards are open to A and may name the same move.
      const leakScope = `[...document.querySelectorAll('[data-role="match-status"], .table-view [data-seat="them"], [data-role="table-claim"], [data-role="table-beat"]')]`;
      if (!(await a.page.evaluate(`${leakScope}.some((el) => el.matches('[data-seat="them"]'))`))) leakCheckSawSeat = false;
      const leak = await a.page.evaluate(`${leakScope}.some((el) => el.textContent.includes(${JSON.stringify(bPlays)}))`);
      if (leak && bPlays !== bSays) lockNeverShown = false;
      await a.page.click('.table-view .move-button', aMove);

      await Promise.all([a.page, b.page].map((p) => p.waitFor(`document.querySelector('.table-view')?.dataset.tablePhase === 'CALL' || document.querySelector('.table-view')?.dataset.tableStatus !== 'ACTIVE'`, { label: `hand ${hand}: call phase`, timeoutMs: 40_000 })));
      if ((await tablePhase(a.page)) === 'CALL') {
        await a.page.click('button', 'Call the bluff');
        await b.page.click('button', 'Let it stand');
      }
      await a.page.waitFor(`document.querySelectorAll('.table-view [data-hand]').length >= ${hand} || document.querySelector('.table-view')?.dataset.tableStatus !== 'ACTIVE'`, { label: `hand ${hand} revealed`, timeoutMs: 40_000 });
    }
    report('declarations stay hidden until both players declared', hiddenWhileDeclaring);
    report("each player sees the other's declaration in the lock phase", claimsMatch);
    report("the opponent's lock never shows before the reveal", lockNeverShown && leakCheckSawSeat, leakCheckSawSeat ? '' : "B's seat was not on A's screen, so the leak check read nothing");
    // ADR 010: each revealed hand played its reveal before settling (beats, not a jump), on A's screen.
    await waitBeatsIdle(a.page, { timeoutMs: 30_000 });
    const beats = await beatsSeen(a.page);
    // stake_transfer always speaks, so it stays on screen even under reduced motion (hold), unlike hand_settled,
    // which is instant there and never shows as a data-beat.
    const reveals = beats.filter((x) => x === 'reveal_start').length;
    const stakes = beats.filter((x) => x === 'stake_transfer').length;
    const ordered = beats.indexOf('reveal_start') !== -1 && beats.indexOf('reveal_start') < beats.indexOf('stake_transfer');
    report('each revealed hand plays its reveal in order', ordered && reveals >= 4 && stakes >= reveals, `${reveals} reveals, ${stakes} chip transfers`);

    // 4. Result on both screens, then the Event Handler pays the chips back.
    const finished = await Promise.all([a.page, b.page].map((p) => p.waitFor(`document.querySelector('.table-view')?.dataset.tableStatus === 'FINISHED'`, { label: 'table finished', timeoutMs: 60_000 }).then(() => true, () => false)));
    // The last reveal and the final stamp play after FINISHED arrives: read the result once the beats are done.
    await Promise.all([a.page, b.page].map((p) => waitBeatsIdle(p, { timeoutMs: 30_000 })));
    report('the table finishes', finished.every(Boolean), `hands shown ${await handsShown(a.page)}`);
    // UI overhaul F3: chips are on the player's own seat as data-chips.
    const chipsOf = (page) => page.evaluate(`Number(document.querySelector('.table-view [data-seat="you"]')?.dataset.chips)`);
    const finalA = await chipsOf(a.page);
    const finalB = await chipsOf(b.page);
    report('final chips add up to both buy-ins', finalA + finalB === 2 * BUY_IN, `${finalA} + ${finalB}`);
    const verdicts = [await a.page.evaluate(`document.querySelector('.verdict')?.textContent`), await b.page.evaluate(`document.querySelector('.verdict')?.textContent`)];
    const expected = finalA === finalB ? ['Draw', 'Draw'] : finalA > finalB ? ['You win', 'You lose'] : ['You lose', 'You win'];
    report('both screens agree on the result', verdicts[0] === expected[0] && verdicts[1] === expected[1], verdicts.join(' / '));
    const settled = await Promise.all([a.page, b.page].map((p) => p.waitFor(`document.body.innerText.includes('Paid out:')`, { label: 'settled', timeoutMs: 60_000 }).then(() => true, () => false)));
    report('the Event Handler reports the payout (rps_table_settled)', settled.every(Boolean));
    const paid = [await waitBalance(a.page, before.a - BUY_IN + finalA, 'A paid'), await waitBalance(b.page, before.b - BUY_IN + finalB, 'B paid')];
    report('each wallet ends at before - buy-in + final chips', paid.every(Boolean), `A ${await balance(a.page)} (want ${before.a - BUY_IN + finalA}), B ${await balance(b.page)} (want ${before.b - BUY_IN + finalB})`);
    for (const page of [a.page, b.page]) await page.click('button', 'Back to the Arena');
    await Promise.all([a.page, b.page].map((p) => p.waitFor(phaseIs('idle'), { label: 'back to idle' })));

    // 5. Only A sits: the referee cancels the table after 60 s and the Event Handler refunds A.
    if (!skipCancel) {
      const startA = await balance(a.page);
      const startB = await balance(b.page);
      const error = await queueBoth(a, b);
      if (error) throw new Error(`second queue failed: ${error}`);
      await bothInSession(results, a.page, b.page);
      await a.page.waitFor(`[...document.querySelectorAll('button')].some((el) => el.textContent.startsWith('Take a seat') && !el.disabled)`, { label: 'A can sit again' });
      await a.page.click('button', 'Take a seat');
      await waitBalance(a.page, startA - BUY_IN, 'A debited again');
      const cancelled = await a.page.waitFor(`document.querySelector('.table-view')?.dataset.tableStatus === 'CANCELLED'`, { label: 'table cancelled', timeoutMs: 120_000 }).then(() => true, () => false);
      report('a table nobody joins is cancelled', cancelled);
      const refunded = await waitBalance(a.page, startA, 'A refunded');
      report('the buy-in of the only seated player comes back', refunded, `A ${await balance(a.page)} (want ${startA})`);
      report('the player who never sat pays nothing', (await balance(b.page)) === startB, `B ${await balance(b.page)} (want ${startB})`);
      await a.page.click('button', 'Back to the Arena');
      if (await b.page.evaluate(`document.body.innerText.includes('Back to the Arena')`)) await b.page.click('button', 'Back to the Arena');
    }

    reportConsole(results, [['A', a.page], ['B', b.page]]);
  } catch (err) {
    await dumpState([['A', a.page], ['B', b.page]]);
    throw err;
  } finally {
    await signOut(a.page).catch(() => undefined);
    await signOut(b.page).catch(() => undefined);
    await a.close();
    await b.close();
  }
  if (results.failures) throw new ScriptError(`${results.failures} check(s) failed`);
  if (!process.exitCode) console.log('\nAll Liar\'s Table checks passed.');
});
