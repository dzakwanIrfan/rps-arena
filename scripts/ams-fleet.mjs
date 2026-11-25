#!/usr/bin/env node
// ADR 007: creates the AMS fleet for one server image (or re-applies its settings), or switches a fleet off.
// Usage (runs through tsx because it reads names from ags-config.ts; uses YOUR `ags auth login`, an admin):
//   pnpm ams:fleet --instance <name|id>                 dry-run: the fleet for the newest packaged image
//   pnpm ams:fleet --instance <name|id> --apply         the user runs this; it changes AMS state and bills a VM
//   pnpm ams:fleet --deactivate --fleet <name> [--apply] active=false: no servers, no VM cost; the image is kept
//   --image <name>                                      a specific uploaded image instead of the newest package
//
// AMS: a production fleet's image cannot change ("Image IDs cannot be changed", 2026-11-19). So every image gets
// its own fleet, named after it (<imagePrefix>-<version>-<sha>, dots as dashes), with the same claim key; a new
// version means: deactivate the old fleet, create the new one. Only one fleet per claim key may be active here
// (and this trial account allows a single VM in total).
//
// Sizing (user decision, ADR 007): production fleet, one region, min 0, buffer 1, max 2, one server per VM, one TCP
// port. Buffer 1 is the floor that makes claims succeed; buffer 0 with min 0 means every claim fails.
// Timeouts are always sent (seconds): AMS has no defaults for fleets created through the API.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { AGS_CONFIG } from '../packages/shared/src/ags-config.ts';
import { env, loadEnv, ROOT, run, ScriptError } from './lib/ags.mjs';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const apply = process.argv.includes('--apply');
let NS = '';

function ags(args, { body, dryRun = false } = {}) {
  const full = [...args, '--namespace', NS, '--format', 'json', '--no-input', ...(dryRun ? ['--dry-run'] : []), ...(body ? ['--json', JSON.stringify(body)] : [])];
  const res = spawnSync('ags', full, { encoding: 'utf8' });
  let data = null;
  try {
    data = res.stdout ? JSON.parse(res.stdout) : null;
  } catch {
    data = res.stdout;
  }
  return { code: res.status, data, stderr: res.stderr };
}

const list = (res) => (Array.isArray(res.data) ? res.data : (res.data?.fleets ?? res.data?.images ?? res.data?.data ?? []));

run(async () => {
  loadEnv();
  NS = env('AB_NAMESPACE');
  const { claimKey, region } = AGS_CONFIG.ams;
  if (!region) throw new ScriptError('AGS_CONFIG.ams.region is empty: pick one the AMS account allows first');
  // AMS: list-regions shows the platform's regions; only the account's Limits say where this account may run VMs.
  const account = ags(['ams', 'account', 'get']);
  const allowed = account.data?.Limits?.allowedRegions ?? [];
  if (allowed.length && !allowed.includes(region)) throw new ScriptError(`region ${region} is not in this AMS account's allowedRegions (${allowed.join(', ')})`);

  const fleets = ags(['ams', 'fleets', 'list']);
  if (fleets.code !== 0) throw new ScriptError(`ags ams fleets list failed: ${JSON.stringify(fleets.data ?? fleets.stderr).slice(0, 300)}`);

  if (process.argv.includes('--deactivate')) {
    const name = arg('fleet');
    if (!name) throw new ScriptError(`--fleet <name> is required; fleets: ${list(fleets).map((f) => `${f.name}${f.active ? ' (active)' : ''}`).join(', ') || 'none'}`);
    const existing = list(fleets).find((f) => f.name === name);
    if (!existing) throw new ScriptError(`fleet ${name} does not exist`);
    const current = ags(['ams', 'fleets', 'get', '--fleet-id', existing.id]);
    const body = { ...current.data, active: false };
    for (const key of ['id', 'status', 'createdAt', 'updatedAt', 'counts', 'isLocal']) delete body[key];
    const res = ags(['ams', 'fleets', 'update', '--fleet-id', existing.id], { body, dryRun: !apply });
    console.log(`${apply ? '[UPDATED]' : '[DRY-RUN]'} fleet ${name}: active=false`);
    if (res.code !== 0) throw new ScriptError(`fleet update failed: ${JSON.stringify(res.data ?? res.stderr).slice(0, 400)}`);
    if (!apply) console.log(`\nNothing changed. Switch it off with: pnpm ams:fleet --deactivate --fleet ${name} --apply`);
    return;
  }

  const instanceArg = arg('instance');
  if (!instanceArg) throw new ScriptError('--instance <name|id> is required: pick the smallest from `ags ams info list-supported-instances`');
  // AMS: dsHostConfiguration.instanceId is the instance type's UUID; a name such as "ttx1.s" passes --dry-run and
  // fails on apply with "invalid UUID length: 6" (2026-11-25). So the name is resolved here, before anything runs.
  const supported = ags(['ams', 'info', 'list-supported-instances']);
  if (supported.code !== 0) throw new ScriptError(`ags ams info list-supported-instances failed: ${JSON.stringify(supported.data ?? supported.stderr).slice(0, 300)}`);
  const types = supported.data?.availableInstanceTypes ?? [];
  const type = types.find((t) => t.id === instanceArg || t.name === instanceArg);
  if (!type) throw new ScriptError(`instance type ${instanceArg} is not offered here; names: ${types.map((t) => t.name).join(', ')}`);
  if (!(type.capacity ?? []).some((c) => c.region === region)) throw new ScriptError(`instance type ${type.name} has no capacity in ${region}`);
  const instance = type.id;
  const root = join(ROOT, 'dist', 'ams');
  const packaged = existsSync(root) ? readdirSync(root).filter((n) => statSync(join(root, n)).isDirectory()) : [];
  const imageName = arg('image') ?? packaged.sort((a, b) => statSync(join(root, b)).mtimeMs - statSync(join(root, a)).mtimeMs)[0];
  const images = ags(['ams', 'images', 'list']);
  if (images.code !== 0) throw new ScriptError(`ags ams images list failed: ${JSON.stringify(images.data ?? images.stderr).slice(0, 300)}`);
  // AMS reports a finished upload as "complete" (seen 2026-11-19); "uploading" means it never finished. A failed
  // upload leaves an incomplete image under the same name, so the complete one is picked among namesakes.
  const namesakes = list(images).filter((i) => i.name === imageName);
  if (namesakes.length === 0) throw new ScriptError(`image ${imageName} is not in AMS yet: run pnpm ams:upload --confirm`);
  const image = namesakes.find((i) => ['COMPLETE', 'READY'].includes(String(i.status).toUpperCase()));
  if (!image) throw new ScriptError(`image ${imageName} is ${namesakes.map((i) => i.status).join(', ')}; wait until an upload completes`);
  for (const stale of namesakes.filter((i) => i !== image)) console.log(`Note: incomplete image ${stale.id} has the same name; mark it for deletion.`);

  // The command line comes from the package that was uploaded: the loader entrypoint needs Node and the bundle
  // named before AMS's arguments; an older start.sh package needs none.
  const manifestPath = join(root, imageName, 'manifest.json');
  const commandPrefix = existsSync(manifestPath) ? (JSON.parse(readFileSync(manifestPath, 'utf8')).commandPrefix ?? '') : '';
  // AMS: only these placeholders are substituted here. ${log_file} (used by the Byte Wars tutorial) reached the
  // probe literally on 2026-11-19, so it is not passed.
  const commandLine = `${commandPrefix ? `${commandPrefix} ` : ''}-dsid=\${dsid} -port=\${default_port} -watchdog_url=\${watchdog_url}`;
  const name = imageName.replace(/\./g, '-');
  const existing = list(fleets).find((f) => f.name === name);
  // Two active fleets answering one claim key would split matches between versions, and this account has one VM.
  const rivals = list(fleets).filter((f) => f.name !== name && f.active);
  if (rivals.length) {
    throw new ScriptError(`active fleet(s) ${rivals.map((f) => f.name).join(', ')} still answer claims; first: ${rivals.map((f) => `pnpm ams:fleet --deactivate --fleet ${f.name} --apply`).join(' && ')}`);
  }

  const body = {
    name,
    active: true,
    onDemand: false,
    claimKeys: [claimKey],
    dsHostConfiguration: { instanceId: instance, serversPerVm: 1 },
    imageDeploymentProfile: {
      imageId: image.id,
      // AMS substitutes these placeholders; apps/server/src/ds/args.ts reads them.
      commandLine,
      // TCP: the browser speaks HTTP to the dedicated server.
      portConfigurations: [{ name: 'default', protocol: 'TCP' }],
      // AMS: seconds (read back after the Admin Portal saved them, 2026-11-19). The API does NOT fill defaults:
      // a fleet created without this object stores "timeout": {} and the watchdog kills every server within
      // ~10 ms as CREATION_TIMEOUT, whatever the image contains. That cost every fleet attempt before this fix.
      //   creation 300: room for the VM to fetch a new image and for the DS to get its token before ready
      //   claim 3600, session 1800 (a match is capped at 3 min in the DS), drain 60 (= result grace),
      //   unresponsive 60 (heartbeat every 15 s)
      timeout: { creation: 300, claim: 3600, session: 1800, drain: 60, unresponsive: 60 },
    },
    regions: [{ region, minServerCount: 0, maxServerCount: 2, bufferSize: 1, dynamicBuffer: false }],
    // Low volume during development: keep every log; crashes always keep logs and core dumps.
    samplingRules: {
      coredumps: { crashed: { collect: true, percentage: 100 } },
      logs: { success: { collect: true, percentage: 100 }, crashed: { collect: true, percentage: 100 }, unclaimed: { collect: true, percentage: 100 } },
    },
  };

  console.log(`Fleet ${name}: ${existing ? 'update to' : 'create with'} image ${imageName} (${image.id}), ${type.name} (${instance}), ${region}, min 0 / buffer 1 / max 2, claim key ${claimKey}\n`);
  const res = existing
    ? ags(['ams', 'fleets', 'update', '--fleet-id', existing.id], { body, dryRun: !apply })
    : ags(['ams', 'fleets', 'create'], { body, dryRun: !apply });
  console.log(typeof res.data === 'string' ? res.data : JSON.stringify(res.data, null, 2));
  if (res.code !== 0) throw new ScriptError(`fleet ${existing ? 'update' : 'create'} failed (exit ${res.code}): ${res.stderr.slice(0, 300)}`);
  if (!apply) console.log('\nDry-run only. When it looks right: rerun with --apply (starts one billed VM).');
});
