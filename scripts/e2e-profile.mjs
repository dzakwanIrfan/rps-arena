#!/usr/bin/env node
// Profile end-to-end check (ADR 011), as test user 3 so the accounts the other scripts use (1 and 2) never change.
//   1. the Account screen shows the player card with a friend code and the identity rows;
//   2. a new look (icon, background, title) is saved to the Basic profile and is still there after signing in again;
//   3. a display name IAM refuses is flagged before saving, and Save stays off;
//   4. a valid new display name is saved, shows on the card and in the status bar;
//   5. the password and email forms flag bad input without ever being submitted;
//   6. a friend code is looked up in AGS (own code and an unknown code, so no friend request is ever sent);
//   7. cleanup always puts the original name and look back, also when a step fails.
// Password and email changes are not run here: they would change the test account's credentials in .env, and the
// email code arrives in an inbox. Their forms are checked manually (see the report of the profile feature).
// Usage: node scripts/e2e-profile.mjs   (needs `pnpm dev`)
import { loadEnv, run, ScriptError } from './lib/ags.mjs';
import { delay, launchChrome } from './lib/cdp.mjs';
import { openScreen, reportConsole, reporter, signInDev, signOut, textIncludes } from './lib/e2e.mjs';

const USER = 3;
const card = `document.querySelector('[data-player-card]')`;
const heroLook = `(() => { const a = ${card}?.querySelector('.player-card__hero .px-avatar'); return a ? { icon: a.dataset.avatarIcon, bg: a.dataset.avatarBg, title: ${card}.querySelector('[data-role="profile-title"]')?.textContent ?? '' } : null; })()`;
const cardName = `(${card}?.querySelector('[data-role="profile-name"]')?.textContent ?? '')`;
const nameCheck = `(document.querySelector('[data-edit-row="name"] [data-name-check]')?.dataset.nameCheck ?? '')`;

async function clearAndType(page, selector, text) {
  await page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.focus(); el.select(); })()`);
  await page.type(selector, text);
}

async function openAccount(page) {
  await openScreen(page, 'account');
  await page.waitFor(`!!document.querySelector('[data-edit-row="name"]') && !!${card}?.querySelector('[data-friend-code]')`, { label: 'profile loaded', timeoutMs: 30_000 });
}

async function setLook(page, look) {
  await page.click('[data-look-editor] .choice-grid--icons .choice-tile', ({ rock: 'Rock', paper: 'Paper', scissors: 'Scissors', chip: 'Chip', coin: 'Coin', trophy: 'Trophy' })[look.icon]);
  await page.click('[data-look-editor] .choice-grid--swatches .choice-tile', ({ stone: 'Stone', sage: 'Sage', ochre: 'Ochre', terracotta: 'Clay', ash: 'Ash', paper: 'Paper' })[look.bg]);
  await page.select('#look-title-select', look.title);
  const changed = await page.evaluate(`[...document.querySelectorAll('[data-look-editor] button')].some((b) => b.textContent.includes('Save look') && !b.disabled)`);
  if (!changed) return false;
  await page.click('[data-look-editor] button', 'Save look');
  await page.waitFor(textIncludes('Look saved'), { label: 'look saved', timeoutMs: 20_000 });
  return true;
}

async function setName(page, name) {
  await page.click('[data-edit-row="name"] button', 'Edit');
  await clearAndType(page, '#profile-display-name', name);
  const verdict = await page.waitFor(`['ok', 'problem'].includes(${nameCheck}) ? ${nameCheck} : null`, { label: `name check for ${name}`, timeoutMs: 20_000 });
  if (verdict !== 'ok') return verdict;
  await page.click('[data-edit-row="name"] button', 'Save');
  await page.waitFor(`${cardName} === ${JSON.stringify(name)}`, { label: `card shows ${name}`, timeoutMs: 20_000 });
  return 'ok';
}

run(async () => {
  loadEnv();
  const results = reporter();
  const { report } = results;
  const c = await launchChrome({ port: 9383 });
  const page = c.page;
  let original = null;
  try {
    await signInDev(page, USER);
    await openAccount(page);
    original = { look: await page.evaluate(heroLook), name: await page.evaluate(cardName) };
    const code = await page.evaluate(`${card}.querySelector('[data-friend-code]')?.dataset.friendCode ?? ''`);
    report('the player card shows an 8-character friend code', /^[A-Z0-9]{8}$/.test(code), code);
    report('the identity rows are there', await page.evaluate(`['name', 'country', 'dob', 'language', 'timeZone'].every((r) => document.querySelector('[data-edit-row="' + r + '"]'))`));

    // 2. A new look, then sign in again and read it back from AGS.
    const next = { icon: original.look.icon === 'coin' ? 'trophy' : 'coin', bg: original.look.bg === 'ochre' ? 'sage' : 'ochre', title: original.look.title === 'Quick Draw' ? 'Fair Player' : 'Quick Draw' };
    await setLook(page, next);
    report('the card shows the saved look', JSON.stringify(await page.evaluate(heroLook)) === JSON.stringify(next), JSON.stringify(await page.evaluate(heroLook)));
    await signOut(page);
    await signInDev(page, USER);
    await openAccount(page);
    const reread = await page.evaluate(heroLook);
    report('the look is still there after signing in again (Basic profile)', JSON.stringify(reread) === JSON.stringify(next), JSON.stringify(reread));

    // 3. A name IAM refuses: one character is below the namespace minimum.
    await page.click('[data-edit-row="name"] button', 'Edit');
    await clearAndType(page, '#profile-display-name', 'R');
    const refused = await page.waitFor(`${nameCheck} === 'problem' ? document.querySelector('#profile-display-name-error')?.textContent : null`, { label: 'short name refused', timeoutMs: 20_000 }).catch(() => null);
    const saveOff = await page.evaluate(`[...document.querySelectorAll('[data-edit-row="name"] button')].find((b) => b.textContent === 'Save')?.disabled === true`);
    report('a name IAM refuses is flagged on the field and cannot be saved', Boolean(refused) && saveOff, refused ?? '');
    await page.click('[data-edit-row="name"] button', 'Cancel');

    // 4. A valid temporary name.
    // Checked with IAM's input validation first: "RPS Tester 3 Temp" breaks this namespace's display name regex.
    const temp = 'RPS Tester Temp';
    const outcome = await setName(page, temp);
    report('a valid new display name is saved and shows on the card', outcome === 'ok', outcome);
    // The status bar chip reads the session, which re-read IAM after the save (refreshAccount).
    const bar = await page.waitFor(`(document.querySelector('.statusbar__player')?.textContent ?? '').includes(${JSON.stringify(temp)})`, { label: 'status bar name', timeoutMs: 15_000 }).catch(() => false);
    report('the status bar shows the new name', Boolean(bar), await page.evaluate(`document.querySelector('.statusbar__player')?.textContent ?? ''`));

    // 5. Security forms, never submitted: a submit would change the test account's credentials or send real email.
    report('a full account has the Security card', await page.waitFor(`!!document.querySelector('[data-security-editor]')`, { label: 'security card', timeoutMs: 15_000 }).then(() => true, () => false));
    await page.click('[data-security-editor] button', 'Change password');
    await page.type('#security-current-password', 'not-the-real-one');
    await page.type('#security-new-password', 'abc');
    const weak = await page.waitFor(`document.querySelector('#security-new-password-error')?.textContent ?? null`, { label: 'weak password flagged', timeoutMs: 15_000 }).catch(() => null);
    report('a new password that breaks the namespace rules is flagged', Boolean(weak), weak ?? '');
    await page.type('#security-again-password', 'abd');
    const mismatch = await page.evaluate(`document.querySelector('#security-again-password-error')?.textContent ?? ''`);
    const submitOff = await page.evaluate(`[...document.querySelectorAll('[data-security-editor] button[type="submit"]')].every((b) => b.disabled)`);
    report('a mismatched confirmation is flagged and the change stays off', mismatch.includes('not the same') && submitOff, mismatch);
    await page.click('[data-security-editor] button', 'Cancel');
    await page.click('[data-security-editor] button', 'Change email');
    await page.type('#security-new-email', 'not-an-address');
    report('an invalid email address cannot request a code', await page.evaluate(`[...document.querySelectorAll('[data-security-editor] button')].find((b) => b.textContent.includes('Send code'))?.disabled === true`));
    await page.click('[data-security-editor] button', 'Cancel');
    report('cancel closes the security forms', await page.evaluate(`!document.querySelector('[data-security-editor] form')`));

    // 6. Friend codes on the Friends screen, without sending a request: the player's own code and an unknown one.
    await openScreen(page, 'friends');
    const friendError = `document.querySelector('#friend-id-error')?.textContent ?? null`;
    await clearAndType(page, '#friend-id', code.toLowerCase());
    await page.click('button', 'Send friend request');
    const own = await page.waitFor(friendError, { label: 'own code answer', timeoutMs: 20_000 }).catch(() => null);
    report('a friend code is looked up in AGS; your own code is caught before any request', String(own).includes('your own code'), own ?? '');
    await clearAndType(page, '#friend-id', 'ZZZZ9999');
    await page.click('button', 'Send friend request');
    const unknown = await page.waitFor(`(${friendError} ?? '').includes('No player') ? ${friendError} : null`, { label: 'unknown code answer', timeoutMs: 20_000 }).catch(() => null);
    report('an unknown friend code says no player has it', Boolean(unknown), unknown ?? '');
    await clearAndType(page, '#friend-id', '');

    reportConsole(results, [['user 3', page]]);
  } finally {
    // 5. Put the original name and look back, whatever happened above.
    if (original) {
      try {
        await openAccount(page);
        if ((await page.evaluate(cardName)) !== original.name) {
          const back = await setName(page, original.name);
          report('cleanup: the original display name is back', back === 'ok', back);
        }
        const now = await page.evaluate(heroLook);
        if (JSON.stringify(now) !== JSON.stringify(original.look)) {
          await setLook(page, original.look);
          report('cleanup: the original look is back', JSON.stringify(await page.evaluate(heroLook)) === JSON.stringify(original.look));
        }
      } catch (err) {
        report('cleanup', false, err instanceof Error ? err.message : String(err));
      }
    }
    await delay(200);
    await signOut(page).catch(() => undefined);
    await c.close();
  }
  if (results.failures) throw new ScriptError(`${results.failures} check(s) failed`);
  console.log('\nAll profile checks passed.');
});
