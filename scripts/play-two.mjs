#!/usr/bin/env node
// Opens two visible game windows side by side, each signed in with a test account, for manual two-player testing
// (Quick Match, Private Duel, Liar's Table).
//   pnpm play                      users 1 and 2
//   pnpm play --users 1,3          any two test users from .env (AB_TEST_USER_n_USERNAME / _PASSWORD)
//   pnpm play --debug              both windows open with the gameplay Debug Drawer (?debug=1)
//   pnpm play --reduced-motion     both windows ask for prefers-reduced-motion: reduce
//   pnpm play --width 760 --height 900
// Starts `pnpm dev` when the client (:5173) or the server (:3001) is not up, and stops it again on exit.
// Ctrl+C (or closing both windows) signs both accounts out, which revokes their tokens, and removes the throwaway
// Chrome profiles. SECURITY: passwords come from .env through loadEnv and are typed into the dev sign-in form; this
// script never prints a password, a token, or a header.
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { env, loadEnv, run, ScriptError } from './lib/ags.mjs';
import { delay, launchChrome } from './lib/cdp.mjs';
import { APP, rowsExpr, signInDev, signOut } from './lib/e2e.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const CLIENT = 'http://localhost:5173/';
const HEALTH = 'http://localhost:3001/health';
const PORTS = [9391, 9392]; // apart from the E2E scripts (9334-9380)

function option(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : fallback;
}

async function up(url) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(2_000) })).ok;
  } catch {
    return false;
  }
}

// Starts `pnpm dev` in its own process group, so stopping it also stops the client and the server under it.
async function ensureDevServer() {
  if ((await up(CLIENT)) && (await up(HEALTH))) {
    console.log('[OK] dev server already running (client :5173, server :3001)');
    return null;
  }
  console.log('[..] starting pnpm dev (client :5173, server :3001)');
  const child = spawn('pnpm', ['dev'], { cwd: ROOT, stdio: 'ignore', detached: true });
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if ((await up(CLIENT)) && (await up(HEALTH))) {
      console.log('[OK] dev server is up');
      return child;
    }
    if (child.exitCode !== null) throw new ScriptError('pnpm dev stopped on its own. Run it by hand to see why.');
    await delay(1_000);
  }
  stopDevServer(child);
  throw new ScriptError('pnpm dev did not answer within 90 s.');
}

function stopDevServer(child) {
  if (!child || child.exitCode !== null) return;
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    // already gone
  }
}

run(async () => {
  loadEnv();
  const users = option('users', '1,2')
    .split(',')
    .map((n) => Number(n.trim()));
  if (users.length !== 2 || users.some((n) => !Number.isInteger(n) || n < 1) || users[0] === users[1]) {
    throw new ScriptError('--users takes two different test user numbers, for example --users 1,2');
  }
  for (const n of users) {
    if (!env(`AB_TEST_USER_${n}_USERNAME`, { required: false }) || !env(`AB_TEST_USER_${n}_PASSWORD`, { required: false })) {
      throw new ScriptError(`Test user ${n} is not in .env (AB_TEST_USER_${n}_USERNAME / _PASSWORD). Check with pnpm check:env.`);
    }
  }
  const width = Number(option('width', 760));
  const height = Number(option('height', 900));
  const query = process.argv.includes('--debug') ? '?debug=1' : '';
  const reducedMotion = process.argv.includes('--reduced-motion');

  console.log(`Two game windows for test users ${users.join(' and ')}${query ? ', Debug Drawer open' : ''}${reducedMotion ? ', reduced motion' : ''}.`);
  console.log('Note: one account signs in at one place only. Lobby drops the older connection (code 4041), so do not run');
  console.log('      the E2E scripts with these accounts while the windows are open.\n');

  const dev = await ensureDevServer();
  const windows = [];
  let stopping = false;

  async function stop(reason) {
    if (stopping) return;
    stopping = true;
    console.log(`\n[..] ${reason}: signing out and closing`);
    for (const w of windows) {
      if (w.closed) {
        console.log(`[--] window ${w.n}: closed by hand, its tokens simply expire`);
        // Chrome is gone, but its throwaway profile is still on disk.
        await w.chrome.close().catch(() => undefined);
        continue;
      }
      const out = await signOut(w.chrome.page).then(
        () => true,
        () => false,
      );
      console.log(out ? `[OK] window ${w.n}: signed out (tokens revoked)` : `[--] window ${w.n}: sign-out did not finish`);
      await w.chrome.close();
    }
    stopDevServer(dev);
    if (dev) console.log('[OK] pnpm dev stopped');
  }

  try {
    for (const [i, n] of users.entries()) {
      const chrome = await launchChrome({
        port: PORTS[i],
        width,
        height,
        headless: false,
        reducedMotion,
        x: i * (width + 10),
        y: 0,
        emulateViewport: false,
        profilePrefix: 'rps-play-',
      });
      const w = { n, chrome, closed: false };
      chrome.exited.then(() => {
        w.closed = true;
      });
      windows.push(w);
    }

    await Promise.all(
      windows.map(async (w) => {
        try {
          await signInDev(w.chrome.page, w.n, { url: `${APP}${query}` });
          const name = await w.chrome.page
            .waitFor(`(() => { const v = ${rowsExpr}['Display name']; return v && v !== 'not loaded' ? v : null; })()`, { label: 'display name', timeoutMs: 15_000 })
            .catch(() => `test user ${w.n}`);
          console.log(`[OK] window ${w.n}: signed in as ${name}`);
        } catch (err) {
          const shown = await w.chrome.page
            .evaluate(`document.querySelector('.error')?.textContent ?? document.querySelector('[role="status"]')?.textContent ?? ''`)
            .catch(() => '');
          throw new ScriptError(`window ${w.n}: sign-in failed (${err instanceof Error ? err.message : 'unknown'})${shown ? `. Screen says: ${shown}` : ''}`);
        }
      }),
    );

    console.log('\nPlaying. Press Ctrl+C here to sign both accounts out and close the windows.');
    await new Promise((done) => {
      process.once('SIGINT', () => done('Ctrl+C'));
      process.once('SIGTERM', () => done('stopped'));
      Promise.all(windows.map((w) => w.chrome.exited)).then(() => done('both windows closed'));
    }).then(stop);
  } catch (err) {
    await stop('error');
    throw err;
  }
});
