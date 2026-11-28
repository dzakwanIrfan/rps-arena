#!/usr/bin/env node
// Phase 3 end-to-end check for the Private Duel path: party invite, duel invite, one round, cleanup.
// Usage: node scripts/e2e-duel.mjs   (needs `pnpm dev`, `pnpm ags:setup`, and players 1 and 2 as friends,
// which `node scripts/e2e-social.mjs` sets up). Exit code 2 means BLOCKED.
// --stage 3d (ADR 015): both screens draw the 3D duel (forced past the rollout); the move buttons still work, the
// camera leans to whoever owes a move, and B's stage holds nothing of A's move but a card back.
import { loadEnv, run, ScriptError } from './lib/ags.mjs';
import { launchChrome } from './lib/cdp.mjs';
import {
  bothInSession,
  dumpState,
  leaveDuelIfAny,
  lobbyConnected,
  playDuel,
  reportConsole,
  reporter,
  signInDev,
  signOut,
  textIncludes,
} from './lib/e2e.mjs';

const inviteRow = `document.querySelector('[data-session-id]')`;

run(async () => {
  loadEnv();
  const results = reporter();
  const { report } = results;
  const stageArg = process.argv.indexOf('--stage');
  const stage = stageArg !== -1 ? process.argv[stageArg + 1] : 'flat';
  if (!['flat', '3d'].includes(stage)) throw new ScriptError('--stage takes flat or 3d');
  const a = await launchChrome({ port: 9353, stage });
  const b = await launchChrome({ port: 9354, stage });
  try {
    await signInDev(a.page, 1);
    const idB = await signInDev(b.page, 2);
    await a.page.waitFor(lobbyConnected, { label: 'A lobby' });
    await b.page.waitFor(lobbyConnected, { label: 'B lobby' });

    // Start clean: a party left over from an earlier run would change who leads.
    for (const page of [a.page, b.page]) {
      if (await page.evaluate(textIncludes('Leave the party'))) await page.click('button', 'Leave the party');
    }

    // 1. A creates a party and invites B (only friends can be picked).
    await a.page.click('button', 'Create a party');
    await a.page.waitFor(textIncludes('Send party invite'), { label: 'A leads a party' });
    if (!(await a.page.select('#party-invitee', idB))) {
      console.log('[BLOCKED] player 2 is not on player 1’s friend list; run `node scripts/e2e-social.mjs` first.');
      process.exitCode = 2;
      return;
    }
    await a.page.click('button', 'Send party invite');

    // 2. B sees the invite through Lobby (no reload) and joins.
    await b.page.waitFor(`!!${inviteRow}`, { label: 'B receives the party invite', timeoutMs: 30_000 });
    await b.page.click('[data-session-id] button', 'Accept');
    // Invited members are listed too; Start a Private Duel needs B to be JOINED (Lobby tells A a moment later).
    await a.page.waitFor(
      `[...document.querySelectorAll('[data-match-phase] [data-user-id]')].some((el) => el.dataset.userId === ${JSON.stringify(idB)} && el.innerText.includes('joined'))`,
      { label: 'A sees B joined the party', timeoutMs: 30_000 },
    );
    report('B joins A’s party through a Lobby invite', true);

    // 3. A starts a Private Duel; B accepts the duel invite.
    await a.page.click('button', 'Start a Private Duel');
    await b.page.waitFor(`!!${inviteRow}`, { label: 'B receives the duel invite', timeoutMs: 30_000 });
    await b.page.click('[data-session-id] button', 'Accept');
    await bothInSession(results, a.page, b.page, { timeoutMs: 30_000 });

    // 4. One round through the same referee as Quick Match.
    const duelSlot = (field) => `document.querySelector('.stage-slot[data-stage-slot="duel"]')?.dataset.${field}`;
    if (stage === '3d') {
      const running = await Promise.all([a.page, b.page].map((p) => p.waitFor(`${duelSlot('stageState')} === 'running'`, { label: '3D duel slot', timeoutMs: 20_000 }).then(() => true, () => false)));
      report('3D stage: both screens draw the duel above the seats', running.every(Boolean));
    }
    const afterA =
      stage === '3d'
        ? async () => {
            const leans = await Promise.all([
              a.page.waitFor(`${duelSlot('stageShot')} === 'duel_favor_them' && ${duelSlot('stageBusy')} === 'false'`, { label: 'A leans to B', timeoutMs: 5_000 }).then(() => true, () => false),
              b.page.waitFor(`${duelSlot('stageShot')} === 'duel_favor_you' && ${duelSlot('stageBusy')} === 'false'`, { label: 'B leans to B', timeoutMs: 5_000 }).then(() => true, () => false),
            ]);
            report('3D stage: the camera leans to the seat that still owes a move, on both screens', leans.every(Boolean), `${await a.page.evaluate(duelSlot('stageShot'))} / ${await b.page.evaluate(duelSlot('stageShot'))}`);
            // SECURITY (docs/threejs-immersion/02 section 9.3): B's stage knows A chose, never what.
            const scene = await b.page.evaluate(`JSON.stringify(globalThis.__rpsStageDebug?.sceneSummary() ?? null)`);
            report('3D stage: B holds a card back for A, and no piece of A', scene.includes('card:them') && !/piece:(?!you)/.test(scene) && !scene.includes('paper'), scene);
          }
        : null;
    await playDuel(results, a.page, b.page, { moveA: 'paper', moveB: 'rock', afterA });
    reportConsole(results, [['A', a.page], ['B', b.page]]);

    // 5. Cleanup so the next run starts from no party and no duel.
    for (const page of [a.page, b.page]) {
      await leaveDuelIfAny(page);
      if (await page.evaluate(textIncludes('Leave the party'))) await page.click('button', 'Leave the party');
      await signOut(page);
    }
  } catch (err) {
    await dumpState([['A', a.page], ['B', b.page]]);
    throw err;
  } finally {
    await a.close();
    await b.close();
  }
  if (results.failures) throw new ScriptError(`${results.failures} check(s) failed`);
  if (!process.exitCode) console.log('\nAll Private Duel checks passed.');
});
