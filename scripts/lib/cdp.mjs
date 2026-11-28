// Minimal Chrome DevTools Protocol driver for local end-to-end checks (headless Google Chrome, no npm dependency).
// Rule #1 of scripts/: never print tokens, credentials, or URL query strings (OAuth codes live there).
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** origin + path only; query strings and fragments can carry OAuth codes or tokens. */
export function safeUrl(url) {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return '(invalid url)';
  }
}

export async function launchChrome({
  port = 9334,
  width = 1280,
  height = 800,
  headless = true,
  reducedMotion = false,
  x = null,
  y = null,
  emulateViewport = true,
  url = 'about:blank',
  profilePrefix = 'rps-e2e-',
  extraArgs = [],
  muteAudio = true,
  stage = 'flat',
  gpu = false,
} = {}) {
  // stage (ADR 015, docs/threejs-immersion/04 section 7.1): 'flat' (default) tells the app before its first line never to
  // load three.js or make a WebGL context. With the default flags headless Chrome falls back to SwiftShader and logs a
  // deprecation warning for every context (probed 2026-11-28), which page.problems would count against every script.
  // '3d' forces the stage and opts in to SwiftShader (--use-angle=swiftshader --enable-unsafe-swiftshader, no warning); 'auto' injects
  // nothing (the production policy). gpu: true asks for the real GPU (--enable-gpu), for performance runs.
  if (!['flat', '3d', 'auto'].includes(stage)) throw new Error(`launchChrome: stage must be flat, 3d, or auto, not ${stage}`);
  // A throwaway profile: no cookies or sessions from the user's real browser, deleted on close.
  // headless: false opens a visible window, for steps only a person may do (typing their own password).
  // reducedMotion: the page sees prefers-reduced-motion: reduce, so gameplay beats run at their reduced durations (ADR 010).
  // muteAudio (ADR 014): the game makes sound after the first click; scripts run silent unless a caller (pnpm play
  // --audio) wants to hear a window. The AudioContext still runs, so the audio state is the same as with sound.
  // x, y: window position (two visible windows side by side). emulateViewport: false lets a visible window follow
  // its real size when the person resizes it, instead of a fixed emulated viewport.
  const profile = mkdtempSync(join(tmpdir(), profilePrefix));
  const proc = spawn(
    'google-chrome',
    [
      ...(headless ? ['--headless=new'] : []),
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      `--window-size=${width},${height}`,
      ...(x !== null && y !== null ? [`--window-position=${x},${y}`] : []),
      ...(muteAudio ? ['--mute-audio'] : []),
      // SwiftShader picked explicitly: the automatic GPU-process fallback logs "GPU stall due to ReadPixels" for every
      // composited frame, the explicit ANGLE backend does not (both probed 2026-11-29, Chrome 158).
      ...(stage === '3d' && !gpu ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []),
      ...(gpu ? ['--enable-gpu'] : []),
      ...extraArgs,
      // Always start blank, so the stage override is in place before the first real page (navigated to below).
      'about:blank',
    ],
    // A visible window gets its own process group: Ctrl+C in the terminal then reaches only the script, which signs
    // the player out before it closes Chrome (otherwise Chrome dies first and the tokens are never revoked).
    { stdio: 'ignore', detached: !headless },
  );
  let target;
  for (let attempt = 0; attempt < 60 && !target; attempt++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((t) => t.type === 'page');
    } catch {
      // DevTools endpoint not up yet
    }
    if (!target) await delay(200);
  }
  if (!target) {
    proc.kill();
    throw new Error('Chrome DevTools endpoint did not come up');
  }
  // Resolves when Chrome quits, for example when the person closes a visible window.
  const exited = proc.exitCode !== null ? Promise.resolve() : new Promise((resolve) => proc.once('exit', resolve));
  const page = await Page.connect(target.webSocketDebuggerUrl);
  if (stage !== 'auto') {
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `globalThis.__RPS_STAGE__ = ${JSON.stringify(stage)};` });
  }
  if (emulateViewport) await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
  if (reducedMotion) await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  if (url !== 'about:blank') await page.goto(url);
  // Browser-level CDP (Browser.setWindowBounds, Browser.grantPermissions): over the browser target's websocket, opened
  // on first use, because a page session may refuse browser-wide commands.
  let browserConn = null;
  async function browserSend(method, params = {}) {
    if (!browserConn) {
      const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      const ws = new WebSocket(webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        ws.addEventListener('open', resolve, { once: true });
        ws.addEventListener('error', reject, { once: true });
      });
      browserConn = new Page(ws);
    }
    return browserConn.send(method, params);
  }
  return {
    page,
    exited,
    browserSend,
    targetId: target.id,
    async close() {
      // `google-chrome` is a wrapper script: killing it can leave the real browser running on its own. Ask the browser
      // to quit over CDP first, then kill whatever is left.
      if (proc.exitCode === null) {
        await Promise.race([browserSend('Browser.close').catch(() => undefined), delay(2_000)]);
      }
      browserConn?.close();
      page.close();
      proc.kill();
      await delay(400);
      rmSync(profile, { recursive: true, force: true });
    },
  };
}

export class Page {
  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    const page = new Page(ws);
    for (const domain of ['Runtime', 'Log', 'Page', 'Network']) await page.send(`${domain}.enable`);
    return page;
  }

  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    this.requests = new Map();
    /** Requests as { method, url (origin + path), status }. */
    this.network = [];
    /** Console errors/warnings, uncaught exceptions, and failed loads. */
    this.problems = [];
    ws.addEventListener('message', (event) => this.#onMessage(JSON.parse(event.data)));
  }

  #onMessage(msg) {
    if (msg.id && this.pending.has(msg.id)) {
      this.pending.get(msg.id)(msg);
      this.pending.delete(msg.id);
      return;
    }
    const p = msg.params;
    switch (msg.method) {
      case 'Network.requestWillBeSent':
        this.requests.set(p.requestId, { method: p.request.method, url: safeUrl(p.request.url) });
        break;
      case 'Network.responseReceived': {
        const req = this.requests.get(p.requestId) ?? { method: '?', url: safeUrl(p.response.url) };
        this.network.push({ ...req, status: p.response.status });
        break;
      }
      case 'Network.loadingFailed':
        if (!p.canceled) this.problems.push(`load failed: ${this.requests.get(p.requestId)?.url ?? '?'} (${p.errorText})`);
        break;
      case 'Runtime.exceptionThrown':
        this.problems.push(`exception: ${p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text}`);
        break;
      case 'Runtime.consoleAPICalled':
        if (p.type === 'error' || p.type === 'warning') {
          this.problems.push(`console.${p.type}: ${p.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300)}`);
        }
        break;
      case 'Log.entryAdded':
        if (p.entry.level === 'error' || p.entry.level === 'warning') {
          this.problems.push(`log.${p.entry.level}: ${p.entry.text.slice(0, 200)}${p.entry.url ? ` [${safeUrl(p.entry.url)}]` : ''}`);
        }
        break;
      default:
    }
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      this.pending.set(id, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result)));
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) throw new Error(`evaluate failed: ${res.exceptionDetails.exception?.description ?? res.exceptionDetails.text}`);
    return res.result?.value;
  }

  async waitFor(expression, { timeoutMs = 20_000, label = expression } = {}) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const value = await this.evaluate(expression);
        if (value) return value;
      } catch {
        // page navigating: try again
      }
      await delay(250);
    }
    throw new Error(`timed out waiting for: ${label}`);
  }

  async goto(url) {
    await this.send('Page.navigate', { url });
  }

  location() {
    return this.evaluate('location.origin + location.pathname');
  }

  /** Clicks the first element matching `selector` whose text includes `text`, with a real mouse event. */
  async click(selector, text = '') {
    const box = await this.waitFor(
      `(() => {
        const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
          .find((e) => e.textContent.includes(${JSON.stringify(text)}) && !e.disabled);
        if (!el) return null;
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`,
      { label: `${selector} "${text}"` },
    );
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await this.send('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 });
    }
  }

  /** Focuses `selector` and types `text` like a keyboard would. The text is never logged. */
  async type(selector, text) {
    await this.waitFor(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.focus(); return document.activeElement === el; })()`, {
      label: `focus ${selector}`,
    });
    await this.send('Input.insertText', { text });
  }

  /** Picks `value` in a <select> the way a user would, so React's onChange fires. Returns false if no such option. */
  async select(selector, value) {
    return this.waitFor(
      `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el || el.disabled || ![...el.options].some((o) => o.value === ${JSON.stringify(value)})) return null;
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`,
      { label: `select ${selector}` },
    ).catch(() => false);
  }

  /** Closes the tab like a user would: runs beforeunload/unload handlers, unlike killing the browser. */
  async closeTab() {
    await this.send('Page.close').catch(() => undefined);
  }

  /** Presses one key on the focused element, as a keyboard would (trusted). */
  async press(key) {
    const codes = { Enter: 13, Escape: 27, ArrowLeft: 37, ArrowRight: 39, Tab: 9 };
    if (!(key in codes)) throw new Error(`press: unknown key ${key}`);
    for (const type of ['keyDown', 'keyUp']) {
      await this.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: codes[key] });
    }
  }

  async pressEnter() {
    for (const type of ['keyDown', 'keyUp']) {
      await this.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    }
  }

  async screenshot(path) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path, Buffer.from(data, 'base64'));
  }

  close() {
    this.ws.close();
  }
}
