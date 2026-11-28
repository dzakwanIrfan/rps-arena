#!/usr/bin/env node
// 3D stage measurement (ADR 015, docs/threejs-immersion/04 sections 1 and 8.2), on the #__ui gallery. No account, no
// AGS, no cost. Each run opens the gallery, starts the stage, plays the nine clash demos and the Liar's Table reveal
// at normal motion, and reads the runtime's own measurement (frame intervals of back-to-back frames, the JS work of each
// drawn frame, the busiest frame's draw calls and triangles, and GPU memory). Only the duel and the table are built,
// close to what the Arena holds.
//   cells: viewport 1280x800 and 375x667, render path SwiftShader and --enable-gpu, CPU throttle 1x and 4x;
//   3 runs per cell, reported as the median of each run's p95.
// A path that cannot draw headless here is reported as "not measured" with the reason, never guessed (R-36).
// Usage: node scripts/measure-stage.mjs [--runs 3] [--chunk | --chunk-only]   (needs `pnpm dev`; --chunk also runs vite build)
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ROOT, run } from './lib/ags.mjs';
import { delay, launchChrome } from './lib/cdp.mjs';
import { APP } from './lib/e2e.mjs';

const GALLERY = `${APP}#__ui`;
const DEMOS = ['Slash, you win', 'Slash, you lose', 'Smash, you win', 'Smash, you lose', 'Seal, you win', 'Seal, you lose', 'Draw, rock', 'Draw, paper', 'Draw, scissors'];
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? fallback : process.argv[i + 1];
};
const RUNS = Number(arg('--runs', '3'));
const median = (xs) => {
  const v = xs.filter((x) => typeof x === 'number').sort((a, b) => a - b);
  return v.length ? v[Math.floor((v.length - 1) / 2)] : null;
};
const fmt = (v, d = 1) => (v === null || v === undefined ? 'not measured' : v.toFixed(d));

async function oneRun({ width, height, gpu, throttle, port }) {
  const c = await launchChrome({ port, stage: '3d', gpu, width, height });
  const { page } = c;
  const click = (sel, text) => page.evaluate(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return false; b.click(); return true; })()`);
  const row = (label) => page.evaluate(`[...document.querySelectorAll('[data-stage-card] dt')].find((d) => d.textContent === ${JSON.stringify(label)})?.nextElementSibling?.textContent ?? ''`);
  try {
    await page.goto(GALLERY);
    await page.waitFor(`!!document.querySelector('[data-stage-card]')`, { label: 'gallery' });
    await page.evaluate(`document.fonts.ready.then(() => true)`);
    // A slot out of view pauses the stage by design: bring the card in first.
    await page.evaluate(`document.querySelector('[data-stage-card]').scrollIntoView({ block: 'start' })`);
    await delay(300);
    const shownAt = Date.now();
    await click('button', 'Show the duel preview');
    const ok = await page
      .waitFor(`document.querySelector('[data-stage-card]').dataset.stageState === 'running' && (globalThis.__rpsStageDebug?.info()?.frames ?? 0) > 0`, { label: 'stage running', timeoutMs: 30_000 })
      .then(() => true, () => false);
    if (!ok) return { failed: `no 3D stage (${await page.evaluate(`document.querySelector('[data-stage-card]').dataset.stageReason`)})` };
    const readyMs = Date.now() - shownAt;
    const renderer = await row('Renderer');
    await page.send('Emulation.setCPUThrottlingRate', { rate: throttle });
    await page.evaluate(`document.querySelector('.stage-slot:not([data-stage-shot=""])').scrollIntoView({ block: 'center' })`);
    await delay(300);
    await page.evaluate(`globalThis.__rpsStageDebug.resetPerf()`);
    for (const demo of DEMOS) {
      await click('[data-clash-demos] button', demo);
      await page.waitFor(`document.querySelector('[data-clash-demos]')?.dataset.clashBeat === 'done'`, { label: demo, timeoutMs: 30_000 });
      await page.waitFor(`document.querySelector('.stage-slot:not([data-stage-shot=""])')?.dataset.stageBusy === 'false'`, { label: `${demo} at rest`, timeoutMs: 30_000 }).catch(() => undefined);
    }
    await click('button', 'Show the table preview');
    await page.waitFor(`document.querySelector('[data-stage-slot="gallery-table"]')?.dataset.stageState === 'running'`, { label: 'table', timeoutMs: 20_000 });
    await page.evaluate(`document.querySelector('[data-stage-slot="gallery-table"]').scrollIntoView({ block: 'center' })`);
    await delay(300);
    await click('[data-table-demos] button', 'Play the reveal');
    await page.waitFor(`document.querySelector('[data-table-demos]')?.dataset.tableBeat === 'reveal_start'`, { label: 'reveal started', timeoutMs: 10_000 });
    await page.waitFor(`document.querySelector('[data-table-demos]')?.dataset.tableBeat === '' && document.querySelector('[data-stage-slot="gallery-table"]')?.dataset.stageBusy === 'false'`, { label: 'reveal done', timeoutMs: 60_000 });
    const perf = await page.evaluate(`globalThis.__rpsStageDebug.perf()`);
    const info = await page.evaluate(`globalThis.__rpsStageDebug.info()`);
    const problems = page.problems?.length ?? 0;
    return { readyMs, renderer, perf, info, problems };
  } finally {
    await c.close();
  }
}

function chunkSize() {
  // The client has no build script of its own (dev only); vite builds into apps/client/dist, which git ignores.
  execFileSync('pnpm', ['exec', 'vite', 'build'], { cwd: join(ROOT, 'apps', 'client'), stdio: 'ignore' });
  const dir = join(ROOT, 'apps', 'client', 'dist', 'assets');
  const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
  // The lazy stage chunk is the one that holds three.js's renderer.
  const stage = files.map((f) => ({ f, text: readFileSync(join(dir, f)) })).filter(({ text }) => text.includes('WebGLRenderer'));
  return stage.map(({ f, text }) => ({ file: f, kb: statSync(join(dir, f)).size / 1024, gzipKb: gzipSync(text).length / 1024 }));
}

run(async () => {
  if (process.argv.includes('--chunk-only')) {
    for (const c of chunkSize()) console.log(`stage chunk ${c.file}: ${c.kb.toFixed(1)} KB, ${c.gzipKb.toFixed(1)} KB gzip`);
    return;
  }
  const cells = [];
  for (const [width, height] of [
    [1280, 800],
    [375, 667],
  ]) {
    for (const gpu of [false, true]) {
      for (const throttle of [1, 4]) cells.push({ width, height, gpu, throttle });
    }
  }
  const rows = [];
  let port = 9380;
  for (const cell of cells) {
    const runs = [];
    for (let i = 0; i < RUNS; i++) {
      const r = await oneRun({ ...cell, port: port++ });
      runs.push(r);
      if (r.failed) break;
    }
    const failed = runs.find((r) => r.failed)?.failed ?? null;
    const good = runs.filter((r) => !r.failed);
    const row = {
      cell: `${cell.width}x${cell.height} ${cell.gpu ? 'gpu' : 'swiftshader'} ${cell.throttle}x`,
      failed,
      renderer: good[0]?.renderer ?? '',
      frameP95: median(good.map((r) => r.perf.runFrameP95)),
      jsP95: median(good.map((r) => r.perf.runJsP95)),
      frames: median(good.map((r) => r.perf.runFrames)),
      drawCalls: good.length ? Math.max(...good.map((r) => r.perf.peakDrawCalls)) : null,
      triangles: good.length ? Math.max(...good.map((r) => r.perf.peakTriangles)) : null,
      geometries: good.length ? Math.max(...good.map((r) => r.info.geometries)) : null,
      textures: good.length ? Math.max(...good.map((r) => r.info.textures)) : null,
      programs: good.length ? Math.max(...good.map((r) => r.info.programs)) : null,
      readyMs: median(good.map((r) => r.readyMs)),
      art: good[0]?.info.artSize ?? '',
      problems: good.reduce((n, r) => n + r.problems, 0),
    };
    rows.push(row);
    console.log(
      `${row.cell.padEnd(28)} ${failed ? `not measured: ${failed}` : `frame p95 ${fmt(row.frameP95)} ms, JS p95 ${fmt(row.jsP95, 2)} ms (${row.frames} frames), draw ${row.drawCalls}, tris ${row.triangles}, geo ${row.geometries}, tex ${row.textures}, programs ${row.programs}, ready ${row.readyMs} ms, art ${row.art}, console ${row.problems}, renderer ${row.renderer}`}`,
    );
  }
  if (process.argv.includes('--chunk')) {
    for (const c of chunkSize()) console.log(`stage chunk ${c.file}: ${c.kb.toFixed(1)} KB, ${c.gzipKb.toFixed(1)} KB gzip`);
  }
  console.log(`\nJSON ${JSON.stringify(rows)}`);
});
