#!/usr/bin/env node
// Phase 1 end-to-end check in Chrome: sign in, Basic profile, backend /me, refresh, theme, sign out.
// Usage: node scripts/e2e-login.mjs [--user 1] [--flow password|pkce|pkce-manual] [--shots <dir>]
//   password     dev-only password grant with test user N (headless)
//   pkce         Authorization Code + PKCE, typing test user N into the IAM login page (headless)
//   pkce-manual  Authorization Code + PKCE in a visible window: YOU sign in with your own AccelByte account; the
//                script only watches location.host until IAM redirects back, then runs every check automatically.
// Needs `pnpm dev`. Credentials come from .env via loadEnv(); credentials, tokens, and URL queries are never printed.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { env, loadEnv, run, ScriptError } from './lib/ags.mjs';
import { launchChrome } from './lib/cdp.mjs';
import { APP, clickSignOut, openDevSignIn, openScreen, rowsExpr, textIncludes, unexpectedProblems } from './lib/e2e.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const FLOWS = ['password', 'pkce', 'pkce-manual'];

run(async () => {
  loadEnv();
  const n = arg('user', '1');
  const flow = arg('flow', 'password');
  if (!FLOWS.includes(flow)) throw new ScriptError(`--flow must be one of ${FLOWS.join(', ')}`);
  const manual = flow === 'pkce-manual';
  // SECURITY: no screenshots in manual mode, so nothing of the person's own account is ever captured.
  const shots = manual ? null : arg('shots', null);
  // Test-user credentials are read only by the flows that type them.
  const credentials = () => ({ username: env(`AB_TEST_USER_${n}_USERNAME`), password: env(`AB_TEST_USER_${n}_PASSWORD`) });
  if (shots) mkdirSync(shots, { recursive: true });

  let failures = 0;
  const report = (name, ok, detail = '') => {
    if (!ok) failures += 1;
    console.log(`[${ok ? 'OK' : 'FAIL'}] ${name}${detail ? `: ${detail}` : ''}`);
  };
  const tokenPosts = (page, path) => page.network.filter((r) => r.method === 'POST' && r.url.endsWith(path));

  const { page, close } = await launchChrome({ port: 9340, headless: !manual });
  try {
    await page.goto(APP);
    await page.waitFor(textIncludes('Sign in with AccelByte'), { label: 'app loaded' });
    if (shots) await page.screenshot(join(shots, 'signed-out-1280.png'));

    if (flow === 'pkce' || manual) {
      await page.click('button', 'Sign in with AccelByte');
      await page.waitFor(`location.host !== 'localhost:5173'`, { label: 'IAM login page' });
      const loginPage = await page.location();
      if (loginPage.includes('/auth/error')) throw new ScriptError(`IAM refused the authorize request (${loginPage}); check the rps-web redirect URI`);
      if (manual) {
        // SECURITY: from here until the redirect, the script only reads location.host; it never reads fields or sends input.
        console.log('[ACTION] Sign in with your AccelByte account in the Chrome window that just opened (5 minutes).');
        await page.waitFor(`location.host === 'localhost:5173'`, { label: 'redirect back to the app', timeoutMs: 300_000 });
      } else {
        const { username, password } = credentials();
        await page.type('#user_name', username);
        await page.type('#password', password);
        await page.click('button', 'Sign in');
        await page.waitFor(`location.host === 'localhost:5173'`, { label: 'redirect back to the app', timeoutMs: 45_000 });
      }
    } else {
      const { username, password } = credentials();
      await openDevSignIn(page);
      await page.type('#dev-username', username);
      await page.type('#dev-password', password);
      await page.click('button', 'Sign in (dev only)');
    }
    await page.waitFor(textIncludes('Signed in as'), { label: 'signed in', timeoutMs: 45_000 });
    report(`sign in (${flow})`, true, `landed on ${await page.location()}`);
    // SECURITY: the single-use code and state must not stay in the address bar or history.
    report('authorization code and state removed from the URL', (await page.evaluate('location.search')) === '');

    await page.waitFor(`(() => { const r = ${rowsExpr}; return r['Display name'] !== 'not loaded' && !String(r['Basic profile']).startsWith('loading'); })()`, {
      label: 'account and profile loaded',
    });
    const rows = await page.evaluate(rowsExpr);
    report('IAM account loaded', Boolean(rows['User ID']), `userId ${rows['User ID']}, display name "${rows['Display name']}"`);
    report('Basic profile created or loaded', /^(created now|loaded)/.test(rows['Basic profile']), rows['Basic profile']);

    const storage = await page.evaluate(`JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })`);
    report('no JWT stored in localStorage or sessionStorage', !storage.includes('eyJ'));

    // UI v2: token and backend diagnostics live on the Log screen.
    await openScreen(page, 'log');
    await page.click('button', 'Ask the backend who I am');
    await page.waitFor(`String(${rowsExpr}['Backend /me']).startsWith('verified') || String(${rowsExpr}['Backend /me']).startsWith('failed')`, { label: 'backend /me' });
    const me = (await page.evaluate(rowsExpr))['Backend /me'];
    report('backend /me verifies the player token', me === 'verified, same userId as the token', me);

    // Sent from Node, not the page, so the expected 401 does not show up as a browser console error.
    const forged = (await fetch('http://localhost:3001/me', { headers: { Authorization: 'Bearer invalid' } })).status;
    report('backend rejects a fake token', forged === 401, `HTTP ${forged}`);

    const tokenCallsBefore = tokenPosts(page, '/iam/v3/oauth/token').length;
    await page.click('button', 'Refresh token now');
    await page.waitFor(`${rowsExpr}['Token refreshes'] === '1'`, { label: 'refresh count 1' });
    const refreshCall = tokenPosts(page, '/iam/v3/oauth/token').slice(tokenCallsBefore).at(-1);
    report('manual refresh issues a new token', refreshCall?.status === 200, refreshCall ? `POST ${refreshCall.url} ${refreshCall.status}` : 'no token request seen');
    if (shots) await page.screenshot(join(shots, 'signed-in-light-1280.png'));

    // UI v2: one stable label; the pressed state lives in aria-pressed (WAI-ARIA APG toggle button).
    await openScreen(page, 'account');
    const themeButton = `[...document.querySelectorAll('[data-screen="account"] button')].find((b) => b.textContent.includes('Dark theme'))`;
    if ((await page.evaluate(`${themeButton}?.getAttribute('aria-pressed')`)) === 'true') await page.click('[data-screen="account"] button', 'Dark theme');
    await page.click('[data-screen="account"] button', 'Dark theme');
    const dark = await page.waitFor(`document.documentElement.dataset.theme === 'dark' && ${themeButton}?.getAttribute('aria-pressed') === 'true'`, { label: 'dark theme' });
    report('theme toggle switches to dark', Boolean(dark));
    if (shots) await page.screenshot(join(shots, 'signed-in-dark-1280.png'));

    for (const width of [375, 320]) {
      await page.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: true });
      const overflow = await page.evaluate(`document.documentElement.scrollWidth - window.innerWidth`);
      report(`no horizontal overflow at ${width}px`, overflow <= 0, `scrollWidth - innerWidth = ${overflow}`);
      if (shots) await page.screenshot(join(shots, `signed-in-dark-${width}.png`));
    }
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

    const revokesBefore = tokenPosts(page, '/iam/v3/oauth/revoke').length;
    await clickSignOut(page);
    await page.waitFor(textIncludes('Signed out'), { label: 'signed out' });
    const revokes = tokenPosts(page, '/iam/v3/oauth/revoke').slice(revokesBefore);
    report('sign out revokes refresh and access tokens', revokes.length === 2 && revokes.every((r) => r.status === 200), revokes.map((r) => r.status).join(', '));

    // A brand-new player has no Basic profile yet: that first GET answers 404 by design, then the client creates one.
    const expected404 = rows['Basic profile'].startsWith('created now') ? /status of 404.*\/users\/me\/profiles\]$/ : null;
    // Plus the shared "nothing yet" 404s (no rank, no saved settings) that every E2E script accepts.
    const problems = unexpectedProblems(page.problems).filter((p) => !(expected404 && expected404.test(p)));
    report('no console errors, exceptions, or failed loads', problems.length === 0, problems.join(' | '));
  } finally {
    await close();
  }
  if (failures) throw new ScriptError(`${failures} check(s) failed`);
  console.log('\nAll Phase 1 browser checks passed.');
});
