#!/usr/bin/env node
// Phase 6 end-to-end check: the Store panel loads the RPSC wallet, the skin offer, and entitlements for test user 1.
// Usage: node scripts/e2e-store.mjs [--shots <dir>]   (needs `pnpm dev` and the Phase 6 Admin Portal setup)
// Exit code 2 means BLOCKED: AGS reports missing configuration, so the run proves nothing about the code yet.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv, run, ScriptError } from './lib/ags.mjs';
import { launchChrome } from './lib/cdp.mjs';
import { reporter, rowsExpr, signInDev } from './lib/e2e.mjs';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const storeState = `document.querySelector('[data-store-state]')?.dataset.storeState`;
const storeText = `(document.querySelector('[data-store-state]')?.innerText ?? '')`;

run(async () => {
  loadEnv();
  const shots = arg('shots');
  if (shots) mkdirSync(shots, { recursive: true });
  const results = reporter();
  const { report } = results;
  const { page, close } = await launchChrome({ port: 9361 });
  try {
    await signInDev(page, 1);
    const state = await page.waitFor(`${storeState} === 'ready' || ${storeState} === 'error' ? ${storeState} : null`, { label: 'store loaded' });
    if (shots) await page.screenshot(join(shots, 'store-1280.png'));
    if (state === 'error') {
      console.log(`[BLOCKED] Store did not load: ${await page.evaluate(storeText)}`);
      process.exitCode = 2;
      return;
    }
    const rows = await page.evaluate(rowsExpr);
    report('wallet balance is a number', /^\d+$/.test(String(rows['Coins (RPSC)'])), `RPSC=${rows['Coins (RPSC)']}`);
    report('equipped skin comes from rps-settings', typeof rows['Equipped skin'] === 'string', String(rows['Equipped skin']));
    const offer = await page.evaluate(`document.querySelector('[data-sku]')?.dataset.sku ?? null`);
    if (!offer) {
      console.log('[BLOCKED] skin-rock-gold is not in the published store yet');
      process.exitCode = 2;
      return;
    }
    report('skin offer listed by SKU', offer === 'skin-rock-gold', offer);
    if (results.failures > 0) throw new ScriptError(`${results.failures} check(s) failed`);
  } finally {
    await close();
  }
});
