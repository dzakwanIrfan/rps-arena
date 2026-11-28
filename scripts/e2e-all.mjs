#!/usr/bin/env node
// Runs every end-to-end check in dependency order and summarizes. Needs `pnpm dev` and `pnpm ags:setup`.
// Usage: pnpm e2e
// Exit codes follow the single scripts: 0 all passed, 1 a check failed (stops there), 2 something was BLOCKED.
// Manual PKCE (`node scripts/e2e-login.mjs --flow pkce-manual`) is not included: it needs a person at the keyboard.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const STEPS = [
  ['login (dev password grant)', 'e2e-login.mjs'],
  ['Lobby, presence, friends', 'e2e-social.mjs'], // also makes players 1 and 2 friends, which e2e-duel needs
  ['Quick Match, referee, abandoned queue', 'e2e-match.mjs'],
  ['Private Duel through a party', 'e2e-duel.mjs'],
  ['Play Again: rematch in the same game session', 'e2e-rematch.mjs'],
  ['store, purchase, equip', 'e2e-store.mjs', { tsx: true }],
  ['opponent sees the skin after the referee decides', 'e2e-skins.mjs', { tsx: true }],
  ['cheat attempts', 'cheat-tests.mjs'],
  ['guest account, publisher vs game user ID, sign-ins', 'e2e-account.mjs'],
  ['profile: look, display name, security forms, friend codes (user 3)', 'e2e-profile.mjs'], // BLOCKED until Device ID login is active
  ['audio: unlock on the first click, settings, no audio files (user 3)', 'e2e-audio.mjs'],
  ['3D stage on the gallery (no account)', 'e2e-stage.mjs'], // ADR 015; every other step runs with the stage flat
];

// Scripts that import names from packages/shared/src/ags-config.ts run through tsx, like `pnpm ags:setup`.
const TSX = join(import.meta.dirname, '..', 'apps', 'server', 'node_modules', '.bin', 'tsx');

const results = [];
for (const [label, file, { tsx = false } = {}] of STEPS) {
  console.log(`\n=== ${label} (${file})`);
  const started = Date.now();
  const script = join(import.meta.dirname, file);
  const { status } = tsx ? spawnSync(TSX, [script], { stdio: 'inherit' }) : spawnSync(process.execPath, [script], { stdio: 'inherit' });
  const outcome = status === 0 ? 'passed' : status === 2 ? 'BLOCKED' : 'FAILED';
  results.push({ label, outcome, seconds: Math.round((Date.now() - started) / 1000) });
  if (outcome === 'FAILED') break;
}

console.log('\n=== Summary');
for (const r of results) console.log(`${r.outcome.padEnd(8)} ${r.label} (${r.seconds} s)`);
const skipped = STEPS.length - results.length;
if (skipped) console.log(`skipped  ${skipped} step(s) after the first failure`);
process.exitCode = results.some((r) => r.outcome === 'FAILED') ? 1 : results.some((r) => r.outcome === 'BLOCKED') ? 2 : 0;
