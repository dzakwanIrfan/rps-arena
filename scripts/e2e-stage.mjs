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
      await page.click('button', 'Draw calibration');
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
      await page.click('button', 'Draw calibration');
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
      await page.click('button', 'Draw calibration');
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

  if (results.failures) throw new ScriptError(`${results.failures} check(s) failed`);
  console.log('\nAll stage checks passed.');
});
