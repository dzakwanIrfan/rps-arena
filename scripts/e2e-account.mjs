#!/usr/bin/env node
// Phase 10 (ADR 008) end-to-end check in Chrome: headless guest accounts, game vs publisher user ID, sign-ins.
// Usage: node scripts/e2e-account.mjs [--flow guest|upgrade-manual|discord-manual]
//   guest           (default, headless) a fresh guest (Device ID) is a headless account with its own game user ID and
//                   a separate publisher user ID; it is not offered an Unlink for its only sign-in; signing in again
//                   with the same device ID opens the same game user. Test user 3 reads as a full account.
//   upgrade-manual  a visible window signs in a fresh guest; YOU type an email you own, the emailed code, a player
//                   name, a password, and a date of birth on the Account screen. The script only waits for "Account type:
//                   Full" and then checks that the game user ID did not change.
//   discord-manual  a visible window; YOU click "Sign in with Discord" and approve in the Discord popup. The script
//                   waits for the sign-in and checks that the account lists Discord as a linked sign-in. A Discord
//                   account linked earlier opens that account; a new one starts a headless player (ADR 008).
// Needs `pnpm dev` and the Device ID login method active in the game namespace; without it the script exits 2
// (BLOCKED), like e2e-ams. Nothing secret is printed.
import { randomUUID } from 'node:crypto';
import { loadEnv, run, ScriptError } from './lib/ags.mjs';
import { launchChrome } from './lib/cdp.mjs';
import { APP, openScreen, reporter, rowsExpr, signInDev, signOut, textIncludes, unexpectedProblems } from './lib/e2e.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const FLOWS = ['guest', 'upgrade-manual', 'discord-manual'];
const DEVICE_ID_KEY = 'rps:device-id'; // apps/client/src/ags/deviceId.ts

// Missing Admin Portal setup: the result would be meaningless, so it is reported as BLOCKED, not FAIL.
class Blocked extends Error {}

// 4xx the flows cause by design; the browser logs them as console errors, so they are dropped.
const EXPECTED = [
  /status of 404.*\/users\/me\/profiles\]$/, // no Basic profile until the client creates one
  /status of 404.*\/users\/availability\]$/, // IAM's "this name is free" answer during the upgrade check
];
const problemsOf = (page) => unexpectedProblems(page.problems).filter((p) => !EXPECTED.some((re) => re.test(p)));

const accountReady = `(() => { const r = ${rowsExpr}; return r['User ID'] && r['Account type'] && !r['Account type'].startsWith('loading'); })()`;

/** Signs in as the guest whose device ID is `deviceId` and returns the Account rows. */
async function signInGuest(page, deviceId) {
  await page.goto(APP);
  await page.waitFor(textIncludes('Play as guest'), { label: 'title screen' });
  // SECURITY: a throwaway device ID made by this script, never one a real guest uses.
  await page.evaluate(`localStorage.setItem(${JSON.stringify(DEVICE_ID_KEY)}, ${JSON.stringify(deviceId)})`);
  await page.click('button', 'Play as guest');
  const signedIn = await page
    .waitFor(`${textIncludes('Signed in as')} || ${textIncludes('Guest sign-in is not enabled')}`, { label: 'guest sign-in', timeoutMs: 45_000 })
    .then(() => page.evaluate(textIncludes('Signed in as')));
  if (!signedIn) throw new Blocked('Device ID login is not active in the game namespace (Admin Portal → Auth & Account Linking → Device ID)');
  await page.waitFor(accountReady, { label: 'account loaded', timeoutMs: 30_000 });
  return page.evaluate(rowsExpr);
}

const freshDeviceId = () => randomUUID().replace(/-/g, '');

async function guestFlow({ report }) {
  const deviceId = freshDeviceId();
  const { page, close } = await launchChrome({ port: 9350, headless: true });
  try {
    // 1. A fresh guest is a headless account with its own game user ID, linked to the device platform.
    const guest = await signInGuest(page, deviceId);
    report('guest sign-in creates a headless account', guest['Account type'] === 'Headless (guest)', `${guest['Account type']}, game user ${guest['User ID']}`);
    report('the guest is linked to the device platform', guest['Linked sign-ins'] === 'Device ID (guest)', guest['Linked sign-ins']);
    await page.waitFor(`!${rowsExpr}['Publisher user ID'].startsWith('loading')`, { label: 'identity on Log' });
    const ids = await page.evaluate(rowsExpr);
    report('Log shows the game user ID as the token sub', ids['Game user ID'] === guest['User ID'], `${ids['Game user ID']} in ${ids['Game namespace']}`);
    report(
      'publisher user ID differs from the game user ID',
      ids['Publisher user ID'] !== ids['Game user ID'] && ids['Publisher namespace'] !== ids['Game namespace'],
      `publisher ${ids['Publisher user ID']} in ${ids['Publisher namespace']}`,
    );

    // 2. Negative: the guest is not offered an Unlink for its only way in. IAM itself allows it (204) and would leave
    //    an account nobody can sign in to, so the client is the guard (canUnlink).
    await openScreen(page, 'account');
    await page.waitFor(`!!document.querySelector('[data-platform="device"]')`, { label: 'device row' });
    const unlinkOffered = await page.evaluate(`!!document.querySelector('[data-platform="device"] button')`);
    report('a guest cannot unlink its only sign-in', !unlinkOffered, unlinkOffered ? 'Unlink button shown' : 'no Unlink button');
    report('the guest is offered the upgrade', await page.evaluate(textIncludes('Keep this account')));

    // 3. The device ID is the credential: signing in again with it opens the same game user, not a new guest.
    await signOut(page);
    const again = await signInGuest(page, deviceId);
    report('the same device ID opens the same guest', again['User ID'] === guest['User ID'], again['User ID']);
    await signOut(page);

    // 4. A full account (test user 3) reads as full and gets no upgrade offer.
    await signInDev(page, 3);
    await openScreen(page, 'account');
    await page.waitFor(`${rowsExpr}['Account type'] === 'Full'`, { label: 'user 3 is full' });
    report('test user 3 is a full account', true, (await page.evaluate(rowsExpr))['Linked sign-ins']);
    report('a full account is not offered the upgrade', !(await page.evaluate(textIncludes('Keep this account'))));
    await signOut(page);

    const problems = problemsOf(page);
    report('no console errors, exceptions, or failed loads', problems.length === 0, problems.join(' | '));
  } finally {
    await close();
  }
}

async function upgradeFlow({ report }) {
  const { page, close } = await launchChrome({ port: 9352, headless: false });
  try {
    const guest = await signInGuest(page, freshDeviceId());
    report('guest sign-in creates a headless account', guest['Account type'] === 'Headless (guest)', `game user ${guest['User ID']}`);
    await page.waitFor(`!${rowsExpr}['Publisher user ID'].startsWith('loading')`, { label: 'identity on Log' });
    const before = await page.evaluate(rowsExpr);
    await openScreen(page, 'account');
    // SECURITY: the script never reads or types the email, code, username, or password; it only reads the rows.
    console.log('[ACTION] In the Chrome window: Account → Keep this account. Enter your email, the code, a player name, a password, and a date of birth (10 minutes).');
    await page.waitFor(`${rowsExpr}['Account type'] === 'Full'`, { label: 'upgrade finished', timeoutMs: 600_000 });
    const after = await page.evaluate(rowsExpr);
    report('the account is now full', true);
    report('the game user ID did not change', after['User ID'] === guest['User ID'], after['User ID']);
    report('the publisher user ID did not change', after['Publisher user ID'] === before['Publisher user ID'], `${before['Publisher user ID']} -> ${after['Publisher user ID']}`);
    report('the device link stays as a second sign-in', String(after['Linked sign-ins']).includes('Device ID'), after['Linked sign-ins']);
    const problems = problemsOf(page);
    report('no console errors, exceptions, or failed loads', problems.length === 0, problems.join(' | '));
  } finally {
    await close();
  }
}

async function discordFlow({ report }) {
  const { page, close } = await launchChrome({ port: 9353, headless: false });
  try {
    await page.goto(APP);
    await page.waitFor(textIncludes('Sign in with AccelByte'), { label: 'title screen' });
    if (!(await page.evaluate(textIncludes('Sign in with Discord')))) throw new Blocked('VITE_DISCORD_CLIENT_ID is empty, so the title screen has no Discord sign-in');
    // SECURITY: the script never sees the Discord credentials or the code; it only reads the screen afterwards.
    console.log('[ACTION] In the Chrome window: click "Sign in with Discord" and approve in the Discord popup (5 minutes).');
    await page.waitFor(`${textIncludes('Signed in as')} || !!document.querySelector('.title .error')`, { label: 'Discord sign-in', timeoutMs: 300_000 });
    const error = await page.evaluate(`document.querySelector('.title .error')?.textContent ?? ''`);
    if (error) return report('Discord sign-in', false, error);
    await page.waitFor(accountReady, { label: 'account loaded', timeoutMs: 30_000 });
    const rows = await page.evaluate(rowsExpr);
    report('Discord sign-in opens a game user', Boolean(rows['User ID']), `${rows['Account type']}, game user ${rows['User ID']}`);
    report('the account lists Discord as a sign-in', String(rows['Linked sign-ins']).includes('Discord'), rows['Linked sign-ins']);
    await signOut(page);
    const problems = problemsOf(page);
    report('no console errors, exceptions, or failed loads', problems.length === 0, problems.join(' | '));
  } finally {
    await close();
  }
}

run(async () => {
  loadEnv();
  const flow = arg('flow', 'guest');
  if (!FLOWS.includes(flow)) throw new ScriptError(`--flow must be one of ${FLOWS.join(', ')}`);
  const checks = reporter();
  try {
    await (flow === 'guest' ? guestFlow(checks) : flow === 'upgrade-manual' ? upgradeFlow(checks) : discordFlow(checks));
  } catch (err) {
    if (!(err instanceof Blocked)) throw err;
    console.log(`[BLOCKED] ${err.message}`);
    process.exitCode = 2;
    return;
  }
  if (checks.failures) throw new ScriptError(`${checks.failures} check(s) failed`);
  console.log('\nAll Phase 10 account checks passed.');
});
