#!/usr/bin/env node
// ADR 007 diagnostics: packages scripts/ams-probe/ as an AMS image (dist/ams/rps-arena-probe-<sha>/) that reports
// what a fleet VM looks like and how far the bundled Node runtime gets there. It reuses node and lib/ from the
// newest DS package, so the probe runs exactly the files that failed. It carries no credentials and no bundle.
// Usage: pnpm ams:probe [--with-node] [--from <ds package folder>]   then pnpm ams:upload --image <probe> --confirm
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, run, ScriptError } from './lib/ags.mjs';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};

run(async () => {
  const root = join(ROOT, 'dist', 'ams');
  const packages = existsSync(root) ? readdirSync(root).filter((n) => n.startsWith('rps-arena-ds-') && statSync(join(root, n)).isDirectory()) : [];
  const from = arg('from') ?? packages.sort((a, b) => statSync(join(root, b)).mtimeMs - statSync(join(root, a)).mtimeMs)[0];
  if (!from || !existsSync(join(root, from, 'node'))) throw new ScriptError('no DS package with node in dist/ams: run pnpm ams:package first');

  const sha = execFileSync('git', ['rev-parse', '--short=8', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).trim() !== '';
  // Default is the lite probe (~7 MB, uploads in seconds on a slow link): environment, static binary, loader.
  // --with-node adds the 106 MB runtime (a 42 MiB single-PUT upload that failed twice on this link).
  const withNode = process.argv.includes('--with-node');
  const image = `rps-arena-probe-${sha}${withNode ? '' : '-lite'}${dirty ? '-dirty' : ''}`;
  const out = join(root, image);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  copyFileSync(join(ROOT, 'scripts', 'ams-probe', 'probe.sh'), join(out, 'probe.sh'));
  chmodSync(join(out, 'probe.sh'), 0o755);
  execFileSync('gcc', ['-static', '-O2', '-o', join(out, 'probe-static'), join(ROOT, 'scripts', 'ams-probe', 'probe-static.c')]);
  if (withNode) {
    copyFileSync(join(root, from, 'node'), join(out, 'node'));
    chmodSync(join(out, 'node'), 0o755);
  }
  cpSync(join(root, from, 'lib'), join(out, 'lib'), { recursive: true });

  const manifest = { image, kind: 'probe', withNode, from, gitSha: sha, dirty, builtAt: new Date().toISOString(), entrypoint: 'probe.sh', commandPrefix: '' };
  writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Probe package dist/ams/${image} (${withNode ? 'node and ' : ''}lib/ from ${from})`);
  console.log(`Next: pnpm ams:upload --image ${image} --confirm`);
});
