# M4 · Multiplayer and AMS

Checklist untuk menyelesaikan M4 New Engineer Program. Tracker: Notion → database **Checklist**, item M4 di kolom `Dzakwan`.

**Goal M4:** run one match end to end: matchmaking → session → dedicated server.

## Status

| Item | Tipe | Isi | Status |
| --- | --- | --- | --- |
| Persiapan | Setup | sync `fleet-commander`, `armada-watchdog`, `armada-core-api`, `justice-matchmaking-v2`; `ags auth login` | belum (repo belum ter-clone, sesi CLI kedaluwarsa pada 2026-11-25) |
| M4.1 | Learn | Session templates; matchmaking v2 (rulesets, pools, tickets, backfill); DS Hub; P2P vs DS hosting | |
| M4.2 | Learn | AMS: fleets, regions, buffers, images, watchdog protocol, Fleet Commander | |
| M4.3 | Learn | `docs/groups/ams.md` dan AMS Product Roadmap | |
| M4 Do | Do | Tutorial Byte Wars AMS untuk satu engine: build, `ags ams upload`, buat fleet, claim, matikan fleet | |
| M4 Prove | Prove | Demo singkat: ticket menghasilkan session yang di-claim dedicated server | |
| Meet | Meet | Tim AMS atau Solution Architect untuk hosting | |

## Materi

| Artifact | Isi |
| --- | --- |
| [Peta Multiplayer AGS](https://claude.ai/artifact/WviDBMdxReUXfPt56AUzRX) | Hub: satu Quick Match AMS dalam 10 langkah (swimlane), siapa memiliki apa, tempat melihat setiap bagian |
| [Dari Ticket ke Session](https://claude.ai/artifact/KnNuVChjVBF48Wf9e3Dj2h) | M4.1: tiga template RPS Arena, ticket langkah demi langkah, matematika `alliance`, backfill, DS Hub (push vs polling), P2P vs DS, notifikasi, 6 pertanyaan studio |
| [Hidup Dedicated Server](https://claude.ai/artifact/6mDoaEeG6K1YTuvf2dTWjc) | M4.2: image, isi fleet vs default docs, buffer selama dua match, state dan timeout, watchdog protocol, Fleet Commander, 11 jebakan nyata, 6 pertanyaan studio |
| [Membaca Peta AMS](https://claude.ai/artifact/CfGAegNqbSNEZiWmKUbExJ) | M4.3: dua lapis AMS, 24 repo dikelompokkan, dari gejala ke repo, 5 drift dokumen, target baca CLAUDE.md, fitur roadmap (tanpa angka bisnis) |

Link file di dalam artifact terkunci ke commit:

| Repo | Commit |
| --- | --- |
| monorepo | `9495e22` (`docs/groups/ams.md` terakhir diubah `d20369a`) |
| `justice-session-service` | `e4d7d3c5` |
| `justice-ds-hub-service` | `7011f8d` |
| `ags-multiplayer-go` | `a4b1f72` |
| `justice-api-specification` | `b30dff2` |
| `justice-codegen-sdk-spec` (AMS OpenAPI) | `641e1e67` |
| `ams-samples` (GitHub) | `c94b594` |
| RPS Arena | `5cfe54e` |

---

## Persiapan

- [ ] Sync repo M4 di `~/projects/ags-pseudo-monorepo` (Node dari nvm):
  ```bash
  node sync-repos.ts --only fleet-commander,armada-watchdog,armada-core-api,justice-matchmaking-v2
  ```
  Tiga repo pertama ada di GitLab (`accelbyte/justice/armada`), yang terakhir di Bitbucket. Kalau akses GitLab ditolak, catat sebagai temuan dan minta akses lewat mentor. Setelah sync, bagian "Membaca CLAUDE.md" di M4.3 bisa diganti dari daftar target menjadi ringkasan dengan file:line.
- [ ] Login CLI dengan profile **default** (domain game): `ags auth login`. Perintah di langkah M4.1 dan M4.2 hanya membaca (`session templates get`, `matchmaking match-pools get`, `ams fleets list`, dan lainnya; dicek dengan `ags describe`).

## Catatan

- Fleet AMS RPS Arena dinonaktifkan setelah verifikasi 2026-11-19 (ADR 007). Langkah M4.2 tidak menyalakannya; demo Prove dengan `node scripts/e2e-ams.mjs --cloud` butuh fleet aktif, yang ditagih per VM.
- `docs/admin-portal-checklist.md` bagian Phase 9 belum dicentang dan timeout-nya (creation 120, session 600) berbeda dari yang dikirim `scripts/ams-fleet.mjs` (300/3600/1800/60/60). Sumber nilai yang benar adalah script.
- Kandidat PR dokumen (detail di M4.3): `core.md:388-390` menyebut `armada-core-api` padahal Session memanggil Fleet Commander; `justice-session-service/README.md:194` salah label; nama topic di `justice-ds-hub-service/docs/tech_spec/USE_CASES.md` berbeda dari kode Session; `ams.md` tidak menjelaskan jalur Session → Fleet Commander; sample `ams-samples` menamai port `default_port`.
- Belum dicek: arti `timeout.claim` 0 (default docs), perilaku retry Session selama `amsClaimTimeoutMinutes`, interval heartbeat resmi (docs publik 15 s, Confluence 2024 "paling lama 30 s").
