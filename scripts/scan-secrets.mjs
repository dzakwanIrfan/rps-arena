#!/usr/bin/env node
// Fail if any secret value from .env appears in files git would commit.
// Prints file:line only, never the secret itself. Run before every commit.
// Usage: pnpm scan:secrets
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { ROOT, run } from './lib/ags.mjs';

const SECRET_NAME = /SECRET|PASSWORD|PRIVATE_KEY|TOKEN/i;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage']);
const MAX_BYTES = 2 * 1024 * 1024;

function listFiles() {
  try {
    const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT });
    return { files: out.toString('utf8').split('\0').filter(Boolean), git: true };
  } catch {
    const files = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        if (SKIP_DIRS.has(name) || name.startsWith('.env')) continue;
        const full = join(dir, name);
        const st = statSync(full);
        if (st.isDirectory()) walk(full);
        else files.push(relative(ROOT, full));
      }
    };
    walk(ROOT);
    return { files, git: false };
  }
}

run(async () => {
  // Only scan for values defined in .env itself (not the whole shell environment).
  const envPath = process.env.RPS_ENV_FILE ? resolve(process.env.RPS_ENV_FILE) : resolve(ROOT, '.env');
  const envFile = existsSync(envPath) ? envPath : null;
  const parsed = envFile ? parseEnv(readFileSync(envFile, 'utf8')) : {};
  const secrets = Object.entries(parsed)
    .filter(([k, v]) => SECRET_NAME.test(k) && (v ?? '').trim().length >= 8)
    .map(([k, v]) => ({ name: k, value: v.trim() }));

  const { files, git } = listFiles();
  const findings = [];

  if (git) {
    try {
      execFileSync('git', ['ls-files', '--error-unmatch', '.env'], { cwd: ROOT, stdio: 'ignore' });
      findings.push('.env: file ini TERLACAK git. Jalankan: git rm --cached .env');
    } catch {
      // not tracked: good
    }
  }

  for (const file of files) {
    if (/(^|\/)\.env$/.test(file)) continue;
    const full = join(ROOT, file);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (!st.isFile() || st.size > MAX_BYTES) continue;
    const text = readFileSync(full, 'utf8');
    if (text.includes('\u0000')) continue; // binary
    for (const { name, value } of secrets) {
      if (!text.includes(value)) continue;
      const line = text.split('\n').findIndex((l) => l.includes(value)) + 1;
      findings.push(`${file}:${line}: berisi nilai ${name}`);
    }
  }

  console.log(`Memindai ${files.length} file (${git ? 'git: tracked + untracked yang tidak di-ignore' : 'tanpa git'}) terhadap ${secrets.length} nilai secret dari .env`);
  if (!envFile) console.log('[WARN] .env belum ada: hanya mengecek status git');
  if (findings.length) {
    for (const f of findings) console.log(`[FAIL] ${f}`);
    console.log('\nHapus secret dari file tersebut. Jika sempat ter-commit atau terkirim: rotate secret di Admin Portal.');
    process.exit(1);
  }
  console.log('[OK]   Tidak ada secret yang bocor ke file yang akan di-commit');
});
