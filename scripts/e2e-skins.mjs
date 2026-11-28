#!/usr/bin/env node
// ADR 006 end-to-end check: player 1 wears Garden Shears on scissors, Quick Matches player 2, and plays scissors.
// Player 2 must see nothing of the skin while the round is open (it would reveal the move), and must see it on the
// result card once the referee decides: the skin comes from the referee's result, not from player 1's client.
// Usage: apps/server/node_modules/.bin/tsx scripts/e2e-skins.mjs   (tsx: it reads the SKU from ags-config.ts;
//        needs `pnpm dev` and `pnpm ags:setup --apply`). Player 1 spends 30 RPSC once, on the first run.
// Exit code 2 means BLOCKED: AGS reports missing configuration, so the run proves nothing about the code yet.
// --stage 3d (ADR 015): both screens draw the 3D stage; B's table holds no piece of A before the result, and after it
// A's scissors stands on B's table in A's skin (the referee's result, the same as the DOM).
import { AGS_CONFIG } from '../packages/shared/src/ags-config.ts';
import { loadEnv, run, ScriptError } from './lib/ags.mjs';
import { launchChrome } from './lib/cdp.mjs';
import {
  bothInSession,
  dumpState,
  leaveDuelIfAny,
  lobbyConnected,
  matchError,
  openScreen,
  phaseIs,
  reportConsole,
  reporter,
  signInDev,
  signOut,
} from './lib/e2e.mjs';

const stageArg = process.argv.indexOf('--stage');
const stage = stageArg !== -1 ? process.argv[stageArg + 1] : 'flat';
const stageObjects = `(globalThis.__rpsStageDebug?.sceneSummary().objects ?? []).join(' ')`;
const SKU = 'skin-scissors-garden';
const NAME = 'Garden Shears';
if (AGS_CONFIG.skins[SKU] !== 'scissors') throw new Error(`${SKU} is not a scissors skin in ags-config.ts`);

const storeState = `document.querySelector('[data-store-state]')?.dataset.storeState`;
const loadoutScissors = `(document.querySelector('[data-store-state]')?.dataset.loadoutScissors ?? '')`;
const card = `document.querySelector('[data-sku="${SKU}"]')`;
const enabledMove = (move) => `[...document.querySelectorAll('.move-button')].some((el) => el.textContent.includes(${JSON.stringify(move)}) && !el.disabled)`;
// Everything in B's Arena that could name A's skin. B's own move buttons may wear B's own skins, so only the
// opponent's figure, any data-skin, and the texts are read.
const skinVisible = `(() => {
  const arena = document.querySelector('[data-screen="arena"]');
  return Boolean(arena.querySelector('[data-role="opponent-move"]'))
    || [...arena.querySelectorAll('[data-skin]')].some((el) => el.dataset.skin !== '')
    || arena.innerText.includes(${JSON.stringify(NAME)});
})()`;

run(async () => {
  loadEnv();
  const results = reporter();
  const { report } = results;
  if (!['flat', '3d'].includes(stage)) throw new ScriptError('--stage takes flat or 3d');
  const a = await launchChrome({ port: 9381, stage });
  const b = await launchChrome({ port: 9382, stage });
  try {
    await signInDev(a.page, 1);
    await signInDev(b.page, 2);

    // 1. Player 1 owns the skin and wears it on scissors.
    await openScreen(a.page, 'store');
    const state = await a.page.waitFor(`${storeState} === 'ready' || ${storeState} === 'error' ? ${storeState} : null`, { label: 'A store loaded' });
    if (state === 'error' || !(await a.page.evaluate(`${card} !== null`))) {
      console.log(`[BLOCKED] ${SKU} is not in the published store yet; run \`pnpm ags:setup --apply --namespace <sandbox>\``);
      process.exitCode = 2;
      return;
    }
    if (!(await a.page.evaluate(`${card}.innerText.includes('owned')`))) {
      const balance = await a.page.evaluate(`Number(document.querySelector('[data-balance]')?.dataset.balance)`);
      if (balance < 30) {
        console.log(`[BLOCKED] player 1 has ${balance} RPSC; win ${Math.ceil((30 - balance) / 10)} more match(es) with \`node scripts/e2e-match.mjs\``);
        process.exitCode = 2;
        return;
      }
      await a.page.click(`[data-sku="${SKU}"] button`, 'Buy');
      await a.page.click('dialog[open] button', 'Buy');
      await a.page.waitFor(`${card}.innerText.includes('owned')`, { label: 'A owns the skin', timeoutMs: 20_000 });
      // After a purchase the dialog offers the next step.
      await a.page.click('dialog[open] button', 'Equip on Scissors');
    } else if ((await a.page.evaluate(loadoutScissors)) !== SKU) {
      await a.page.click(`[data-sku="${SKU}"] button`, 'Equip');
    }
    await a.page.waitFor(`${loadoutScissors} === ${JSON.stringify(SKU)}`, { label: 'A wears the skin on scissors', timeoutMs: 20_000 });
    report(`player 1 wears ${NAME} on scissors`, true);

    // 2. Both Quick Match into one rps-duel session.
    await openScreen(a.page, 'arena');
    await openScreen(b.page, 'arena');
    await a.page.waitFor(lobbyConnected, { label: 'A lobby' });
    await b.page.waitFor(lobbyConnected, { label: 'B lobby' });
    await a.page.click('button', 'Find a Quick Match');
    await b.page.click('button', 'Find a Quick Match');
    const error = await a.page.evaluate(matchError);
    if (error) throw new ScriptError(`Quick Match failed: ${error}`);
    await bothInSession(results, a.page, b.page);

    // 3. A plays scissors; its move card already wears the skin on A's screen.
    await a.page.waitFor(enabledMove('scissors'), { label: 'A can play scissors', timeoutMs: 30_000 });
    const ownCard = await a.page.evaluate(`[...document.querySelectorAll('.move-button')].find((el) => el.textContent.includes('scissors'))?.querySelector('svg')?.classList.contains('px-skin-garden') ?? false`);
    report("A's scissors card wears the skin", ownCard);
    await a.page.click('.move-button', 'scissors');

    // 4. While the round is open, B sees that A chose, and nothing about the skin.
    await b.page.waitFor(`document.body.innerText.includes('Your opponent has chosen')`, { label: 'B sees that A chose' });
    report("B sees no trace of A's skin before the referee decides", !(await b.page.evaluate(skinVisible)));
    if (stage === '3d') {
      const scene = await b.page.evaluate(stageObjects);
      report("3D stage: B's table holds a card back for A, no piece and no skin", scene.includes('card:them') && !/piece:them|garden/.test(scene), scene.replace(/room[:\w-]* ?|prop[:\w-]* ?/g, ''));
    }

    // 5. B plays paper; scissors wins. B's result card draws A's scissors in A's skin, named in the caption.
    await b.page.waitFor(enabledMove('paper'), { label: 'B can play paper', timeoutMs: 30_000 });
    await b.page.click('.move-button', 'paper');
    await b.page.waitFor(phaseIs('resolved'), { label: 'B resolved', timeoutMs: 30_000 });
    const seen = JSON.parse(
      await b.page.evaluate(`JSON.stringify((() => {
        const fig = document.querySelector('[data-role="opponent-move"]');
        // ADR 013: the clash stage draws both moves; the opponent's sprite sits in .clash-actor--them.
        const drawnIn = document.querySelector('.clash-actor--them .clash-actor__face svg');
        return { skin: fig?.dataset.skin ?? null, caption: fig?.querySelector('figcaption')?.textContent ?? '', drawn: drawnIn?.classList.contains('px-skin-garden') ?? false };
      })())`),
    );
    report("B's result card names A's skin (data-skin from the referee)", seen.skin === SKU, seen.skin ?? 'none');
    report("B's result card draws and names it", seen.drawn && seen.caption.includes(NAME), seen.caption);
    if (stage === '3d') {
      const shown = await b.page
        .waitFor(`/piece:them-scissors-${SKU}/.test(${stageObjects})`, { label: "A's skinned scissors on B's table", timeoutMs: 10_000 })
        .then(() => true, () => false);
      report("3D stage: after the result A's scissors stands on B's table in A's skin", shown, (await b.page.evaluate(stageObjects)).replace(/room[:\w-]* ?|prop[:\w-]* ?/g, ''));
    }
    await a.page.waitFor(phaseIs('resolved'), { label: 'A resolved', timeoutMs: 30_000 });
    const mine = await a.page.evaluate(`document.querySelector('.verdict__move figcaption')?.textContent ?? ''`);
    report("A's own result card shows the same skin", mine.includes(NAME), mine);

    reportConsole(results, [['A', a.page], ['B', b.page]]);
    await leaveDuelIfAny(a.page);
    await leaveDuelIfAny(b.page);
    await signOut(a.page);
    await signOut(b.page);
  } catch (err) {
    await dumpState([['A', a.page], ['B', b.page]]);
    throw err;
  } finally {
    await a.close();
    await b.close();
  }
  if (results.failures) throw new ScriptError(`${results.failures} check(s) failed`);
  if (!process.exitCode) console.log(`\nAll skin checks passed${stage === '3d' ? ' (3D stage)' : ''}.`);
});
