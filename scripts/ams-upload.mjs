#!/usr/bin/env node
// ADR 007: uploads the newest packaged dedicated server (pnpm ams:package) to AMS as a server image.
// Usage: pnpm ams:upload              plan only: shows what would be uploaded
//        pnpm ams:upload --confirm    uploads (the user runs this; it changes AMS state)
//        --image <name>               a specific folder under dist/ams instead of the newest
//
// SECURITY: authenticates as rps-ams-tools with a client_credentials token handed to `ags ams upload` through the
// child's AGS_ACCESS_TOKEN only, so nothing is stored in the AGS CLI profile and no secret appears in argv or output.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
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

  for (const file of REQUIRED) if (!existsSync(join(dir, file))) throw new ScriptError(`${image}/${file} is missing: re-run pnpm ams:package`);
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  if (manifest.dirty) throw new ScriptError(`${image} was built from a dirty working tree; commit, then pnpm ams:package again`);
  // The packaged credentials must be rps-ds (checked by ID only; the secret is never read into this output).
  const creds = JSON.parse(readFileSync(join(dir, 'ds-credentials.json'), 'utf8'));
  if (creds.clientId !== env('AB_DS_CLIENT_ID')) throw new ScriptError('ds-credentials.json is not the current rps-ds client; re-run pnpm ams:package');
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
  // The archive goes to a presigned S3 URL valid for 900 s. --timeout raises the CLI's API request limit, but the
  // S3 transfer still failed after about 60 s on a 0.7 MB/s link (2026-11-19, twice); hence the stripped Node in
  // ams-package and the timing printed below.
  const started = Date.now();
  const upload = spawnSync('ags', ['ams', 'upload', '--path', dir, '--executable', entrypoint, '--image-name', image, '--target-arch', 'linux-x86_64', '--timeout', '900'], {
    stdio: 'inherit',
    // SECURITY: a minimal environment; the child never sees the other secrets loadEnv() put in this process.
    env: { PATH: process.env.PATH, HOME: process.env.HOME, AGS_ACCESS_TOKEN: accessToken, AGS_BASE_URL: env('AB_BASE_URL') },
  });
  const seconds = Math.round((Date.now() - started) / 1000);
  if (upload.status !== 0) {
    // Evidence for the next attempt: a failure right around 60 s is the CLI's transfer limit, not the network.
    console.log(`\nThe attempt took ${seconds} s.${seconds >= 50 && seconds <= 75 ? ' That is the AGS CLI transfer limit (~60 s): retry on a faster connection.' : ''}`);
    console.log('The incomplete image stays in AMS; mark it for deletion (command above) before retrying.');
    throw new ScriptError(`ags ams upload exited ${upload.status}`);
  }
  console.log(`Upload took ${seconds} s.`);
  console.log(`\nUploaded ${image}. Next: pnpm ams:fleet (dry-run) to create or update the fleet with this image.`);
});
