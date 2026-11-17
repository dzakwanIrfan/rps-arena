#!/usr/bin/env node
// PreToolUse hook for Bash: block commands that could leak secrets.
// Complements the deny rules in .claude/settings.json, which cannot see
// commands that read files without naming them (e.g. `grep -r x .`).
// Exit 2 = block; stderr is shown to Claude as the reason.
import { readFileSync } from 'node:fs';

let command = '';
try {
  command = JSON.parse(readFileSync(0, 'utf8'))?.tool_input?.command ?? '';
} catch {
  process.exit(0); // not our input shape: let normal permissions decide
}
if (!command) process.exit(0);

const HINT = 'Pakai pnpm check:env / pnpm smoke / node scripts/ags-call.mjs yang memuat .env sendiri, atau minta user menjalankannya di terminalnya.';

const RULES = [
  {
    // .env, .env.local, apps/server/.env, --env-file=.env ... but not .env.example
    re: /(^|[\s'"=:/<>|;&(])\.env(?!\.example\b)(\.[\w-]+)?(?=$|[\s'"|;&)<>])/,
    why: 'perintah menyentuh file .env (berisi secret).',
  },
  { re: /(^|[\s;&|(])printenv\b/, why: 'printenv bisa mencetak secret dari environment.' },
  { re: /(^\s*|[;&|(]\s*)env\s*($|[;&|)])/, why: '`env` tanpa argumen mencetak seluruh environment.' },
  { re: /\/proc\/(self|\d+)\/environ/, why: 'membaca environment proses lain.' },
  { re: /\bags\s+auth\s+token\b/, why: '`ags auth token` mencetak access token.' },
  { re: /\$\{?[A-Z0-9_]*(SECRET|PASSWORD|PRIVATE_KEY)[A-Z0-9_]*\}?/, why: 'perintah mengekspansi variabel secret.' },
  {
    re: /\b[ef]?grep\b[^|;&]*\s(-[A-Za-z]*[rR][A-Za-z]*|--recursive|--dereference-recursive)\b[^|;&]*\s\.\/?(?=\s*($|[|;&)]))/,
    why: 'grep rekursif dari root repo ikut membaca .env. Pakai tool Grep bawaan Claude Code atau `git grep`.',
  },
  {
    re: /\brg\b[^|;&]*\s(--no-ignore\S*|--unrestricted|-[A-Za-z]*u[A-Za-z]*)\b/,
    why: 'rg tanpa .gitignore ikut membaca .env.',
  },
];

for (const { re, why } of RULES) {
  if (re.test(command)) {
    process.stderr.write(`Diblokir oleh guard-secrets: ${why} ${HINT}\n`);
    process.exit(2);
  }
}
process.exit(0);
