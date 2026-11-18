// Shared steps for the headless-Chrome checks. Credentials come from .env via env(); nothing secret is printed.
import { env } from './ags.mjs';

export const APP = 'http://localhost:5173/';

export const rowsExpr = `Object.fromEntries([...document.querySelectorAll('.score-row')].map((r) => [r.querySelector('dt').textContent, r.querySelector('dd').textContent]))`;

export const textIncludes = (text) => `document.body.innerText.includes(${JSON.stringify(text)})`;

export function reporter() {
  let failures = 0;
  return {
    report(name, ok, detail = '') {
      if (!ok) failures += 1;
      console.log(`[${ok ? 'OK' : 'FAIL'}] ${name}${detail ? `: ${detail}` : ''}`);
    },
    get failures() {
      return failures;
    },
  };
}

/** Signs test user N in through the dev-only form and returns the userId shown in the Account panel. */
export async function signInDev(page, n) {
  await page.goto(APP);
  await page.waitFor(textIncludes('Sign in (dev only)'), { label: 'app loaded' });
  await page.type('#dev-username', env(`AB_TEST_USER_${n}_USERNAME`));
  await page.type('#dev-password', env(`AB_TEST_USER_${n}_PASSWORD`));
  await page.click('button', 'Sign in (dev only)');
  await page.waitFor(textIncludes('Signed in as'), { label: `user ${n} signed in`, timeoutMs: 45_000 });
  return page.waitFor(`${rowsExpr}['User ID']`, { label: `user ${n} id` });
}

export async function signOut(page) {
  await page.click('button', 'Sign out');
  await page.waitFor(textIncludes('Signed out'), { label: 'signed out' });
}

/** Records Lobby WebSocket handshakes: how many sockets opened, and whether a subprotocol carried the token. */
export function watchLobbySockets(page) {
  const seen = { created: 0, subprotocolLengths: [] };
  const lobbyRequests = new Set();
  page.ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method === 'Network.webSocketCreated' && msg.params.url.includes('/lobby')) {
      seen.created += 1;
      lobbyRequests.add(msg.params.requestId);
    }
    // Vite's own HMR socket also uses a subprotocol (`vite-hmr`); only Lobby handshakes count here.
    if (msg.method === 'Network.webSocketWillSendHandshakeRequest' && lobbyRequests.has(msg.params.requestId)) {
      const headers = msg.params.request?.headers ?? {};
      const key = Object.keys(headers).find((h) => h.toLowerCase() === 'sec-websocket-protocol');
      if (key) seen.subprotocolLengths.push(String(headers[key]).length);
    }
  });
  return seen;
}

/**
 * 404s the client handles as "nothing yet" (it shows an empty state instead of an error). The browser still logs every
 * 4xx as a console error, so the checks drop exactly these and nothing else.
 */
const EXPECTED_NOT_FOUND = [
  { path: /\/cloudsave\/v1\/namespaces\/[^/]+\/users\/[^/]+\/records\/rps-settings\]$/, why: 'the player never saved settings' },
  { path: /\/leaderboard\/v3\/public\/namespaces\/[^/]+\/leaderboards\/rps-wins-alltime\/users\/[^/]+\]$/, why: 'the player has no win yet, so no rank' },
  { path: /\/leaderboard\/v3\/public\/namespaces\/[^/]+\/leaderboards\/rps-wins-alltime\/alltime\]$/, why: 'nobody has a win yet (errorCode 71235)' },
  { path: /\/platform\/public\/namespaces\/[^/]+\/users\/me\/wallets\/RPSC\]$/, why: 'no wallet until the first credit' },
];

export const unexpectedProblems = (problems) =>
  problems.filter((p) => !(p.includes('status of 404') && EXPECTED_NOT_FOUND.some((e) => e.path.test(p))));
