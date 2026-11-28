#!/usr/bin/env node
// Opens two visible game windows side by side, each signed in with a test account, for manual two-player testing
// (Quick Match, Private Duel, Liar's Table).
//   pnpm play                      users 1 and 2
//   pnpm play --users 1,3          any two test users from .env (AB_TEST_USER_n_USERNAME / _PASSWORD)
//   pnpm play --debug              both windows open with the gameplay Debug Drawer (?debug=1)
//   pnpm play --reduced-motion     both windows ask for prefers-reduced-motion: reduce
//   pnpm play --audio 1            which window you hear: 1 (default, the first user), 2, both, or none (ADR 014)
//   pnpm play --stage auto         the 3D stage: auto (default, the real GPU decides), flat, or 3d (ADR 015)
//   pnpm play --layout auto        default: two screens get one window each; one screen is split in two halves
//   pnpm play --layout split       both windows on the primary screen, left and right half
//   pnpm play --layout monitors    one window per screen (falls back to split with one screen)
//   pnpm play --layout manual --width 760 --height 900   the old fixed size, side by side
// Screens are read from Chrome itself (Window Management API, work areas without the top bar), with xrandr as the
// fallback. On a Wayland session the windows run through XWayland (--ozone-platform=x11): Wayland does not let an app
// place its own windows, X11 does.
// Starts `pnpm dev` when the client (:5173) or the server (:3001) is not up, and stops it again on exit.
// Ctrl+C (or closing both windows) signs both accounts out, which revokes their tokens, and removes the throwaway
// Chrome profiles. SECURITY: passwords come from .env through loadEnv and are typed into the dev sign-in form; this
// script never prints a password, a token, or a header.
import { execFileSync, spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { env, loadEnv, run, ScriptError } from './lib/ags.mjs';
import { delay, launchChrome } from './lib/cdp.mjs';
import { APP, rowsExpr, signInDev, signOut } from './lib/e2e.mjs';
import { parseXrandrMonitors, planLayout } from './lib/windowLayout.mjs';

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

// The screens, as work areas in desktop coordinates. First choice: ask Chrome (getScreenDetails, permission granted
// over CDP), which knows every monitor and leaves out the top bar; then xrandr; then the one screen the window is on.
async function detectScreens(chrome) {
  try {
    await chrome.page.goto(CLIENT);
    await chrome.page.waitFor(`document.readyState === 'complete'`, { label: 'client page', timeoutMs: 20_000 });
    await chrome.browserSend('Browser.grantPermissions', { permissions: ['windowManagement'], origin: new URL(CLIENT).origin });
    const found = await chrome.page.evaluate(`(async () => {
      if (!('getScreenDetails' in window)) return null;
      const d = await getScreenDetails();
      return JSON.stringify(d.screens.map((s, i) => ({ label: s.label || 'screen ' + (i + 1), left: s.availLeft, top: s.availTop, width: s.availWidth, height: s.availHeight, primary: s.isPrimary })));
    })()`);
    if (found) return { source: 'Chrome getScreenDetails', screens: JSON.parse(found) };
  } catch {
    // API missing or permission refused: try the next source.
  }
  try {
    const screens = parseXrandrMonitors(execFileSync('xrandr', ['--listmonitors'], { encoding: 'utf8', timeout: 5_000 }));
    if (screens.length) return { source: 'xrandr', screens };
  } catch {
    // no xrandr
  }
  const one = await chrome.page.evaluate(`JSON.stringify({ label: 'screen', left: screen.availLeft ?? 0, top: screen.availTop ?? 0, width: screen.availWidth, height: screen.availHeight, primary: true })`);
  return { source: 'window.screen', screens: [JSON.parse(one)] };
}

// Moves and sizes one window, then reads back what the window manager really gave it.
async function place(chrome, bounds) {
  const { windowId } = await chrome.browserSend('Browser.getWindowForTarget', { targetId: chrome.targetId });
  await chrome.browserSend('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
  const want = { left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height };
  let got = null;
  // A window that was just mapped may be moved back by the window manager once; one retry covers it.
  for (let attempt = 0; attempt < 2; attempt++) {
    await chrome.browserSend('Browser.setWindowBounds', { windowId, bounds: want });
    await delay(400);
    got = (await chrome.browserSend('Browser.getWindowBounds', { windowId })).bounds;
    if (Math.abs(got.left - want.left) <= 20 && Math.abs(got.top - want.top) <= 40) break;
  }
  return got;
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
  const layout = option('layout', 'auto');
  if (!['auto', 'split', 'monitors', 'manual'].includes(layout)) throw new ScriptError('--layout takes auto, split, monitors, or manual');
  const width = Number(option('width', 760));
  const height = Number(option('height', 900));
  const query = process.argv.includes('--debug') ? '?debug=1' : '';
  const reducedMotion = process.argv.includes('--reduced-motion');
  // Two windows of the same game make every sound twice, from two perspectives: by default only window 1 is heard.
  const audio = option('audio', '1');
  if (!['1', '2', 'both', 'none'].includes(audio)) throw new ScriptError('--audio takes 1, 2, both, or none');
  const heard = (i) => audio === 'both' || audio === String(i + 1);
  // ADR 015: visible windows use the real GPU, so they follow the production policy unless asked otherwise.
  const stage = option('stage', 'auto');
  if (!['auto', 'flat', '3d'].includes(stage)) throw new ScriptError('--stage takes auto, flat, or 3d');

  console.log(`Two game windows for test users ${users.join(' and ')}${query ? ', Debug Drawer open' : ''}${reducedMotion ? ', reduced motion' : ''}, sound from ${audio === 'both' ? 'both windows' : audio === 'none' ? 'no window' : `window ${audio}`}.`);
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
        // manual: the old fixed side-by-side start position; the other layouts move the windows over CDP afterwards
        // (a start position given here fights that move on GNOME).
        x: layout === 'manual' ? i * (width + 10) : null,
        y: layout === 'manual' ? 0 : null,
        emulateViewport: false,
        profilePrefix: 'rps-play-',
        muteAudio: !heard(i),
        stage,
        // Wayland ignores where an app asks its window to go; XWayland (X11) honours it.
        extraArgs: process.env.XDG_SESSION_TYPE === 'wayland' && process.env.DISPLAY ? ['--ozone-platform=x11'] : [],
      });
      const w = { n, chrome, closed: false };
      chrome.exited.then(() => {
        w.closed = true;
      });
      windows.push(w);
    }

    if (layout !== 'manual') {
      const { source, screens } = await detectScreens(windows[0].chrome);
      console.log(`[OK] ${screens.length} screen${screens.length === 1 ? '' : 's'} found (${source}): ${screens.map((s) => `${s.label} ${s.width}x${s.height} at ${s.left},${s.top}${s.primary ? ' primary' : ''}`).join('; ')}`);
      // Leave the client page again, so the sign-in below starts from a fresh load (navigating to the same URL could
      // let its "page ready" check pass on the old document).
      await windows[0].chrome.page.goto('about:blank');
      await windows[0].chrome.page.waitFor(`location.href === 'about:blank'`, { label: 'blank page' });
      const plan = planLayout(screens, layout);
      if (plan.note) console.log(`[--] ${plan.note}`);
      for (const [i, w] of windows.entries()) {
        const want = plan.windows[i];
        const got = await place(w.chrome, want).catch(() => null);
        console.log(
          got
            ? `[OK] window ${w.n}: ${got.width}x${got.height} at ${got.left},${got.top} (${want.where}${got.left !== want.left || got.top !== want.top || got.width !== want.width || got.height !== want.height ? `, asked ${want.width}x${want.height} at ${want.left},${want.top}` : ''})`
            : `[--] window ${w.n}: could not be placed (${want.where})`,
        );
      }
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
