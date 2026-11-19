#!/usr/bin/env node
// ADR 007: builds the AMS upload folder for the dedicated server. Prints names and paths only; never a secret.
// Usage: apps/server/node_modules/.bin/tsx scripts/ams-package.mjs   (pnpm ams:package)
//
// dist/ams/<image>/
//   start.sh             the same launch as a shell script, for local runs (pnpm ams:local) and diagnostics
//   (entrypoint)         lib/ld-linux-x86-64.so.2: AMS starts the bundled loader directly, see ENTRYPOINT below
//   lib/                 Node's loader and shared libraries (glibc, libstdc++, libgcc_s), copied from this machine
//   node                 official Node v22.22.1 linux-x64, SHA256-pinned below, debug symbols stripped
//   rps-ds.mjs           apps/server/src/ds/main.ts bundled by esbuild (no node_modules on the VM)
//   ds-config.json       base URL, namespace, allowed browser origins (not secret)
//   ds-credentials.json  rps-ds client ID and secret, mode 600. SECURITY: recorded exception to rule 1 (ADR 007)
//   manifest.json        image name, git SHA, build time, bundle hash (not secret)
//   LICENSE.node         Node's license, shipped with its binary
//
// The image name is <imagePrefix>-<server version>-<git sha>. A dirty working tree adds "-dirty"; such a build is
// fine for amssim but `pnpm ams:upload` refuses it, so every cloud image maps to a commit.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { AGS_CONFIG } from '../packages/shared/src/ags-config.ts';
import { env, loadEnv, ROOT, run, ScriptError } from './lib/ags.mjs';

// esbuild is a devDependency of apps/server (the package being bundled), so it is resolved from there.
const { build } = createRequire(join(ROOT, 'apps', 'server', 'package.json'))('esbuild');

// AMS entrypoint (2026-11-19): with start.sh as the entrypoint, fleet servers died 3 ms after start without
// printing a line, i.e. the script itself never ran on the VM. The bundled loader is a self-contained ELF binary,
// the kind `ags ams upload` asks for, so AMS starts it directly and nothing on the VM is needed: no /bin/sh, no
// system loader, no system libraries. The fleet command line then names Node and the bundle before AMS's own
// arguments. Both are recorded in manifest.json, so ams:upload and ams:fleet always match the package.
const ENTRYPOINT = 'lib/ld-linux-x86-64.so.2';
const COMMAND_PREFIX = '--library-path ./lib ./node rps-ds.mjs';

const NODE_VERSION = 'v22.22.1';
const NODE_TARBALL = `node-${NODE_VERSION}-linux-x64.tar.xz`;
// From https://nodejs.org/dist/v22.22.1/SHASUMS256.txt (2026-11-19). A different file is refused, never trusted.
const NODE_SHA256 = '9a6bc82f9b491279147219f6a18add1e18424dce90d41d2a5fcd69d4924ba3aa';

const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

async function nodeBinary() {
  const cache = join(ROOT, '.tools', 'node', NODE_VERSION);
  const tarball = join(cache, NODE_TARBALL);
  mkdirSync(cache, { recursive: true });
  if (!existsSync(tarball) || sha256(tarball) !== NODE_SHA256) {
    console.log(`Downloading ${NODE_TARBALL} from nodejs.org…`);
    const res = await fetch(`https://nodejs.org/dist/${NODE_VERSION}/${NODE_TARBALL}`, { signal: AbortSignal.timeout(300_000) });
    if (!res.ok) throw new ScriptError(`nodejs.org answered HTTP ${res.status}`);
    writeFileSync(tarball, Buffer.from(await res.arrayBuffer()));
  }
  const actual = sha256(tarball);
  if (actual !== NODE_SHA256) {
    rmSync(tarball);
    throw new ScriptError(`Node tarball SHA256 mismatch (got ${actual}); refusing to package it`);
  }
  const dir = `node-${NODE_VERSION}-linux-x64`;
  execFileSync('tar', ['-xJf', tarball, '-C', cache, `${dir}/bin/node`, `${dir}/LICENSE`]);
  return { node: join(cache, dir, 'bin', 'node'), license: join(cache, dir, 'LICENSE') };
}

run(async () => {
  loadEnv();
  const sha = git('rev-parse', '--short=8', 'HEAD');
  const dirty = git('status', '--porcelain') !== '';
  const { version } = JSON.parse(readFileSync(join(ROOT, 'apps', 'server', 'package.json'), 'utf8'));
  if (!version) throw new ScriptError('apps/server/package.json has no "version"');
  const image = `${AGS_CONFIG.ams.imagePrefix}-${version}-${sha}${dirty ? '-dirty' : ''}`;
  const out = join(ROOT, 'dist', 'ams', image);

  // SECURITY: the credentials file only ever comes from the rps-ds client, never from rps-backend.
  const clientId = env('AB_DS_CLIENT_ID', { required: false });
  const clientSecret = env('AB_DS_CLIENT_SECRET', { required: false });
  if (!clientId || !clientSecret) throw new ScriptError('AB_DS_CLIENT_ID / AB_DS_CLIENT_SECRET are empty: create the rps-ds IAM client first (docs/admin-portal-checklist.md, Phase 9)');
  if (clientId === env('AB_BACKEND_CLIENT_ID')) throw new ScriptError('rps-ds must be its own IAM client, not rps-backend');

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  await build({
    entryPoints: [join(ROOT, 'apps', 'server', 'src', 'ds', 'main.ts')],
    outfile: join(out, 'rps-ds.mjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    // Fastify and its dependencies are CommonJS; a require() shim lets the ESM bundle load them.
    banner: { js: "import { createRequire as __rpsCreateRequire } from 'node:module'; const require = __rpsCreateRequire(import.meta.url);" },
    legalComments: 'linked',
    logLevel: 'warning',
  });

  const { node, license } = await nodeBinary();
  copyFileSync(node, join(out, 'node'));
  chmodSync(join(out, 'node'), 0o755);
  // The archive is ~43 MiB with Node's debug symbols and the AGS CLI's S3 transfer gave up at about 60 s on a
  // 0.7 MB/s link (2026-11-19). Stripping symbols (crash stacks keep function names) brings it to ~38 MiB; the
  // stripped binary must still run before it is packaged.
  execFileSync('strip', ['--strip-all', join(out, 'node')]);
  const probe = execFileSync(join(out, 'node'), ['-e', 'process.stdout.write(process.version)'], { encoding: 'utf8' });
  if (probe !== NODE_VERSION) throw new ScriptError(`stripped node reports ${probe}, expected ${NODE_VERSION}`);
  copyFileSync(license, join(out, 'LICENSE.node'));

  // The AMS VM is a minimal Linux: the first fleet servers exited 21 ms after start with no output (2026-11-19),
  // the signature of a dynamic loader that cannot find Node's libraries (libstdc++, libgcc_s, glibc >= 2.28).
  // So the package carries its own loader and those libraries, and start.sh runs Node through them; nothing on
  // the VM is needed beyond /bin/sh and a Linux kernel. glibc (LGPL) and libstdc++/libgcc (GPL with the runtime
  // library exception) may be redistributed this way.
  const libDir = join(out, 'lib');
  mkdirSync(libDir);
  const ldd = execFileSync('ldd', [join(out, 'node')], { encoding: 'utf8' });
  const libs = [...ldd.matchAll(/^\s*(\S+\.so[.\d]*) => (\/\S+)/gm)].map(([, soname, path]) => ({ soname, path }));
  const loader = ldd.match(/^\s*(\/\S*ld-linux-x86-64\.so\.2)/m)?.[1];
  if (!loader || libs.length === 0) throw new ScriptError('could not read the libraries node links against (ldd)');
  for (const { soname, path } of [...libs, { soname: 'ld-linux-x86-64.so.2', path: loader }]) {
    copyFileSync(realpathSync(path), join(libDir, soname));
    chmodSync(join(libDir, soname), 0o755);
  }
  const viaLoader = execFileSync(join(libDir, 'ld-linux-x86-64.so.2'), ['--library-path', libDir, join(out, 'node'), '-e', 'process.stdout.write(process.version)'], {
    encoding: 'utf8',
  });
  if (viaLoader !== NODE_VERSION) throw new ScriptError(`node through the bundled loader reports ${viaLoader}`);

  // AMS: the entrypoint, started from the image folder; LF line endings and an executable bit. The two echo lines
  // land in the DS log artifact, so a failed start says what the VM is and how Node exited. TERM/INT reach Node.
  writeFileSync(
    join(out, 'start.sh'),
    [
      '#!/bin/sh',
      'cd "$(dirname "$0")" || exit 1',
      'echo "start.sh: $(uname -srm), uid $(id -u 2>/dev/null || echo ?), starting node through ./lib"',
      './lib/ld-linux-x86-64.so.2 --library-path ./lib ./node rps-ds.mjs "$@" &',
      'child=$!',
      "trap 'kill -TERM \"$child\" 2>/dev/null' TERM INT",
      'wait "$child"',
      'code=$?',
      '# wait returns early when a trap fires; wait again for the real exit code',
      'if kill -0 "$child" 2>/dev/null; then wait "$child"; code=$?; fi',
      'echo "start.sh: node exited with $code"',
      'exit "$code"',
      '',
    ].join('\n'),
  );
  chmodSync(join(out, 'start.sh'), 0o755);

  const origin = new URL(env('VITE_AB_REDIRECT_URI')).origin;
  writeFileSync(join(out, 'ds-config.json'), `${JSON.stringify({ baseUrl: env('AB_BASE_URL'), namespace: env('AB_NAMESPACE'), allowedOrigins: [origin] }, null, 2)}\n`);
  writeFileSync(join(out, 'ds-credentials.json'), `${JSON.stringify({ clientId, clientSecret })}\n`, { mode: 0o600 });
  chmodSync(join(out, 'ds-credentials.json'), 0o600);

  const manifest = {
    image,
    version,
    gitSha: sha,
    dirty,
    builtAt: new Date().toISOString(),
    node: NODE_VERSION,
    nodeStripped: true,
    entrypoint: ENTRYPOINT,
    commandPrefix: COMMAND_PREFIX,
    bundleSha256: sha256(join(out, 'rps-ds.mjs')),
  };
  writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

  console.log(`\nPackaged ${image}`);
  console.log(`  folder      dist/ams/${image}`);
  console.log(`  entrypoint  ${ENTRYPOINT}  (linux-x86_64), command line: ${COMMAND_PREFIX} -dsid=… -port=… -watchdog_url=…`);
  console.log(`  bundle      rps-ds.mjs sha256 ${manifest.bundleSha256.slice(0, 16)}…`);
  console.log(`  allowed     ${origin}`);
  console.log('  credentials ds-credentials.json (rps-ds, mode 600, not printed)');
  if (dirty) console.log('\nWorking tree is dirty: fine for `pnpm ams:local`, refused by `pnpm ams:upload`. Commit first for a cloud image.');
});
