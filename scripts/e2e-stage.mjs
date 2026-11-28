#!/usr/bin/env node
// 3D stage end-to-end check (ADR 015, docs/threejs-immersion/04 section 7.2), Fase 1 checks, on the #__ui gallery
// card "Stage 3D (dev)". No account, no AGS, no cost. Three browsers:
//   A. stage flat (the default every other script uses): no WebGL context, no three.js chunk requested;
//   B. stage auto with --enable-unsafe-swiftshader: the production policy sees a software renderer and stays flat,
//      still without downloading three.js;
//   C. stage 3d (SwiftShader opted in): the canvas runs inside an aria-hidden slot that takes no clicks; it moves to a
//      second slot without losing its context; every pixel is a palette colour in Parchment and Slate; GPU memory stays
//      flat over 20 redraws; a lost context goes flat and comes back; a second loss stays flat.
// Every browser must finish with a clean console.
//   Fase 2: the room, the pieces, and the props stay in the palette and the budgets, and switching scenes allocates
//      nothing new.
//   Fase 3: the duel preview runs the stage director: the camera leans to whoever owes a move and settles; the stage
//      holds no piece of the opponent; with reduced motion every move is a cut and, like the Calm setting, nothing is
//      drawn while the table is still.
// Usage: node scripts/e2e-stage.mjs   (needs `pnpm dev`)
import { run, ScriptError } from './lib/ags.mjs';
import { delay, launchChrome } from './lib/cdp.mjs';
import { APP, reportConsole, reporter, stageExpr } from './lib/e2e.mjs';

const GALLERY = `${APP}#__ui`;
// The stage's lazy chunk and three.js itself, as Vite serves them in dev.
const STAGE_CHUNK = /\/stage\/runtime\/|\/three(\.core|\.module)?\.js|\/deps\/three/;
const card = (field) => `document.querySelector('[data-stage-card]')?.dataset.${field}`;
const debug = (call) => `(globalThis.__rpsStageDebug ? globalThis.__rpsStageDebug.${call} : null)`;

async function openGallery(page) {
  await page.goto(GALLERY);
  await page.waitFor(`!!document.querySelector('[data-stage-card]')`, { label: 'gallery stage card' });
  // The gallery is long and its pixel fonts arrive after the first layout: a click measured before they land can hit
  // the next button down (seen at 320 px). Wait for the fonts and a settled frame, then bring the card into view.
  await page.evaluate(`document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))).then(() => true)`);
  await page.evaluate(`document.querySelector('[data-stage-card]').scrollIntoView({ block: 'start' })`);
  await delay(300);
}

run(async () => {
  const results = reporter();
  const { report } = results;

  // ---- A. flat (default) ----
  {
    const c = await launchChrome({ port: 9361 });
    try {
      const { page } = c;
      await openGallery(page);
      await page.click('button', 'Show the calibration chart');
      await page.waitFor(`${card('stageReason')} === 'test'`, { label: 'flat decision', timeoutMs: 10_000 });
      await delay(500);
      const stage = await page.evaluate(stageExpr);
      report('flat override: the stage stays flat (reason test)', stage?.mode === 'flat' && stage?.reason === 'test', JSON.stringify(stage));
      report('flat override: no canvas is made', await page.evaluate(`document.querySelector('.stage-canvas') === null`));
      const chunk = page.network.filter((r) => STAGE_CHUNK.test(r.url)).map((r) => r.url);
      report('flat override: three.js and the stage runtime are never requested', chunk.length === 0, chunk.join(', '));
      reportConsole(results, [['flat browser', page]]);
    } finally {
      await c.close();
    }
  }

  // ---- B. auto with SwiftShader opted in: the production policy ----
  {
    const c = await launchChrome({ port: 9362, stage: 'auto', extraArgs: ['--enable-unsafe-swiftshader'] });
    try {
      const { page } = c;
      await openGallery(page);
      await page.click('button', 'Show the calibration chart');
      await page.waitFor(`${card('stageReason')} !== 'pending'`, { label: 'auto decision', timeoutMs: 10_000 });
      const stage = await page.evaluate(stageExpr);
      report('auto policy: a software renderer stays flat', stage?.mode === 'flat' && stage?.reason === 'software-renderer', JSON.stringify(stage));
      const chunk = page.network.filter((r) => STAGE_CHUNK.test(r.url)).map((r) => r.url);
      report('auto policy: the software renderer costs no three.js download', chunk.length === 0, chunk.join(', '));
      reportConsole(results, [['auto browser', page]]);
    } finally {
      await c.close();
    }
  }

  // ---- C. 3d ----
  {
    const c = await launchChrome({ port: 9363, stage: '3d' });
    try {
      const { page } = c;
      await openGallery(page);
      await page.click('button', 'Show the calibration chart');
      await page.waitFor(`${card('stageState')} === 'running' && (${debug('info()')}?.frames ?? 0) > 0`, { label: 'stage running', timeoutMs: 20_000 });
      const stage = await page.evaluate(stageExpr);
      report('3d override: the stage runs', stage?.mode === '3d' && stage?.reason === 'test', JSON.stringify(stage));

      const placement = await page.evaluate(`(() => {
        const canvas = document.querySelector('.stage-canvas');
        if (!canvas) return null;
        return {
          slot: canvas.parentElement?.dataset.stageSlot ?? null,
          hidden: canvas.closest('[aria-hidden="true"]') !== null,
          pointer: getComputedStyle(canvas).pointerEvents,
          slotPointer: getComputedStyle(canvas.parentElement).pointerEvents,
          focusable: canvas.parentElement.querySelectorAll('a, button, input, select, textarea, [tabindex]').length,
        };
      })()`);
      report(
        'the canvas sits in an aria-hidden slot that takes no clicks and holds nothing focusable',
        placement?.slot === 'gallery-a' && placement.hidden && placement.pointer === 'none' && placement.slotPointer === 'none' && placement.focusable === 0,
        JSON.stringify(placement),
      );

      // Docking (VERIFY in doc 02 section 1): moving the canvas to another parent keeps its context.
      const framesBefore = (await page.evaluate(debug('info()'))).frames;
      await page.click('button', 'Move to the other slot');
      await page.waitFor(`document.querySelector('.stage-canvas')?.parentElement?.dataset.stageSlot === 'gallery-b' && (${debug('info()')}?.frames ?? 0) > ${framesBefore}`, {
        label: 'docked in slot B',
        timeoutMs: 10_000,
      });
      report('docking into another slot keeps the context and keeps drawing', (await page.evaluate(card('stageState'))) === 'running');

      // Palette audit in both themes; the room's darkest step proves the theme switch re-read the tokens.
      const auditIn = async (theme) => {
        await page.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`);
        await delay(300);
        return page.evaluate(debug('audit()'));
      };
      const parchment = await auditIn('light');
      const slate = await auditIn('dark');
      report(
        'palette audit: every pixel is a token colour (Parchment and Slate)',
        parchment && slate && parchment.outside.length === 0 && slate.outside.length === 0 && parchment.colors.length >= 8,
        `parchment ${parchment?.colors.length} colours (${parchment?.outside.join(' ') || 'none outside'}), slate ${slate?.colors.length} (${slate?.outside.join(' ') || 'none outside'})`,
      );
      report('the theme switch repaints the room', parchment?.colors.includes('#7e745f') && slate?.colors.includes('#15181c') && !slate?.colors.includes('#7e745f'));
      await page.evaluate(`document.documentElement.dataset.theme = 'light'`);

      // Leak baseline: 20 redraws and slot moves allocate nothing new.
      const baseline = await page.evaluate(debug('info()'));
      for (let i = 0; i < 20; i++) {
        await page.click('button', 'Move to the other slot');
        await page.evaluate(debug('audit()'));
      }
      await delay(300);
      const after = await page.evaluate(debug('info()'));
      report(
        'GPU memory stays flat over 20 redraws',
        after.geometries === baseline.geometries && after.textures === baseline.textures && after.programs === baseline.programs && after.frames > baseline.frames,
        `geometries ${baseline.geometries}->${after.geometries}, textures ${baseline.textures}->${after.textures}, programs ${baseline.programs}->${after.programs}, frames ${baseline.frames}->${after.frames}`,
      );

      // Fase 2: the room, the pieces, and the props, in both themes, inside the palette and the budgets of doc 04
      // section 1 (draw calls 60, programs 8, geometries 64).
      const show = async (view) => {
        await page.click('button', `Show the ${view}`);
        await page.waitFor(`${card('stageView')} === ${JSON.stringify(view)} && ${card('stageState')} === 'running'`, { label: `${view} shown`, timeoutMs: 15_000 });
        await delay(300);
      };
      for (const view of ['room', 'pieces', 'props']) {
        await show(view);
        const audits = [];
        for (const theme of ['light', 'dark']) audits.push(await auditIn(theme));
        await page.evaluate(`document.documentElement.dataset.theme = 'light'`);
        const info = await page.evaluate(debug('info()'));
        const summary = await page.evaluate(debug('sceneSummary()'));
        report(
          `${view}: every pixel is a token colour in both themes, within the budgets`,
          audits.every((a) => a && a.outside.length === 0 && a.colors.length >= 10) && info.drawCalls <= 60 && info.programs <= 8 && info.geometries <= 64,
          `colours ${audits.map((a) => a?.colors.length).join('/')}, outside ${audits.map((a) => a?.outside.join(' ') || 0).join('/')}, calls ${info.drawCalls}, programs ${info.programs}, geometries ${info.geometries}`,
        );
        report(`${view}: every mesh comes from the room kit, a voxel sprite, or a prop builder`, summary.scene === view && summary.objects.every((n) => /^(room|prop|piece|card|chips)[:\w-]*/.test(n)), `${summary.objects.length} objects`);
      }
      // Fase 3: the duel preview runs the real stage director on a fixture round (docs/threejs-immersion/02 section 6.1).
      // The slot the canvas is docked in is the one with a shot.
      const slotA = (field) => `document.querySelector('.stage-slot:not([data-stage-shot=""])')?.dataset.${field}`;
      await page.click('button', 'Show the duel preview');
      await page.waitFor(`${slotA('stageShot')} === 'duel_establish'`, { label: 'establishing shot', timeoutMs: 15_000 });
      const shots = [];
      for (const [button, want] of [
        ['You chose', 'duel_favor_them'],
        ['They chose', 'duel_favor_you'],
        ['Both chose', 'duel_wait'],
        ['Nobody chose yet', 'duel_establish'],
      ]) {
        await page.click('button', button);
        const ok = await page.waitFor(`${slotA('stageShot')} === ${JSON.stringify(want)} && ${slotA('stageBusy')} === 'false'`, { label: want, timeoutMs: 5_000 }).then(() => true, () => false);
        shots.push(`${button}: ${await page.evaluate(slotA('stageShot'))}/${await page.evaluate(slotA('stageTransition'))}${ok ? '' : ' (late)'}`);
      }
      report('duel preview: the camera leans to whoever owes a move and settles each time', shots.every((s) => !s.endsWith('(late)')) && shots[0].endsWith('/spring') && shots[3].endsWith('/cut'), shots.join(', '));
      const duelScene = await page.evaluate(debug('sceneSummary()'));
      // SECURITY (doc 02 section 9.3): the only pieces are yours; the opponent is a seat and, once they chose, a card back.
      report('duel preview: the stage holds no piece of the opponent, only a card back', duelScene.objects.every((n) => !n.startsWith('piece:') || n.startsWith('piece:you')), duelScene.objects.join(' '));

      const built = await page.evaluate(debug('info()'));
      for (let i = 0; i < 10; i++) await show(['room', 'pieces', 'props'][i % 3]);
      const rebuilt = await page.evaluate(debug('info()'));
      report(
        'switching scenes 10 times allocates nothing new',
        rebuilt.geometries === built.geometries && rebuilt.textures === built.textures && rebuilt.programs === built.programs,
        `geometries ${built.geometries}->${rebuilt.geometries}, textures ${built.textures}->${rebuilt.textures}, programs ${built.programs}->${rebuilt.programs}`,
      );

      // Context loss (doc 04 section 5): flat at once, back on restore, flat for good after a second loss.
      await page.click('button', 'Lose context');
      await page.waitFor(`${card('stageState')} === 'lost'`, { label: 'context lost', timeoutMs: 10_000 });
      report('a lost context goes flat at once (reason context-lost)', (await page.evaluate(card('stage'))) === 'flat' && (await page.evaluate(card('stageReason'))) === 'context-lost');
      await page.click('button', 'Restore context');
      await page.waitFor(`${card('stageState')} === 'running'`, { label: 'context restored', timeoutMs: 10_000 });
      const restored = await page.evaluate(debug('audit()'));
      report('a restored context draws the palette again', restored !== null && restored.outside.length === 0 && restored.colors.length >= 8, `${restored?.colors.length} colours`);
      await page.click('button', 'Lose context');
      await page.waitFor(`${card('stageState')} === 'off'`, { label: 'second loss', timeoutMs: 10_000 });
      const final = await page.evaluate(stageExpr);
      report(
        'a second loss stays flat and frees the canvas',
        final?.mode === 'flat' && final?.reason === 'context-lost' && (await page.evaluate(`document.querySelector('.stage-canvas') === null`)),
        JSON.stringify(final),
      );
      reportConsole(results, [['3d browser', page]]);
    } finally {
      await c.close();
    }
  }

  // ---- D. reduced motion, and the Calm setting: every camera move a cut, nothing drawn while idle ----
  for (const [label, opts, seed] of [
    ['reduced motion', { reducedMotion: true }, ''],
    ['Calm stage', {}, `localStorage.setItem('rps:stage', JSON.stringify({ v: 1, enabled: true, calm: true }))`],
  ]) {
    const c = await launchChrome({ port: 9364, stage: '3d', ...opts });
    try {
      const { page } = c;
      await openGallery(page);
      if (seed) await page.evaluate(seed);
      await page.click('button', 'Show the duel preview');
      await page.waitFor(`document.querySelector('[data-stage-shot="duel_establish"]') !== null`, { label: 'duel preview', timeoutMs: 20_000 });
      await page.click('button', 'You chose');
      await page.waitFor(`document.querySelector('[data-stage-shot="duel_favor_them"]') !== null`, { label: 'favor them', timeoutMs: 5_000 });
      const transition = await page.evaluate(`document.querySelector('[data-stage-shot="duel_favor_them"]').dataset.stageTransition`);
      await delay(600);
      const f0 = (await page.evaluate(debug('info()'))).frames;
      await delay(2_000);
      const f1 = (await page.evaluate(debug('info()'))).frames;
      if (label === 'reduced motion') report('reduced motion: the camera cuts', transition === 'cut', transition);
      report(`${label}: nothing is drawn while the table is still`, f1 === f0, `${f1 - f0} frames in 2 s`);
      reportConsole(results, [[label, page]]);
    } finally {
      await c.close();
    }
  }

  if (results.failures) throw new ScriptError(`${results.failures} check(s) failed`);
  console.log('\nAll stage checks passed.');
});
