#!/usr/bin/env node
// Runs go vet and go test for the three Extend apps of Liar's Table (ADR 009).
// Uses the Go toolchain downloaded to .tools/go when present, otherwise `go` from PATH. Never reads .env.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tools = join(root, '.tools');
const localGo = join(tools, 'go', 'bin', 'go');
const go = existsSync(localGo) ? localGo : 'go';
const env = { ...process.env, GOTOOLCHAIN: 'local' };
if (go === localGo) Object.assign(env, { GOPATH: join(tools, 'gopath'), GOCACHE: join(tools, 'gocache') });

// vet targets: the template's pkg/utils/envelope in rps-house-rules carries an upstream lostcancel finding marked
// nolint for golangci-lint, which plain go vet does not honour, so only our packages are vetted there.
const apps = [
  { dir: 'extend/rps-liars-table', vet: ['./...'] },
  { dir: 'extend/rps-table-treasurer', vet: ['./...'] },
  { dir: 'extend/rps-house-rules', vet: ['./pkg/server/...', '.'] },
];

let failed = false;
for (const app of apps) {
  for (const args of [['vet', ...app.vet], ['test', './...']]) {
    console.log(`\n> ${app.dir}: go ${args.join(' ')}`);
    const run = spawnSync(go, args, { cwd: join(root, app.dir), env, stdio: 'inherit' });
    if (run.error) {
      console.error(`Go was not found (${run.error.code}). Install Go 1.26+ or download it to .tools/go.`);
      process.exit(1);
    }
    if (run.status !== 0) failed = true;
  }
}
process.exit(failed ? 1 : 0);
