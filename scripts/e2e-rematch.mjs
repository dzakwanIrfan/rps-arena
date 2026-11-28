#!/usr/bin/env node
// Phase 14 (ADR 012) end-to-end check for Play Again: a rematch is the next round of the same game session.
// Usage: node scripts/e2e-rematch.mjs [--reduced-motion] [--slow] [--stage flat|3d]
//   --reduced-motion  run both screens with prefers-reduced-motion: reduce
//   --stage 3d        both screens draw the 3D stage (ADR 015): the clash plays on the 3D table, the 2D clash stage is
//                     not rendered, and a new round clears the clash
//   --slow            also wait for AGS to drop a closed tab (inactive timeout 60 s) and check "left"
// Needs `pnpm dev` and `pnpm ags:setup`; uses test users 1 and 2. Exit code 2 means BLOCKED.
import { loadEnv, run, ScriptError } from './lib/ags.mjs';
import { delay, launchChrome } from './lib/cdp.mjs';
import {
  balanceExpr,
  bothInSession,
  dumpState,
  leaveDuelIfAny,
  lobbyConnected,
  matchError,
  openScreen,
  phaseIs,
  playDuel,
  rematchIs,
  reportConsole,
  reporter,
  roundIs,
  rowsExpr,
  signInDev,
  signOut,
  textIncludes,
} from './lib/e2e.mjs';

const reducedMotion = process.argv.includes('--reduced-motion');
const slow = process.argv.includes('--slow');
const stageArg = process.argv.indexOf('--stage');
const stage = stageArg !== -1 ? process.argv[stageArg + 1] : 'flat';
const duelSlot = (field) => `document.querySelector('.stage-slot[data-stage-slot="duel"]')?.dataset.${field}`;
const stageObjects = `(globalThis.__rpsStageDebug?.sceneSummary().objects ?? []).join(' ')`;
// The 2D clash stage in 3D mode: in the DOM (E2E contract), not rendered, and no CSS animation running in it.
const flatClashExpr = `(() => {
  const el = document.querySelector('.clash-stage');
  if (!el) return null;
  return { display: getComputedStyle(el).display, clash: el.dataset.clash, running: el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length };
})()`;
const sessionOf = (page) => page.evaluate(`${rowsExpr}['Session ID'] ?? ''`);
const focusedText = `document.activeElement?.textContent ?? ''`;

async function quickMatch(results, a, b) {
  for (const page of [a, b]) {
    // Only a finished duel is left here; a leave already on its way just needs to land.
    if (await page.evaluate(phaseIs('resolved'))) await leaveDuelIfAny(page);
    await page.waitFor(phaseIs('idle'), { label: 'idle before queueing', timeoutMs: 20_000 });
  }
  await a.click('button', 'Find a Quick Match');
  await b.click('button', 'Find a Quick Match');
  await bothInSession(results, a, b);
}

/** Waits for both screens to show `kind`, and returns how long the slower one took. */
async function both(a, b, expr, label, timeoutMs = 20_000) {
  const started = Date.now();
  await Promise.all([a.waitFor(expr, { label: `A ${label}`, timeoutMs }), b.waitFor(expr, { label: `B ${label}`, timeoutMs })]);
  return ((Date.now() - started) / 1000).toFixed(1);
}

run(async () => {
  loadEnv();
  const results = reporter();
  const { report } = results;
  if (!['flat', '3d'].includes(stage)) throw new ScriptError('--stage takes flat or 3d');
  const A = await launchChrome({ port: 9361, reducedMotion, stage });
  const B = await launchChrome({ port: 9362, reducedMotion, stage });
  const [a, b] = [A.page, B.page];
  let bClosed = false;
  try {
    await signInDev(a, 1);
    await signInDev(b, 2);
    await a.waitFor(lobbyConnected, { label: 'A lobby' });
    await b.waitFor(lobbyConnected, { label: 'B lobby' });

    // 1. Round 1 of a fresh Quick Match: A wins with rock.
    await quickMatch(results, a, b);
    const session = await sessionOf(a);
    await playDuel(results, a, b, { moveA: 'rock', moveB: 'scissors' });
    if (stage === '3d') {
      const settled = await Promise.all([a, b].map((p) => p.waitFor(`${duelSlot('stageShot')} === 'clash_settle'`, { label: '3D clash settled', timeoutMs: 10_000 }).then(() => true, () => false)));
      report('3D stage: the clash plays on the 3D table on both screens and ends on the settle shot', settled.every(Boolean), `${await a.evaluate(duelSlot('stageShot'))} / ${await b.evaluate(duelSlot('stageShot'))}`);
      const flat = [await a.evaluate(flatClashExpr), await b.evaluate(flatClashExpr)];
      report('3D stage: the 2D clash stage stays in the DOM, not rendered, nothing animating in it', flat.every((f) => f && f.display === 'none' && f.running === 0), JSON.stringify(flat));
      const scene = await a.evaluate(stageObjects);
      // A won with rock against scissors: a smash, A's rock on B's broken scissors.
      report('3D stage: A sees the smash still (its rock, the broken scissors)', /piece:you-rock/.test(scene) && /piece:them-scissors-[\w-]*broken/.test(scene), scene.replace(/room[:\w-]* ?|prop[:\w-]* ?/g, ''));
    }

    // 2. A asks, B sees the offer and accepts: round 2 starts in the same game session.
    await both(a, b, rematchIs('idle'), 'Play again open');
    await a.click('button', 'Play again');
    await a.waitFor(rematchIs('waiting'), { label: 'A waiting' });
    report('A waits for an answer', await a.evaluate(textIncludes('to accept.')));
    await b.waitFor(rematchIs('incoming'), { label: 'B sees the offer', timeoutMs: 15_000 });
    report('B is told A wants a rematch, with a pip on A’s side', await b.evaluate(`${textIncludes('wants a rematch.')} && !!document.querySelector('.verdict__pip')`));
    const coinsBefore = await b.evaluate(balanceExpr);
    await b.click('button', 'Accept rematch');
    const startedIn = await both(a, b, roundIs(2), 'in round 2');
    report('both screens move to round 2', true, `${startedIn} s after Accept`);
    report('round 2 is in the same game session', (await sessionOf(a)) === session && (await sessionOf(b)) === session, session.slice(0, 8));
    const leftover = await b.evaluate(`!!document.querySelector('[data-role="opponent-move"]') || !!document.querySelector('.verdict')`);
    report('nothing of round 1 is left on the board when round 2 starts', !leftover);
    if (stage === '3d') {
      const scene = await b.evaluate(stageObjects);
      report('3D stage: round 2 starts with no clash and no piece of the opponent on the table', !/piece:them|cut-|ofuda/.test(scene), scene.replace(/room[:\w-]* ?|prop[:\w-]* ?/g, ''));
    }
    await playDuel(results, a, b, { moveA: 'paper', moveB: 'scissors' });
    const coinsAfter = await b.waitFor(`${balanceExpr} >= ${coinsBefore + 10} && ${balanceExpr}`, { label: 'B paid for round 2', timeoutMs: 30_000 }).catch(() => null);
    report('the winner of round 2 is paid once more (+10 RPSC)', coinsAfter === coinsBefore + 10, `${coinsBefore} -> ${coinsAfter}`);

    // 3. Both press Play again at the same moment: exactly one new round.
    await both(a, b, rematchIs('idle'), 'Play again open');
    await Promise.all([a.click('button', 'Play again'), b.click('button', 'Play again')]);
    await both(a, b, roundIs(3), 'in round 3');
    const errors = [await a.evaluate(matchError), await b.evaluate(matchError)].filter(Boolean);
    report('pressing Play again together starts round 3 once, without an error', errors.length === 0, errors.join(' | '));
    await playDuel(results, a, b, { moveA: 'scissors', moveB: 'paper' });
    // ADR 014: two rematches later, still exactly one set of music sources on each screen, and the clash was heard.
    const bgm = [await a.evaluate(`${rowsExpr}['BGM instances']`), await b.evaluate(`${rowsExpr}['BGM instances']`)];
    report('one music loop on each screen after two rematches ("BGM instances" 1)', bgm.every((v) => v === '1'), bgm.join(' / '));
    const cues = [await a.evaluate(`${rowsExpr}['Last cue']`), await b.evaluate(`${rowsExpr}['Last cue']`)];
    report('the round ended with its stinger or the reward chime', cues.every((c) => /-stinger$|^coin-chime$|^rematch-/.test(c)), cues.join(' / '));

    // 4. Nobody answers: the offer runs out after 15 s on both screens, and Play again opens again.
    await both(a, b, rematchIs('idle'), 'Play again open');
    await a.click('button', 'Play again');
    await b.waitFor(rematchIs('incoming'), { label: 'B sees the offer' });
    const expiredIn = await both(a, b, rematchIs('expired'), 'offer expired', 25_000);
    report('an unanswered offer expires on both screens', true, `${expiredIn} s after it was seen`);

    // 5. B is on the Store screen: the offer reaches B through the tray, and Accept there starts round 4.
    await openScreen(b, 'store');
    await a.click('button', 'Play again');
    await b.waitFor(`!!document.querySelector('[data-rematch-session]')`, { label: 'B tray row', timeoutMs: 15_000 });
    report('the offer shows in the tray on another screen', await b.evaluate(textIncludes('Rematch from')));
    await b.click('[data-rematch-session] button', 'Accept');
    await both(a, b, roundIs(4), 'in round 4');
    report('Accept in the tray opens the Arena in round 4', await b.evaluate(`document.querySelector('[data-screen="arena"]')?.hidden === false`));
    await playDuel(results, a, b, { moveA: 'rock', moveB: 'rock' });

    // 6. B asks, A declines: B's Play again closes with the reason, and focus moves to Find a Quick Match.
    await both(a, b, rematchIs('idle'), 'Play again open');
    await b.click('button', 'Play again');
    await a.waitFor(rematchIs('incoming'), { label: 'A sees the offer' });
    await a.click('[data-rematch] button', 'Decline');
    await b.waitFor(rematchIs('declined'), { label: 'B declined', timeoutMs: 15_000 });
    const bLine = await b.evaluate(`document.querySelector('[data-role="rematch-status"]')?.textContent ?? ''`);
    const bPlay = await b.evaluate(`[...document.querySelectorAll('[data-rematch] button')].find((el) => el.textContent === 'Play again')?.disabled`);
    report('B sees the decline and Play again is disabled', bLine.endsWith('declined the rematch.') && bPlay === true, bLine);
    report('B’s focus moved to Find a Quick Match', (await b.evaluate(focusedText)) === 'Find a Quick Match', await b.evaluate(focusedText));
    report('A is told it declined', await a.evaluate(textIncludes('You declined the rematch.')));

    // 7. A leaves the match: B's screen says so, on its own, and how fast is measured.
    const leftAt = Date.now();
    await a.click('[data-rematch] button', 'Leave the match');
    await b.waitFor(rematchIs('left'), { label: 'B sees A left', timeoutMs: 20_000 });
    report('B sees that A left the session', await b.evaluate(textIncludes('left the session.')), `${((Date.now() - leftAt) / 1000).toFixed(1)} s after A clicked Leave`);
    await leaveDuelIfAny(b);
    await b.waitFor(phaseIs('idle'), { label: 'B idle after leaving', timeoutMs: 20_000 });

    // 8. A new duel, then B closes the tab: A sees "lost connection" (seat reserved), then "left" once AGS drops B.
    await quickMatch(results, a, b);
    await playDuel(results, a, b, { moveA: 'paper', moveB: 'rock' });
    await a.waitFor(rematchIs('idle'), { label: 'A Play again open' });
    reportConsole(results, [['A', a], ['B', b]]);
    const closedAt = Date.now();
    await b.closeTab();
    bClosed = true;
    await a.waitFor(rematchIs('disconnected') + ' || ' + rematchIs('left'), { label: 'A sees B gone', timeoutMs: 30_000 });
    const firstState = await a.evaluate(`document.querySelector('[data-rematch]')?.dataset.rematch`);
    report('A sees B disconnect after the tab closes', firstState === 'disconnected' || firstState === 'left', `${firstState} after ${((Date.now() - closedAt) / 1000).toFixed(1)} s`);
    if (slow) {
      await a.waitFor(rematchIs('left'), { label: 'A sees B dropped', timeoutMs: 100_000 });
      report('A sees B dropped after the inactive timeout', true, `${((Date.now() - closedAt) / 1000).toFixed(1)} s after the tab closed`);
    }
    reportConsole(results, [['A', a]]);
    await leaveDuelIfAny(a);
    await a.waitFor(phaseIs('idle'), { label: 'A idle' });
    await signOut(a);
  } catch (err) {
    await dumpState([['A', a], ...(bClosed ? [] : [['B', b]])]);
    throw err;
  } finally {
    await A.close();
    await B.close();
  }
  if (results.failures) throw new ScriptError(`${results.failures} check(s) failed`);
  console.log(`\nAll rematch checks passed${reducedMotion ? ' (reduced motion)' : ''}${stage === '3d' ? ' (3D stage)' : ''}.`);
});
