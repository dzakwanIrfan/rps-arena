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
/** The title screen folds the dev-only test account form into a <details>; open it before typing. */
export async function openDevSignIn(page) {
  await page.waitFor(textIncludes('Sign in with AccelByte'), { label: 'app loaded' });
  await page.evaluate(`document.querySelector('details.title__dev')?.setAttribute('open', '')`);
  await page.waitFor(textIncludes('Sign in (dev only)'), { label: 'dev sign-in form' });
}

export async function signInDev(page, n, { url = APP } = {}) {
  await page.goto(url);
  await openDevSignIn(page);
  await page.type('#dev-username', env(`AB_TEST_USER_${n}_USERNAME`));
  await page.type('#dev-password', env(`AB_TEST_USER_${n}_PASSWORD`));
  await page.click('button', 'Sign in (dev only)');
  await page.waitFor(textIncludes('Signed in as'), { label: `user ${n} signed in`, timeoutMs: 45_000 });
  return page.waitFor(`${rowsExpr}['User ID']`, { label: `user ${n} id` });
}

/**
 * Shows one screen of the signed-in client (UI v2: arena, friends, progress, store, account, log). Inactive screens
 * are hidden, so a click there needs this first; reading score rows does not (textContent ignores hiding).
 * A hash change is a same-document navigation: tokens in memory survive it.
 */
export async function openScreen(page, screen) {
  await page.evaluate(`location.hash = ${JSON.stringify(`#${screen}`)}`);
  await page.waitFor(`document.querySelector('[data-screen="${screen}"]')?.hidden === false`, { label: `${screen} screen` });
}

/**
 * Clicks Sign out on the Account screen. A player still queueing or in a duel (for example one adopted at sign-in)
 * gets a confirmation first, because signing out leaves the queue or the game session; the scripts accept it.
 */
export async function clickSignOut(page) {
  await openScreen(page, 'account');
  await page.click('[data-screen="account"] button', 'Sign out');
  const asked = await page
    .waitFor(`!!document.querySelector('dialog[open]') || ${textIncludes('Signed out')}`, { label: 'sign-out answer', timeoutMs: 10_000 })
    .then(() => page.evaluate(`!!document.querySelector('dialog[open]')`));
  if (asked) await page.click('dialog[open] button', 'Leave and sign out');
}

export async function signOut(page) {
  await clickSignOut(page);
  await page.waitFor(textIncludes('Signed out'), { label: 'signed out', timeoutMs: 30_000 });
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
  { path: /\/iam\/v3\/public\/namespaces\/[^/]+\/users\/availability(\?[^\]]*)?\]$/, why: 'IAM answers 404 when a display name is still free (ADR 011)' },
  { path: /\/basic\/v1\/public\/namespaces\/[^/]+\/profiles\/public\/byPublicId(\?[^\]]*)?\]$/, why: 'Basic answers 404 (11469) for a friend code nobody has (ADR 011)' },
];

export const unexpectedProblems = (problems) =>
  problems.filter((p) => !(p.includes('status of 404') && EXPECTED_NOT_FOUND.some((e) => e.path.test(p))));

// ---- Match helpers shared by e2e-match.mjs (Quick Match) and e2e-duel.mjs (Private Duel) ----

export const phaseIs = (phase) => `document.querySelector('[data-match-phase]')?.dataset.matchPhase === ${JSON.stringify(phase)}`;
export const matchError = `(document.querySelector('[data-match-phase] .error')?.textContent ?? '')`;
export const lobbyConnected = `String(${rowsExpr}['Lobby']).startsWith('connected')`;

/** Prints each player's match phase and on-screen error: evidence for a failed run (page text only, no tokens). */
export async function dumpState(sides) {
  for (const [name, page] of sides) {
    const state = await page
      .evaluate(
        `JSON.stringify({ phase: document.querySelector('[data-match-phase]')?.dataset.matchPhase, status: document.querySelector('[data-role="match-status"]')?.textContent ?? null, error: document.querySelector('[data-match-phase] .error')?.textContent ?? null, notices: [...document.querySelectorAll('[data-match-phase] .status-line, [data-match-phase] [role=status]')].map((n) => n.textContent).join(' | ') || null })`,
      )
      .catch(() => '?');
    console.log(`[STATE] ${name}: ${state}`);
  }
}

/** Waits until both players are in the same game session; throws (no point clicking moves) if not. */
export async function bothInSession({ report }, a, b, { timeoutMs = 90_000 } = {}) {
  const [inA, inB] = await Promise.all(
    [a, b].map((page, i) => page.waitFor(phaseIs('in_session'), { label: `${'AB'[i]} in session`, timeoutMs }).then(() => true, () => false)),
  );
  const rowsA = await a.evaluate(rowsExpr);
  const rowsB = await b.evaluate(rowsExpr);
  report('both players reach the same game session', inA && inB && rowsA['Game session'] === rowsB['Game session'], `${rowsA['Game session']} / ${rowsB['Game session']}`);
  if (!inA || !inB) throw new Error(`not both in session (A ${inA}, B ${inB})`);
  // The player who was already in the session learns about the newcomer from a Lobby notification a moment later.
  const seesOpponent = (page, other) => page.waitFor(`${rowsExpr}['Opponent'] === ${JSON.stringify(other['Display name'])}`, { label: 'opponent shown', timeoutMs: 15_000 }).then(() => true, () => false);
  const [okA, okB] = await Promise.all([seesOpponent(a, rowsB), seesOpponent(b, rowsA)]);
  const [nowA, nowB] = [await a.evaluate(rowsExpr), await b.evaluate(rowsExpr)];
  report('each sees the other as opponent', okA && okB, `${nowA['Opponent']} / ${nowB['Opponent']}`);
}

const VERDICT = { rock: { scissors: 'win', paper: 'lose', rock: 'draw' }, paper: { rock: 'win', scissors: 'lose', paper: 'draw' }, scissors: { paper: 'win', rock: 'lose', scissors: 'draw' } };
const verdictText = { win: 'You win', lose: 'You lose', draw: 'Draw' };

/** Plays one round: A then B. Checks the referee hides A's move from B, then both verdicts. */
export async function playDuel({ report }, a, b, { moveA, moveB, afterA = null }) {
  const enabledMove = (move) => `[...document.querySelectorAll('.move-button')].some((el) => el.textContent.includes(${JSON.stringify(move)}) && !el.disabled)`;
  await a.waitFor(enabledMove(moveA), { label: `A can play ${moveA}`, timeoutMs: 30_000 });
  await a.click('.move-button', moveA);
  await b.waitFor(`document.body.innerText.includes('Your opponent has chosen')`, { label: 'B sees that A chose' });
  // Everything on B's screen that could reveal A's move before the referee resolves: the status texts, and the opponent's
  // move, which UI v2 renders only after resolution. B's own move buttons are excluded (they always name all three).
  const leak = await b.evaluate(
    `[...document.querySelectorAll('[data-match-phase] .status-line, [data-role="match-status"], [data-role="opponent-move"]')].some((p) => p.textContent.includes(${JSON.stringify(moveA)}))`,
  );
  report('B is told A has chosen, but not what A chose', !leak);
  // ADR 015: a script may look at both screens here, with A's move made and B's still open (e2e-duel --stage 3d).
  if (afterA) await afterA();
  await b.waitFor(enabledMove(moveB), { label: `B can play ${moveB}`, timeoutMs: 30_000 });
  await b.click('.move-button', moveB);
  const verdictOf = (page, name) => page.waitFor(`document.querySelector('.verdict')?.textContent`, { label: `${name} verdict`, timeoutMs: 30_000 }).catch(() => null);
  const [vA, vB] = await Promise.all([verdictOf(a, 'A'), verdictOf(b, 'B')]);
  const wantA = verdictText[VERDICT[moveA][moveB]];
  const wantB = verdictText[VERDICT[moveB][moveA]];
  report(`the referee decides ${moveA} vs ${moveB} on both screens`, vA === wantA && vB === wantB, `${vA} / ${vB}`);
  // ADR 013: the verdict is in the DOM from the first frame (read above); the controls come back after the clash.
  await Promise.all([waitClashIdle(a), waitClashIdle(b)]);
}

/** Waits until the clash stage on the result card has played (ADR 013). No stage counts as idle. */
export async function waitClashIdle(page, { timeoutMs = 15_000 } = {}) {
  await page.waitFor(`(document.querySelector('.clash-stage')?.dataset.clash ?? 'done') === 'done'`, { label: 'clash done', timeoutMs });
}

/** Reports console errors that are not on the expected-404 list. */
export function reportConsole({ report }, sides) {
  for (const [name, page] of sides) {
    const problems = unexpectedProblems(page.problems);
    report(`no console errors on ${name}`, problems.length === 0, problems.join(' | '));
  }
}

/** Leaves a finished duel if the UI offers it. */
export async function leaveDuelIfAny(page) {
  if (await page.evaluate(`document.body.innerText.includes('Leave the match')`)) await page.click('button', 'Leave the match');
}

/** Waits until the gameplay Visual Sequencer has played every queued beat (ADR 010). A board without the attribute
 * (before UI overhaul F4) counts as idle, so callers can use it already. */
export async function waitBeatsIdle(page, { timeoutMs = 15_000 } = {}) {
  await page.waitFor(`(document.querySelector('.table-view')?.dataset.sequencer ?? 'idle') === 'idle'`, { label: 'beats idle', timeoutMs });
}

// ---- Rematch helpers (ADR 012, docs/rematch-clash-audio/02 §11) ----

/** The Play again control's state on the result screen: idle, waiting, incoming, declined, left, ... */
export const rematchIs = (kind) => `document.querySelector('[data-rematch]')?.dataset.rematch === ${JSON.stringify(kind)}`;

/** In a round of the current session, before its result. */
export const roundIs = (n) => `${phaseIs('in_session')} && document.querySelector('[data-match-round]')?.dataset.matchRound === ${JSON.stringify(String(n))}`;

/** The coins on the Store wallet (hidden screens still render it). */
export const balanceExpr = `Number(document.querySelector('[data-balance]')?.dataset.balance)`;

// ---- 3D stage helpers (ADR 015, docs/threejs-immersion/02 section 9) ----

/** The stage as the page reports it: the Arena's data-stage attributes, or the #__ui gallery card's. */
export const stageExpr = `(() => {
  const el = document.querySelector('.arena[data-stage]') ?? document.querySelector('[data-stage-card]');
  return el ? { mode: el.dataset.stage, reason: el.dataset.stageReason, state: el.dataset.stageState ?? null } : null;
})()`;

export const stageOf = (page) => page.evaluate(stageExpr);

/** Waits until no camera move or track is playing on the stage. A page without a busy slot counts as idle. */
export async function waitStageIdle(page, { timeoutMs = 15_000 } = {}) {
  await page.waitFor(`(document.querySelector('.stage-slot[data-stage-busy]')?.dataset.stageBusy ?? 'false') === 'false'`, { label: 'stage idle', timeoutMs });
}
