# M10 · The AI tooling stack

Checklist untuk menyelesaikan M10 New Engineer Program. Tracker: Notion → database **Checklist**, item M10 di kolom `Dzakwan`.

**Goal M10:** know every AI tool we run: how it is built, who uses it, how it fails, and how it is kept safe.

## Status

Materi Learn (2026-12-07): satu pelajaran per sub-poin program, enam halaman dalam satu artifact. Urutan bagian tiap pelajaran: tujuan belajar, intinya, kenapa ada (siapa pemakainya), cara kerjanya, contoh nyata, cara melihat, cara gagalnya, cara amannya, ingat ini, sumber.

| Kode | Sub-poin program | Pelajaran | Status |
| --- | --- | --- | --- |
| M10.1a | AGS Assistant: pre, main, post processors | guardrail `checkInput` → pre → `query()` Claude Agent SDK (`tools` eksplisit, `strictMcpConfig`, `maxBudgetUsd`, PreToolUse gate) → post `citationVerifier` → `checkOutput` | siap |
| M10.1b | projects in `projectconfig/*.yaml` | schema `project.ts`, contoh `ags-support.yaml`, `customerScope`; YAML gagal parse di-drop diam-diam | siap |
| M10.1c | internal MCP servers | 17 server di `internalmcp.ts`; `run_ags_api` hanya GET/HEAD | siap |
| M10.1d | reads code from worktrees | `ags-repos.yaml` `ags-assistant: expose/path/registry`, `MAX_WORKTREES=5`, sync tiap jam, ADR-006 baca kode langsung bukan RAG | siap |
| M10.2a | Teammate on Assistant (00–09) dan Hosted Teammate (00–08) | dua produk, keduanya belum deploy, semua fitur di balik flag | siap (koreksi) |
| M10.2b | Slack | binding + envelope HMAC; studio dari binding, bukan dari model | siap |
| M10.2c | memory | memory per studio, `MEMORY_*` | siap |
| M10.2d | metering, spend caps | run $2, studio/hari $20, environment/hari $200, alert 0.8, `METER_CAPS_ENABLED` | siap |
| M10.2e | scheduled tasks | scheduler dan follow-up butuh approval | siap |
| M10.2f | billing | AI credits (1 = 1 micro-USD), Parquet → metering-service → Flexprice | siap |
| M10.3a | Support Coordinator (Go): Slack, Jira, Kapa | tombol "Ask AI Assistant" → Assistant, Jira Support Inbox, Kapa | siap (Go belum dicek dari kode) |
| M10.3b | Code Reviewer Agent | script Bash + Jenkins + `claude -p` + Bedrock IRSA | siap (koreksi: bukan service) |
| M10.3c | its runbooks | `docs/runbook/*` (5 file), deploy/rollback | siap |
| M10.3d | survey findings | usefulness 3.69, trust 3.23 | siap |
| M10.4a | MCP: AGS API | search → describe → run, write butuh consent, `MCP_READ_ONLY` | siap |
| M10.4b | MCP: Extend SDK | search/describe symbols, `readOnlyHint` | siap |
| M10.4c | MCP: Unity dan Unreal | dari spec Confluence; gagal di mcp v2 | siap (repo tidak di workspace) |
| M10.4d | MCP: Jev | classifier `pTrue`, calibration error 0.080 | siap (repo tidak di workspace) |
| M10.4e | AI Plugins (ab-external-marketplace) | `content/` → Claude Code, Codex, Cursor, Kiro, opencode + generic; gate uv sync, audit, pytest, compile | siap (koreksi: 5 target + generic) |
| M10.5a | llm-wiki | writer/reviewer, namespace gate | siap |
| M10.5b | memory service | `wiki_memory_*` | siap |
| M10.5c | KBOF | plugin `ags-kbof` deprecated, diganti monorepo | siap (arti singkatan tidak ditemukan) |
| M10.5d | log analyzer | Cowork → Assistant; M1/M2 selesai, belum live | siap (koreksi) |
| M10.5e | alert analyzer | 3 project Assistant, SC durable ingress, stage S0–S4; PR migrasi belum merged | siap (koreksi) |
| M10.5f | cost per environment | log analyzer ±$0.18/error trace, $4.76 untuk 3 jam di foundations-justice-prod | siap (koreksi: satu sampel, angka alert tidak konsisten) |
| M10.6a | prompt-injection hardening | audit 2026-09-25 (`allowedTools` tidak membatasi di `bypassPermissions`), quarantine spike, blast radius external vs internal | siap |
| M10.6b | read-only by default | `run_ags_api` GET/HEAD, `MCP_READ_ONLY`, `readOnlyHint` | siap |
| M10.6c | secrets | IRSA, env allowlist (`SDK_ENV_ALLOWLIST`, `buildWorktreeEnv`) | siap |
| M10.6d | the NDA rule | "Configuration stop point" konsol di konten plugin + keputusan C# SDK platform NDA | siap (koreksi: tidak ada dokumen bernama itu) |
| M10.6e | usage telemetry | PostHog di AGS API MCP | siap |
| M10.6f | Bedrock comparison | tabel harga/skor; A/B Sonnet 5.0 medium $1.89 vs $5.22 | siap |
| Do | ags-assistant lokal + 1 eval case + 1 skill | `ags-docs-search` via Bedrock profile `code-reviewer-agent-dev`; eval DOCS-01 (Cloud Save 1 MB); skill `add-promptfoo-eval`; keduanya satu PR ke ags-assistant dari branch `feat/docs-search-eval-skill` | selesai 2026-12-08: A (session 1/2, 73 s, $0,23), B (DOCS-01 lulus, break run gagal di `exact_value`), C (skill dimuat untuk prompt eval, tidak untuk prompt Jest), D (PR #316 open, commit `adcee718` + `3633012c`; review AI-reviewer ditanggapi di `ce8ca5c6`). Panduan: [`m10-do.md`](m10-do.md) |
| Prove | Prove | sketsa hubungan AI tool + skill dan eval dalam PR | selesai 2026-12-08: Confluence 5287215107 "10. How Our AI Tools Connect" (sketsa + tabel koneksi + hasil eval) dan PR #316 (open). Sumber: [`m10-prove.md`](m10-prove.md) |
| Meet | Meet | | dilewati (keputusan user 2026-12-08) |

## Materi

| Artifact | Isi |
| --- | --- |
| [Hub M10](https://claude.ai/artifact/CAFg7yQXRrFN42xqf6AUZV) | **Mulai di sini.** Tabel teks program → 31 pelajaran, delapan koreksi teks program, sumber kode vs dokumen |
| `m10-1.html` | M10.1 AGS Assistant: 4 pelajaran |
| `m10-2.html` | M10.2 Teammate: 6 pelajaran |
| `m10-3.html` | M10.3 Support Coordinator dan Code Reviewer Agent: 4 pelajaran |
| `m10-4.html` | M10.4 MCP server dan AI Plugins: 5 pelajaran |
| `m10-5.html` | M10.5 Knowledge dan analyzer: 6 pelajaran |
| `m10-6.html` | M10.6 Safety dan pilihan model: 6 pelajaran |

## Koreksi teks program

1. AI Plugins dikompilasi ke lima target (Claude Code, Codex, Cursor, Kiro, opencode) plus satu format generik.
2. Teammate on Assistant dan Hosted Teammate sudah dibangun dan dites, tetapi belum di-deploy.
3. "Moving onto the Assistant": log analyzer belum punya project di Assistant; alert analyzer sudah punya tiga project, tetapi PR migrasinya belum merged.
4. Biaya per environment baru punya satu pengukuran (log analyzer); angka alert analyzer di dokumen PoC tidak konsisten.
5. KBOF = plugin `ags-kbof`, sudah deprecated. Arti singkatannya tidak tertulis di sumber yang terbaca.
6. Tidak ada dokumen bernama "NDA rule"; bentuk nyatanya "Configuration stop point" untuk PSN/Xbox/Nintendo.
7. Code Reviewer Agent bukan service, tetapi script Bash yang menjalankan Claude Code di pod Jenkins.
8. Support Coordinator ditulis Go menurut spec; repo-nya belum di-clone, jadi belum dicek dari kode.

## Sumber terkunci

| Sumber | Versi |
| --- | --- |
| `ags-pseudo-monorepo` | `9495e22` |
| `extend/ags-assistant` | `de73097` |
| `extend/code-reviewer-agent` | `0491ff4` |
| `extend/ags-api-mcp-server` / `extend/extend-sdk-mcp-server` | `33cab4e` / `e79317a` |
| `observability/internal-observability-lgtm` (handoff alert analyzer) | `496524e1` |
| Plugin `accelbyte-ai-plugins` (marketplace terpasang) | `0.11.0` (`ac2f90a`) |
| Plugin `ags-kbof` (cache) | `0.6.41` |

Confluence: Assistant 4159668340; Teammate on Assistant 00–09 5236424706, 5236260866, 5236588545, 5236293640, 5236391944, 5236621334, 5236391966, 5236457497, 5237243977, 5236850825; Hosted Teammate 00 5217517576; Support Coordinator 3814522945, 4419747842; Code Reviewer Agent 5165613059, 5185208322, 5219483651, 5140054017; Jev 5171249156; Unity/Unreal MCP 5147131925, 5149327362; usage telemetry 5222400018; AI Plugins (CLI-56) 5100601347; llm-wiki 5049778186, 5062950926; memory service 5014126594; log analyzer 5238652933, 5239472131; alert analyzer 5270110209; prompt injection 5135892482, 5190778882; Bedrock 5164367920; C# SDK platform NDA 4961337357.

## Belum diverifikasi

- Arti singkatan KBOF.
- Bahasa Support Coordinator dari kode (repo tidak di workspace).
- Repo Jev, Unity MCP, Unreal MCP, llm-wiki, memory service, Hosted Teammate, dan sumber `ab-external-marketplace`: semua dijelaskan dari spec Confluence.
- Deployment hosted AGS API MCP memakai `MCP_READ_ONLY=true` atau tidak.
- IAM errorCode 20022 = `TokenIsNotUserToken` (`core/justice-iam-service/pkg/event/constant.go:2337`), tetapi client RPS Arena menampilkannya sebagai "Your session expired" (`apps/client/src/panels/account.ts:70`). Belum diperbaiki.
- ags-assistant `tests/setup.ts` tidak menetralkan `ALLOWED_PROJECT_IDS`, jadi Jest test yang memanggil `ai.prompt()` gagal di mesin yang `.env`-nya mengisi variabel itu. `delete process.env.X` di setup juga tidak melindungi dari `.env`, karena `dotenv.config()` di `src/tracing.ts` mengisinya lagi; yang aman adalah memberi nilai kosong. Calon PR terpisah, tidak masuk PR Do M10.
