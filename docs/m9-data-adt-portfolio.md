# M9 · Data, ADT and the rest of the portfolio

Checklist untuk menyelesaikan M9 New Engineer Program. Tracker: Notion → database **Checklist**, item M9 di kolom `Dzakwan`.

**Goal M9:** close the remaining gaps in your product map.

## Status

Materi Learn (2026-12-04): satu pelajaran per sub-poin program, tiga halaman dalam satu artifact.

| Kode | Sub-poin program | Pelajaran | Status |
| --- | --- | --- | --- |
| M9.1a | telemetry → Kafka | `POST /game-telemetry/v1/protected/events`, body PascalCase, identitas dari token, topic `analytics_game_telemetry.<realm>.all_events` | siap |
| M9.1b | the AIS connectors | `analytics-kafka-connect` dan `ais-connector` ke landing S3 per 15 menit | siap (koreksi: connector bukan legacy) |
| M9.1c | legacy AIS | `ais-etl-pipeline` ke Aurora Clarity, Superset lewat `ais-core-api-service` | siap |
| M9.1d | analytics-etl-v2 | scope topic/event, Bronze `raw_events` Iceberg, CronJob `10 * * * *` | siap |
| M9.1e | analytics-dbt | `stg_*`/`int_*`/`agg_*`, `agg_daily_active_users.sql` | siap |
| M9.1f | analytics-metrics-api | katalog chart, `$SCOPE`/`$RANGE`/`$FILTERS`, `TestCatalog` | siap (run nyata: PASS; chart tambahan → 2 error, lalu 1, lalu PASS) |
| M9.1g | athena-facade-api | reserve $0,05, rekonsiliasi metering worker, lifetime vs monthly, 429 `QUOTA_EXCEEDED` | siap |
| M9.1h | AI Analytics | MCP server + AFS, context, `POST /queries` kena quota | siap (MCP server tidak ada di workspace) |
| M9.2a | v1 crash pipeline | data-service → S3 + Kafka → decoder + symbol → crashreporter → Hub | siap (run nyata: decoder pada `ue4crash.bin`) |
| M9.2b | v2 adt-core-service | satu service, IAM AGS, tenant namespace, decode di dalam request | siap (clone `42e9697`) |
| M9.2c | /feature, /improve, /bug | `/feature` 0-8, `adt-fixer` untuk tiket, `/improvement:*` | siap (koreksi: `/bug` dan `/improve` dihapus 2026-12-01) |
| M9.3a | Admin Portal: LLMS.md | layout repo, aturan `LLMS.md`, 7 langkah modul, contoh Achievements, BFF | siap |
| M9.3b | Admin Portal: modules-sdk | codegen dari `swaggers.json`, halaman → hook → SDK → `core/justice-achievement-service` | siap |
| M9.3c | Customer Portal | organization, project, event (Google Calendar), API internal vs organization user | siap |
| M9.3d | Docs portal | Docusaurus, `i18n/ja`, `check-ja-sync`, `sync-content.mjs`, `/sync-japanese-translations` | siap |
| Do | Pick two | kirim telemetry event dan temukan di hilir; tangkap crash di ADT; tambah chart + `TestCatalog`; ikuti satu halaman Admin Portal ke `core/` | panduan siap (2026-12-07): [`m9-do.md`](m9-do.md), opsi telemetry ke hilir (sampai Silver, selesai hari yang sama; chart GSE opsional keesokan hari) + halaman Statistics ke core. Belum dijalankan |
| Prove | Prove | product map M1 yang diperbarui, kesalahan minggu pertama ditandai | selesai (2026-12-07): Confluence [5283610626](https://accelbyte.atlassian.net/wiki/spaces/AI/pages/5283610626) "09. My AGS Product Map, Corrected", sumber [`m9-prove.md`](m9-prove.md) + `m9-prove/product-map.png`, 6 koreksi (2 salah, 4 kurang) |
| Meet | Meet | tim Analytics atau ADT | belum |

## Materi

| Artifact | Isi |
| --- | --- |
| [Hub M9](https://claude.ai/artifact/P8iT6aWEE5V4jgxjKE8x4w) | **Mulai di sini.** Tabel teks program → pelajaran, lima koreksi teks program |
| `m9-1.html` | M9.1 Analytics: 8 pelajaran + rantai satu event + ringkasan AIS onboarding |
| `m9-2.html` | M9.2 ADT: 3 pelajaran |
| `m9-3.html` | M9.3 Portfolio: 4 pelajaran |

## Run nyata (2026-12-04, salinan di scratchpad, monorepo tidak diubah)

- `analytics-metrics-api`: `go test ./internal/charts -run TestCatalog` PASS. Chart `users/daily-active-users-rps` tanpa `$RANGE` → `$RANGE present false, Whole false` + `52 charts, want 51`; dengan `$RANGE` → hanya error jumlah; jumlah diubah ke 52 → PASS.
- `avengers-crashdecoder-processor`: `go build ./cmd/crashbin-decoder`, decode `tests/ue4crash.bin` → 7 file (minidump, CrashContext, log, video h264/vtt, DxDiag, CRC ini); `ErrorMessage` "Integer divide-by-zero - code c0000094".

## Sumber terkunci

| Sumber | Versi |
| --- | --- |
| `ags-pseudo-monorepo` | `9495e22` |
| `analytics-game-telemetry` | `d28d65c` |
| `analytics-kafka-connect` | `e8b80cf` |
| `ais-connector` / `ais-core-api-service` / `ais-etl-pipeline` | `928c25b` / `48f5a08` / `3224722` |
| `analytics-etl-v2` / `analytics-dbt` / `analytics-metrics-api` | `b46de7c` / `4999aab` / `23bd928` |
| `athena-facade-api` | `596719e` |
| `avengers-data-service` / `avengers-crashdecoder-processor` / `avengers-crashreporter-service` | `e3551c7` / `b8ef7e4` / `c17e1f0` |
| `accelbyte/adt-core` (clone read-only) | `5946a1e` (2026-12-04) |
| `accelbyte/adt-core-service` (clone read-only) | `42e9697` (2026-12-04) |
| `web/justice-adminportal-website` | `cb8ee8bcd1` |
| `core/justice-achievement-service` | `84fcc6f` |
| `web/internal-customer-portal` / `internal-customer-database-integration` | `9ca703db` / `6d47647` |
| `ags-docs/accelbyte-documentation` | `697f2aecb` |

Confluence: AN 3161133095 (AIS onboarding), 5115445255 (ETL v2), 5164302339 (Metrics v2), 5244125260 (dw0 comparison), AI 4834557960 dan 4972806183 (Athena Facade), devex 5196939265 (ADT how the team ships, versi lama), 5196841007 (v1 crash pipeline), 5197004801 dan 5196840962 (v2), 5149982724 (SDK how-to), 5273550914 (runbook Private Cloud), 4710629812 dan 3319595057 (Customer Portal), DOCTEAM 2517074009 (docs-as-code).

## Pertanyaan terbuka (tidak wajib, tidak ditanyakan)

1. ~~(etl-v2) single topic vs per-event topic~~ Terjawab 2026-12-07: internal memakai topic per event, misalnya `analytics_game_telemetry.internal.foundations.analyticsHeartbeat` di log `analytics-connector-worker`.
2. (ADT v1) `KAFKA_TOPIC_CRASH` default `blackbox-crash` di crashreporter-service vs `avengers-crash` di data-service dan decoder.
3. (adt-core) `AGENTS.md` menulis base branch `main` untuk `adt-core-service`; remote hanya punya `master` (2026-12-04).
4. (Confluence devex) Halaman 5196939265 dan 5197004801 masih menjelaskan `/bug`, `/improve`, hook `check-comment-density.js`, `contract-guardian`, dan v2 "tanpa Kafka, tanpa symbolication". Semuanya sudah berubah.
5. (Admin Portal) `Achievement.ts:22-32` menukar UPDATE dan DELETE pada `adminCanDeleteAchievement` / `adminCanUpdateAchievement`.
6. (kafka-connect) README menyebut alert Slack, tetapi tidak ada kode yang membaca `SLACK_URL`.
7. (AIS onboarding) Halaman AN 3161133095 belum menyebut lakehouse; daftar repo-nya basi.
8. (AI Analytics) Tabel mana yang di-query model (landing `telemetry_s3_athena_internal` atau mart lakehouse) belum diverifikasi.
9. (social) Di internal, `/social` dilayani modulith `ags-online-go` (port Go `justice-social-go-service`, `/social/version` 1.1.0, gitHash `ab60d01`), bukan Java `justice-social-service` 4.5.4. `/version` tetap memakai nama Java. Environment mana lagi yang sudah pindah belum dicek.
10. (analytics-dbt) Mart GSE (`agg_daily_gse_resource_stats`) hanya dibangun job daily 00:30 UTC, jadi chart GSE di Admin Portal tertinggal sampai satu hari.
