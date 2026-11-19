#!/usr/bin/env node
// ADR 007: uploads the newest packaged dedicated server (pnpm ams:package) to AMS as a server image.
// Usage: pnpm ams:upload              plan only: shows what would be uploaded
//        pnpm ams:upload --confirm    uploads (the user runs this; it changes AMS state)
//        --image <name>               a specific folder under dist/ams instead of the newest
//
// SECURITY: authenticates as rps-ams-tools with a client_credentials token handed to `ags ams upload` through the
// child's AGS_ACCESS_TOKEN only, so nothing is stored in the AGS CLI profile and no secret appears in argv or output.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { clientToken, env, errorSummary, loadEnv, ROOT, run, ScriptError } from './lib/ags.mjs';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const REQUIRED = ['node', 'rps-ds.mjs', 'ds-config.json', 'ds-credentials.json', 'manifest.json'];

run(async () => {
  loadEnv();
  const root = join(ROOT, 'dist', 'ams');
  if (!existsSync(root)) throw new ScriptError('dist/ams is empty: run `pnpm ams:package` first');
  const folders = readdirSync(root).filter((name) => statSync(join(root, name)).isDirectory());
  const image = arg('image') ?? folders.sort((a, b) => statSync(join(root, b)).mtimeMs - statSync(join(root, a)).mtimeMs)[0];
  if (!image || !folders.includes(image)) throw new ScriptError(`no package ${image ?? ''} in dist/ams`);
  const dir = join(root, image);

  if (!existsSync(join(dir, 'manifest.json'))) throw new ScriptError(`${image}/manifest.json is missing`);
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  if (manifest.dirty) throw new ScriptError(`${image} was built from a dirty working tree; commit, then package again`);
  // A diagnostics probe (pnpm ams:probe) carries no bundle and no credentials.
  if (manifest.kind !== 'probe') {
    for (const file of REQUIRED) if (!existsSync(join(dir, file))) throw new ScriptError(`${image}/${file} is missing: re-run pnpm ams:package`);
    // The packaged credentials must be rps-ds (checked by ID only; the secret is never read into this output).
    const creds = JSON.parse(readFileSync(join(dir, 'ds-credentials.json'), 'utf8'));
    if (creds.clientId !== env('AB_DS_CLIENT_ID')) throw new ScriptError('ds-credentials.json is not the current rps-ds client; re-run pnpm ams:package');
  }
  // Packages from before the loader entrypoint have no manifest.entrypoint and start with start.sh.
  const entrypoint = manifest.entrypoint ?? 'start.sh';
  if (!existsSync(join(dir, entrypoint)) || (statSync(join(dir, entrypoint)).mode & 0o111) === 0) throw new ScriptError(`${entrypoint} is missing or not executable`);

  console.log(`Image       ${image}`);
  console.log(`Folder      dist/ams/${image}`);
  console.log(`Entrypoint  ${entrypoint} (linux-x86_64), git ${manifest.gitSha}, built ${manifest.builtAt}`);
  console.log(`Namespace   ${env('AB_NAMESPACE')} (AMS derives it from the rps-ams-tools token)`);
  if (!process.argv.includes('--confirm')) {
    console.log('\nPlan only. Upload with: pnpm ams:upload --confirm');
    return;
  }

  const { res, accessToken } = await clientToken('AB_AMS_TOOLS_CLIENT_ID', 'AB_AMS_TOOLS_CLIENT_SECRET');
  if (!accessToken) throw new ScriptError(`rps-ams-tools token failed: ${errorSummary(res)}`);
  // AMS: AGS CLI 0.5.4 sends an archive under 500 MiB as ONE PUT to a presigned S3 URL, with no resume, so the
  // whole ~42 MiB must go through in one go; a dropped link fails the image. --timeout is the CLI's global API
  // request limit (default 60 s). Failures seen 2026-11-19 on this link: ~60 s and ~126 s; one success took 39 s.
  // AMS: the archive records each file's owner from the local filesystem. This machine's domain account has
  // uid 358780503, far outside the 0-65535 range a container maps, and every image uploaded with that owner
  // died 3-8 ms after launch on the fleet VM, even a two-line shell script (probe, 2026-11-19). `unshare -r`
  // maps the current user to root in a user namespace (no privileges needed), so the archive says 0/0 like a
  // build from a CI runner or a uid-1000 workstation. --keep-owner skips it.
  const upload = ['ags', 'ams', 'upload', '--path', dir, '--executable', entrypoint, '--image-name', image, '--target-arch', 'linux-x86_64', '--timeout', '900'];
  const keepOwner = process.argv.includes('--keep-owner');
  // Ubuntu's kernel.apparmor_restrict_unprivileged_userns=1 refuses `unshare -r` in an ordinary terminal; stop
  // before creating an image with the wrong owner instead of uploading one that cannot start.
  if (!keepOwner && spawnSync('unshare', ['-r', 'true']).status !== 0) {
    throw new ScriptError('unshare -r is not allowed in this shell (AppArmor restricts user namespaces), so the archive would keep uid ' + `${process.getuid?.()}. Run this command from the Claude Code session (prefix it with !), or pass --keep-owner to upload anyway.`);
  }
  const [command, ...commandArgs] = keepOwner ? upload : ['unshare', '-r', ...upload];
  console.log(`Archive owner ${keepOwner ? `kept (uid ${process.getuid?.()})` : '0:0 (unshare -r)'}`);
  const started = Date.now();
  const child = spawn(command, commandArgs, {
    stdio: ['ignore', 'pipe', 'pipe'],
    // SECURITY: a minimal environment; the child never sees the other secrets loadEnv() put in this process.
    env: { PATH: process.env.PATH, HOME: process.env.HOME, AGS_ACCESS_TOKEN: accessToken, AGS_BASE_URL: env('AB_BASE_URL') },
  });
  // SECURITY: the CLI prints the presigned S3 URL on failure, query string included (a temporary AWS session token
  // and signature). Only scheme, host and path are kept.
  const scrub = (line) => line.replace(/(https?:\/\/[^\s?"')]+)\?[^\s"')]+/g, '$1?<redacted>');
  for (const stream of [child.stdout, child.stderr]) createInterface({ input: stream }).on('line', (line) => console.log(scrub(line)));
  const status = await new Promise((resolve) => child.on('close', (code) => resolve(code ?? 1)));
  const seconds = Math.round((Date.now() - started) / 1000);
  if (status !== 0) {
    console.log(`\nThe attempt took ${seconds} s.`);
    if (status === 4) {
      console.log('Exit 4 is a network error: the single PUT did not finish; retry on a steadier connection.');
      console.log('The incomplete image stays in AMS; mark it for deletion (command above) before retrying.');
    }
    throw new ScriptError(`ags ams upload exited ${status}`);
  }
  console.log(`Upload took ${seconds} s.`);
  console.log(`\nUploaded ${image}. Next: pnpm ams:fleet (dry-run) to create or update the fleet with this image.`);
});
