#!/usr/bin/env node
// ADR 007: runs the packaged dedicated server on this machine under the AMS Simulator, registered with the real
// namespace, so AGS Session can claim it exactly like a fleet server. One match, then both stop.
// Usage: pnpm ams:local [--image <name>] [--port 7777]
//   needs pnpm ams:package (dirty builds are fine here), the rps-ams-tools client, and the rps-duel-ams template.
//
// SECURITY: amssim needs the rps-ams-tools secret in a config file. It is written to .tools/amssim/run (gitignored)
// with mode 600, deleted when this script ends, and every line either process prints is scrubbed of both secrets.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { AGS_CONFIG } from '../packages/shared/src/ags-config.ts';
import { env, loadEnv, ROOT, run, ScriptError } from './lib/ags.mjs';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};

run(async () => {
  loadEnv();
  const amssim = join(ROOT, '.tools', 'amssim', 'amssim');
  if (!existsSync(amssim)) {
    throw new ScriptError('amssim not found. Download it once: mkdir -p .tools/amssim && curl -fsSL -o .tools/amssim/amssim https://cdn.prod.ams.accelbyte.io/ams-sim/linux_amd64/amssim && chmod 755 .tools/amssim/amssim');
  }
  const root = join(ROOT, 'dist', 'ams');
  const folders = existsSync(root) ? readdirSync(root).filter((n) => statSync(join(root, n)).isDirectory()) : [];
  const image = arg('image') ?? folders.sort((a, b) => statSync(join(root, b)).mtimeMs - statSync(join(root, a)).mtimeMs)[0];
  if (!image) throw new ScriptError('no package in dist/ams: run pnpm ams:package first');
  const port = Number(arg('port') ?? 7777);

  const secrets = [env('AB_AMS_TOOLS_CLIENT_SECRET'), env('AB_DS_CLIENT_SECRET')].filter(Boolean);
  const scrub = (line) => secrets.reduce((text, secret) => text.split(secret).join('<redacted>'), line);
  // AMS: local servers use the same ds_<uuid> shape as fleet servers. ServerName is set to the same value, so the
  // claim lookup by pod name works whichever of the two Session reports (VERIFY: which one it is).
  const dsid = `ds_${randomUUID()}`;

  const runDir = join(ROOT, '.tools', 'amssim', 'run');
  mkdirSync(runDir, { recursive: true });
  const configPath = join(runDir, 'config.json');
  const config = {
    WatchdogPort: 5555,
    AGSEnvironmentURL: new URL(env('AB_BASE_URL')).host,
    AGSNamespace: env('AB_NAMESPACE'),
    IAM: { ClientID: env('AB_AMS_TOOLS_CLIENT_ID'), ClientSecret: env('AB_AMS_TOOLS_CLIENT_SECRET') },
    // The browser runs on this machine, so the address Session hands to players is localhost.
    LocalDSHost: 'localhost',
    LocalDSPort: port,
    ClaimKeys: [AGS_CONFIG.ams.claimKey],
    ServerName: dsid,
    HeartbeatTimeoutSeconds: 30,
  };
  writeFileSync(configPath, JSON.stringify(config, null, 1), { mode: 0o600 });
  chmodSync(configPath, 0o600);
  const cleanup = () => rmSync(configPath, { force: true });
  process.on('exit', cleanup);

  const pipe = (child, prefix) => {
    for (const stream of [child.stdout, child.stderr]) createInterface({ input: stream }).on('line', (line) => console.log(`${prefix} ${scrub(line)}`));
  };

  console.log(`Image ${image}, dsid ${dsid}, port ${port}, claim key ${AGS_CONFIG.ams.claimKey}\n`);
  const sim = spawn(amssim, ['run', '--headless', '--configPath', configPath], { cwd: runDir, stdio: ['ignore', 'pipe', 'pipe'] });
  pipe(sim, '[amssim]');
  const simReady = new Promise((resolve, reject) => {
    sim.stdout.on('data', (chunk) => String(chunk).includes('Ready to accept local DS') && resolve());
    sim.on('exit', (code) => reject(new ScriptError(`amssim exited early (${code})`)));
  });
  await simReady;

  // Started exactly as AMS starts it: the manifest's entrypoint and command line, from the package folder.
  const manifest = JSON.parse(readFileSync(join(root, image, 'manifest.json'), 'utf8'));
  const entry = manifest.entrypoint ?? 'start.sh';
  const prefix = (manifest.commandPrefix ?? '').split(' ').filter(Boolean);
  const ds = spawn(`./${entry}`, [...prefix, `-dsid=${dsid}`, `-port=${port}`, '-watchdog_url=ws://localhost:5555/watchdog'], { cwd: join(root, image), stdio: ['ignore', 'pipe', 'pipe'] });
  pipe(ds, '[ds]   ');
  const stop = () => ds.kill('SIGTERM');
  process.on('SIGINT', stop);

  const code = await new Promise((resolve) => ds.on('exit', (c) => resolve(c ?? 1)));
  console.log(`\nDedicated server exited with code ${code} (${code === 0 ? 'normal end' : 'failure'}).`);
  sim.kill('SIGINT');
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  cleanup();
  process.exitCode = code === 0 ? 0 : 1;
});
