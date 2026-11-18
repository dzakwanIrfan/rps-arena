#!/usr/bin/env node
// Phase 6 end-to-end check: the Store panel loads the RPSC wallet, the skin offer, and entitlements for test user 1.
// Usage: node scripts/e2e-store.mjs [--shots <dir>]   (needs `pnpm dev` and the Phase 6 Admin Portal setup)
// Exit code 2 means BLOCKED: AGS reports missing configuration, so the run proves nothing about the code yet.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv, run, ScriptError } from './lib/ags.mjs';
import { launchChrome } from './lib/cdp.mjs';
import { openScreen, reporter, rowsExpr, signInDev } from './lib/e2e.mjs';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const storeState = `document.querySelector('[data-store-state]')?.dataset.storeState`;
const storeText = `(document.querySelector('[data-store-state]')?.innerText ?? '')`;
// UI v2 shows the skin's name; the SKU stays machine-readable on the Store card.
// UI v2 shows the balance once, as a large number; the value is machine-readable on the wallet.
const balanceExpr = `Number(document.querySelector('[data-balance]')?.dataset.balance)`;
const equippedSku = `(document.querySelector('[data-store-state]')?.dataset.equippedSku ?? '')`;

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
    const rows = await page.evaluate(rowsExpr);
    const balance = await page.evaluate(balanceExpr);
    report('wallet balance is a number', Number.isInteger(balance) && balance >= 0, `RPSC=${balance}`);
    report('equipped skin comes from rps-settings', typeof rows['Equipped skin'] === 'string', `${rows['Equipped skin']} (${await page.evaluate(equippedSku) || 'none'})`);
    const offer = await page.evaluate(`document.querySelector('[data-sku]')?.dataset.sku ?? null`);
    if (!offer) {
      console.log('[BLOCKED] skin-rock-gold is not in the published store yet');
      process.exitCode = 2;
      return;
    }
    report('skin offer listed by SKU', offer === 'skin-rock-gold', offer);

    // Buy once (Platform charges the catalog price and grants the entitlement), then equip it in rps-settings.
    const row = `document.querySelector('[data-sku="skin-rock-gold"]')`;
    const rowText = `(${row}?.innerText ?? '')`;
    const coins = () => page.evaluate(balanceExpr);
    if (!(await page.evaluate(`${rowText}.includes('owned')`))) {
      const before = await coins();
      if (before < 50) {
        console.log(`[BLOCKED] player 1 has ${before} RPSC; win ${Math.ceil((50 - before) / 10)} more match(es) with \`node scripts/e2e-match.mjs\``);
        process.exitCode = 2;
        return;
      }
      await page.click('[data-sku="skin-rock-gold"] button', 'Buy');
      // UI v2 asks before spending coins.
      await page.click('dialog[open] button', 'Buy');
      await page.waitFor(`${rowText}.includes('owned')`, { label: 'skin owned', timeoutMs: 20_000 });
      const after = await coins();
      report('buying charges the catalog price', before - after === 50, `${before} -> ${after} RPSC`);
    } else {
      report('skin already owned from an earlier run', true);
    }
    report('the skin can be bought only once', !(await page.evaluate(`[...${row}.querySelectorAll('button')].some((b) => b.textContent.includes('Buy'))`)));

    if ((await page.evaluate(equippedSku)) !== 'skin-rock-gold') {
      await page.click('[data-sku="skin-rock-gold"] button', 'Equip');
      await page.waitFor(`${equippedSku} === 'skin-rock-gold'`, { label: 'skin equipped', timeoutMs: 20_000 });
    }
    // Reload (signInDev navigates again): the equipped skin must come back from Cloud Save, not from page memory.
    await signInDev(page, 1);
    const equipped = await page.waitFor(`${storeState} === 'ready' ? ${equippedSku} : null`, { label: 'store after reload' });
    report('equipped skin survives a reload (rps-settings)', equipped === 'skin-rock-gold', equipped);
    if (shots) await page.screenshot(join(shots, 'store-owned-1280.png'));
    if (results.failures > 0) throw new ScriptError(`${results.failures} check(s) failed`);
    console.log('\nAll store checks passed.');
  } finally {
    await close();
  }
});
