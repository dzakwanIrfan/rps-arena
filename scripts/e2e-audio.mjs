#!/usr/bin/env node
// Audio end-to-end check (ADR 014, docs/rematch-clash-audio/04 section 9.2), as test user 3.
//   1. the title screen loads with no AudioContext at all and no console warning (Chrome's autoplay warning would
//      fail every E2E script);
//   2. the first real click (signing in) starts audio: score-row "Audio" is "running", with exactly one context;
//   3. "Test sound" plays the hyoshigi cue, baked from code (bake time recorded), with no audio file requested;
//   4. the status bar popover opens on "Sound settings" with focus on Music, the arrow keys change the level, and
//      Escape closes it with focus back on its button;
//   5. Mute is saved in this browser and is still on after signing out and in again; unmuting confirms with a click;
//   6. the console stays clean throughout.
//   7. the music (ADR 014, phase 10): one loop once signed in and baked, none after signing out, one again after
//      signing in.
//   8. the Account card "Stage" (ADR 015, docs/threejs-immersion/02 section 4.3), in a second browser with the 3D stage
//      forced: "Calm stage" flips aria-pressed and is still on after signing out and in; with --reduced-motion it is
//      locked on with its reason. The setting is put back afterwards.
// Chrome runs with --mute-audio (launchChrome's default): the context still runs, nothing reaches the speakers.
// Usage: node scripts/e2e-audio.mjs [--reduced-motion]   (needs `pnpm dev`)
import { loadEnv, run, ScriptError } from './lib/ags.mjs';
import { delay, launchChrome } from './lib/cdp.mjs';
import { APP, openDevSignIn, openScreen, reportConsole, reporter, rowsExpr, signInDev, signOut } from './lib/e2e.mjs';

const USER = 3;
const row = (label) => `(${rowsExpr}[${JSON.stringify(label)}] ?? '')`;
// Counts every AudioContext the page makes, from before the app's first line runs.
const COUNT_CONTEXTS = `(() => {
  window.__audioContexts = 0;
  const Native = window.AudioContext;
  if (!Native) return;
  window.AudioContext = class extends Native {
    constructor(...args) {
      super(...args);
      window.__audioContexts += 1;
    }
  };
})();`;
// Sound files by extension. The client's own source modules under src/audio/ are code, not sound.
const AUDIO_FILE = /\.(ogg|oga|mp3|wav|m4a|aac|flac|opus|webm)$/i;
const mute = (scope) => `document.querySelector('${scope} .sound-mute')`;

run(async () => {
  loadEnv();
  const results = reporter();
  const { report } = results;
  const reducedMotion = process.argv.includes('--reduced-motion');
  const c = await launchChrome({ port: 9384, reducedMotion });
  const page = c.page;
  try {
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: COUNT_CONTEXTS });

    // 1. Title screen: nothing made, nothing logged.
    await page.goto(APP);
    await openDevSignIn(page);
    await delay(1_000);
    const before = await page.evaluate(`window.__audioContexts`);
    report('the title screen makes no AudioContext before a click', before === 0, `contexts: ${before}`);
    report('the title screen logs no warning', page.problems.length === 0, page.problems.join(' | '));

    // 2. Signing in is the first click.
    await signInDev(page, USER);
    const state = await page.waitFor(`${row('Audio')} === 'running' ? 'running' : null`, { label: 'audio running', timeoutMs: 10_000 }).catch(() => null);
    const made = await page.evaluate(`window.__audioContexts`);
    report('the first click starts audio: "Audio" is running', state === 'running', `state: ${await page.evaluate(row('Audio'))}`);
    report('exactly one AudioContext', made === 1, `contexts: ${made}`);
    const music = await page.waitFor(`${row('BGM instances')} === '1' ? '1' : null`, { label: 'music started', timeoutMs: 20_000 }).catch(() => null);
    report('the music starts once signed in and baked: "BGM instances" is 1', music === '1', `instances: ${await page.evaluate(row('BGM instances'))}, ${await page.evaluate(row('Music'))}`);

    // A previous run may have left this browser profile muted; a fresh profile never is, but start from a known state.
    await openScreen(page, 'account');
    if ((await page.evaluate(row('Muted'))) === 'yes') await page.click('[data-screen="account"] .sound-mute', 'Mute');

    // 3. Test sound.
    await page.click('[data-screen="account"] button', 'Test sound');
    const cue = await page.waitFor(`${row('Last cue')} === 'hyoshigi-double' ? 'hyoshigi-double' : null`, { label: 'test sound played', timeoutMs: 5_000 }).catch(() => null);
    report('"Test sound" plays the hyoshigi cue', cue === 'hyoshigi-double', `last cue: ${await page.evaluate(row('Last cue'))}`);
    const bake = await page.evaluate(row('Bake time'));
    report('every cue was baked from code, with the time measured', (bake.match(/[a-z-]+ [\d.]+ ms/g) ?? []).length === 19, bake);

    // 4. The status bar popover (1280 px wide: the settings button is shown from 600 px).
    await page.click('.statusbar__sound-settings', 'Sound settings');
    const opened = await page.waitFor(`document.querySelector('.sound-popover')?.matches(':popover-open') ? document.activeElement?.id : null`, { label: 'popover open' }).catch(() => null);
    report('"Sound settings" opens the popover with focus on Music', opened === 'hud-music', `focus: ${opened}`);
    const musicBefore = await page.evaluate(row('Music'));
    await page.press('ArrowLeft');
    const musicAfter = await page.waitFor(`${row('Music')} !== ${JSON.stringify(musicBefore)} ? ${row('Music')} : null`, { label: 'music level', timeoutMs: 3_000 }).catch(() => null);
    report('the arrow key lowers Music by one step', musicBefore === '50%' && musicAfter === '40%', `${musicBefore} -> ${musicAfter}`);
    await page.press('ArrowRight');
    await page.press('Escape');
    const closed = await page
      .waitFor(`!document.querySelector('.sound-popover')?.matches(':popover-open') ? (document.activeElement?.classList.contains('statusbar__sound-settings') ? 'button' : 'elsewhere') : null`, { label: 'popover closed' })
      .catch(() => null);
    report('Escape closes it and focus goes back to its button', closed === 'button', `focus: ${closed}`);
    report('Music is back at 50%', (await page.evaluate(row('Music'))) === '50%');

    // 5. Mute survives signing in again.
    await page.click('[data-screen="account"] .sound-mute', 'Mute');
    const muted = await page.waitFor(`${row('Muted')} === 'yes' && ${mute('.statusbar')}?.getAttribute('aria-pressed') === 'true'`, { label: 'muted' }).catch(() => false);
    report('Mute turns sound off in the drawer and on the status bar toggle', muted === true);
    await signOut(page);
    await signInDev(page, USER);
    const again = await page.waitFor(`${row('BGM instances')} === '1' ? '1' : null`, { label: 'music again', timeoutMs: 20_000 }).catch(() => null);
    report('one music loop again after signing in again', again === '1', `instances: ${await page.evaluate(row('BGM instances'))}`);
    const still = await page.evaluate(`${row('Muted')} === 'yes' && ${mute('.statusbar')}?.getAttribute('aria-pressed') === 'true'`);
    report('Mute is still on after signing out and in again', still === true, `muted: ${await page.evaluate(row('Muted'))}`);
    await openScreen(page, 'account');
    await page.click('[data-screen="account"] .sound-mute', 'Mute');
    const confirmed = await page.waitFor(`${row('Muted')} === 'no' && ${row('Last cue')} === 'ui-click'`, { label: 'unmuted', timeoutMs: 5_000 }).catch(() => false);
    report('unmuting confirms with a click sound', confirmed === true, `last cue: ${await page.evaluate(row('Last cue'))}`);

    // No audio file anywhere: every sound is made in the browser.
    const files = page.network.filter((r) => AUDIO_FILE.test(r.url)).map((r) => r.url);
    report('no audio file is requested', files.length === 0, files.join(', '));
    reportConsole(results, [['user 3', page]]);
    await signOut(page);
  } finally {
    await c.close();
  }

  // 8. The stage settings card (ADR 015).
  const s = await launchChrome({ port: 9385, reducedMotion, stage: '3d' });
  try {
    const page = s.page;
    const calm = `[...document.querySelectorAll('[data-stage-settings] button')].find((b) => b.textContent.includes('Calm stage'))`;
    await signInDev(page, USER);
    await openScreen(page, 'account');
    await page.waitFor(`!!document.querySelector('[data-stage-settings]')`, { label: 'Stage card', timeoutMs: 20_000 });
    if (reducedMotion) {
      const locked = await page.evaluate(`(${calm}).disabled && (${calm}).getAttribute('aria-pressed') === 'true' && document.querySelector('[data-stage-settings]').innerText.includes('Your system asks for reduced motion')`);
      report('Stage card: with reduced motion, Calm stage is locked on and says why', locked === true);
    } else {
      const before = await page.evaluate(`(${calm}).getAttribute('aria-pressed')`);
      await page.click('[data-stage-settings] button', 'Calm stage');
      const flipped = await page.evaluate(`(${calm}).getAttribute('aria-pressed')`);
      report('Stage card: Calm stage flips aria-pressed', before === 'false' && flipped === 'true', `${before} -> ${flipped}`);
      await signOut(page);
      await signInDev(page, USER);
      await openScreen(page, 'account');
      await page.waitFor(`!!document.querySelector('[data-stage-settings]')`, { label: 'Stage card again', timeoutMs: 20_000 });
      report('Stage card: Calm stage is still on after signing out and in', (await page.evaluate(`(${calm}).getAttribute('aria-pressed')`)) === 'true');
      await page.click('[data-stage-settings] button', 'Calm stage');
    }
    reportConsole(results, [['user 3 (stage)', page]]);
    await signOut(page);
  } finally {
    await s.close();
  }

  if (results.failures) throw new ScriptError(`${results.failures} check(s) failed`);
  console.log(`\nAll audio checks passed${reducedMotion ? ' (reduced motion)' : ''}.`);
});
