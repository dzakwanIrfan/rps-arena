#!/usr/bin/env node
// Phase 6 end-to-end check: the Store panel loads the RPSC wallet, the nine-skin catalog (ADR 006), entitlements,
// and the per-move loadout for test user 1, then buys and equips skin-rock-gold.
// Usage: apps/server/node_modules/.bin/tsx scripts/e2e-store.mjs [--shots <dir>]   (tsx: it reads the skin SKUs from
//        ags-config.ts; needs `pnpm dev` and `pnpm ags:setup --apply`)
// Exit code 2 means BLOCKED: AGS reports missing configuration, so the run proves nothing about the code yet.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv, run, ScriptError } from './lib/ags.mjs';
import { launchChrome } from './lib/cdp.mjs';
import { AGS_CONFIG } from '../packages/shared/src/ags-config.ts';
import { openScreen, reporter, signInDev } from './lib/e2e.mjs';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const storeState = `document.querySelector('[data-store-state]')?.dataset.storeState`;
const storeText = `(document.querySelector('[data-store-state]')?.innerText ?? '')`;
// UI v2 shows the balance once, as a large number; the value is machine-readable on the wallet. The loadout shows
// skin names; the SKU per move is machine-readable on the Store card (data-loadout-rock, -paper, -scissors).
const balanceExpr = `Number(document.querySelector('[data-balance]')?.dataset.balance)`;
const loadoutRock = `(document.querySelector('[data-store-state]')?.dataset.loadoutRock ?? '')`;
const SKIN_SKUS = Object.keys(AGS_CONFIG.skins);
const listedSkus = `[...document.querySelectorAll('.skin-card[data-sku]')].map((c) => c.dataset.sku)`;

run(async () => {
  loadEnv();
  const shots = arg('shots');
  if (shots) mkdirSync(shots, { recursive: true });
  const results = reporter();
  const { report } = results;
  const { page, close } = await launchChrome({ port: 9361 });
  try {
    await signInDev(page, 1);
    await openScreen(page, 'store');
    const state = await page.waitFor(`${storeState} === 'ready' || ${storeState} === 'error' ? ${storeState} : null`, { label: 'store loaded' });
    if (shots) await page.screenshot(join(shots, 'store-1280.png'));
    if (state === 'error') {
      console.log(`[BLOCKED] Store did not load: ${await page.evaluate(storeText)}`);
      process.exitCode = 2;
      return;
    }
    const balance = await page.evaluate(balanceExpr);
    report('wallet balance is a number', Number.isInteger(balance) && balance >= 0, `RPSC=${balance}`);
    const slots = await page.evaluate(`document.querySelectorAll('.loadout__slot').length`);
    report('the loadout has one slot per move', slots === 3, `${slots} slots, rock=${(await page.evaluate(loadoutRock)) || 'default'}`);
    const listed = await page.evaluate(listedSkus);
    if (!listed.includes('skin-rock-gold')) {
      console.log('[BLOCKED] skin-rock-gold is not in the published store yet');
      process.exitCode = 2;
      return;
    }
    const missingSkus = SKIN_SKUS.filter((sku) => !listed.includes(sku));
    if (missingSkus.length) {
      console.log(`[BLOCKED] ${missingSkus.length} skin(s) not in the published store yet (${missingSkus.join(', ')}); run \`pnpm ags:setup --apply\``);
      process.exitCode = 2;
      return;
    }
    report('all skins in ags-config.ts are listed by SKU', listed.length === SKIN_SKUS.length, `${listed.length} cards`);

    // Buy once (Platform charges the catalog price and grants the entitlement), then equip it in rps-settings.
    const row = `document.querySelector('[data-sku="skin-rock-gold"]')`;
    const rowText = `(${row}?.innerText ?? '')`;
    const coins = () => page.evaluate(balanceExpr);
    let boughtNow = false;
    if (!(await page.evaluate(`${rowText}.includes('owned')`))) {
      const before = await coins();
      if (before < 50) {
        console.log(`[BLOCKED] player 1 has ${before} RPSC; win ${Math.ceil((50 - before) / 10)} more match(es) with \`node scripts/e2e-match.mjs\``);
        process.exitCode = 2;
        return;
      }
      await page.click('[data-sku="skin-rock-gold"] button', 'Buy');
      // UI v2 previews the skin and asks before spending coins.
      await page.click('dialog[open] button', 'Buy');
      await page.waitFor(`${rowText}.includes('owned')`, { label: 'skin owned', timeoutMs: 20_000 });
      const after = await coins();
      report('buying charges the catalog price', before - after === 50, `${before} -> ${after} RPSC`);
      boughtNow = true;
    } else {
      report('skin already owned from an earlier run', true);
    }
    report('the skin can be bought only once', !(await page.evaluate(`[...${row}.querySelectorAll('button')].some((b) => b.textContent.includes('Buy'))`)));

    if ((await page.evaluate(loadoutRock)) !== 'skin-rock-gold') {
      // Right after a purchase the dialog offers the next step; otherwise the card's Equip toggle does it.
      if (boughtNow && (await page.evaluate(`document.querySelector('dialog[open]') !== null`))) await page.click('dialog[open] button', 'Equip on Rock');
      else await page.click('[data-sku="skin-rock-gold"] button', 'Equip');
      await page.waitFor(`${loadoutRock} === 'skin-rock-gold'`, { label: 'skin equipped on rock', timeoutMs: 20_000 });
    }
    if (await page.evaluate(`document.querySelector('dialog[open]') !== null`)) await page.click('dialog[open] button', 'Close');

    // The Owned filter shows exactly the owned cards.
    await page.click('.store-filter button', 'Owned');
    const ownedOnly = await page.evaluate(`[...document.querySelectorAll('.skin-card')].every((c) => c.innerText.includes('owned'))`);
    report('the Owned filter shows only owned skins', ownedOnly);
    await page.click('.store-filter button', 'All');

    // Reload (signInDev navigates again): the loadout must come back from Cloud Save, not from page memory.
    await signInDev(page, 1);
    const equipped = await page.waitFor(`${storeState} === 'ready' ? ${loadoutRock} : null`, { label: 'store after reload' });
    report('the rock slot survives a reload (rps-settings loadout)', equipped === 'skin-rock-gold', equipped);
    if (shots) await page.screenshot(join(shots, 'store-owned-1280.png'));
    if (results.failures > 0) throw new ScriptError(`${results.failures} check(s) failed`);
    console.log('\nAll store checks passed.');
  } finally {
    await close();
  }
});
