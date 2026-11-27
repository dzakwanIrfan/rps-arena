# M4 · Multiplayer and AMS

Checklist untuk menyelesaikan M4 New Engineer Program. Tracker: Notion → database **Checklist**, item M4 di kolom `Dzakwan`.

**Goal M4:** run one match end to end: matchmaking → session → dedicated server.

## Status

| Item | Tipe | Isi | Status |
| --- | --- | --- | --- |
| Persiapan | Setup | sync `fleet-commander`, `armada-watchdog`, `armada-core-api`, `justice-matchmaking-v2`; `ags auth login` | sebagian: `justice-matchmaking-v2` ter-clone dan CLI aktif. Tiga repo AMS di GitLab ditolak ("project could not be found"), jadi akses ke group `accelbyte/justice/armada` perlu diminta (2026-11-25) |
| M4.1 | Learn | Session templates; matchmaking v2 (rulesets, pools, tickets, backfill); DS Hub; P2P vs DS hosting | |
| M4.2 | Learn | AMS: fleets, regions, buffers, images, watchdog protocol, Fleet Commander | |
| M4.3 | Learn | `docs/groups/ams.md` dan AMS Product Roadmap | |
| M4 Do | Do | Tutorial Byte Wars AMS untuk satu engine: build, `ags ams upload`, buat fleet, claim, matikan fleet | dikerjakan dengan RPS Arena (Phase 9, lihat "M4 Do dengan RPS Arena"). Mentor perlu mengonfirmasi bahwa ini boleh menggantikan Byte Wars |
| M4 Prove | Prove | Demo singkat: ticket menghasilkan session yang di-claim dedicated server | selesai 2026-11-25 (lihat "M4 Prove") |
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

## M4 Do dengan RPS Arena

Teks Do menyebut tutorial Byte Wars untuk satu engine. RPS Arena menjalankan setiap langkahnya dengan dedicated server Node.js yang mengimplementasikan watchdog protocol sendiri (`apps/server/src/ds/watchdog.ts`), bukan dengan plugin AMS dari SDK Unity atau Unreal.

| Langkah Do / jebakan | Di RPS Arena |
| --- | --- |
| build | `pnpm ams:package` → `dist/ams/rps-arena-ds-1.0.0-<sha>`; build dengan working tree dirty ditolak untuk upload |
| upload dengan `ags ams upload` | `pnpm ams:upload --confirm` memanggil `ags ams upload` dengan token client_credentials milik `rps-ams-tools`; image `rps-arena-ds-1.0.0-bef8971f` (`complete`, 2026-11-19) |
| create fleet | `pnpm ams:fleet --instance ttx1.s --apply` → fleet `rps-arena-ds-1-0-0-bef8971f`, us-east-1, min 0 / buffer 1 / max 2, claim key `rps-arena-v1` |
| claim server | Quick Match pool `rps-quick-ams` → Session meng-claim DS (2026-11-19 dan 2026-11-25) |
| turn off | `pnpm ams:fleet --deactivate --fleet rps-arena-ds-1-0-0-bef8971f --apply` |
| image tidak bisa diganti | dialami: "Image IDs cannot be changed", karena itu ada satu fleet per image |
| subdomain namespace | semua panggilan ke `https://dzakwan-rpsarena.internal.gamingservices.accelbyte.io` |
| upload butuh client-credentials | dialami: 403 saat `ags ams upload` dijalankan dengan login user |

## M4 Prove

Demo 2026-11-25, direkam otomatis. Dua Chrome headless login sebagai test user1 (tema Parchment) dan user2 (tema Slate). Frame diambil lewat screencast, lalu disusun berdampingan di bingkai yang memakai token dan font RPS Arena. Kursor 8-bit menunjukkan setiap klik, dan caption bernomor menandai 7 langkah. File di `~/Videos/rps-arena-m4-prove-2026-11-25/` (tidak di-commit):

| File | Isi |
| --- | --- |
| `rps-arena-m4-prove-2026-11-25.webm` | 46 detik, 1920×1080, 30 fps: kartu pembuka → Match server = AMS → Quick Match → match found (session `15e10f3b…d0a4`, template `rps-duel-ams`) → DS di-claim, `AVAILABLE` di `13.223.187.44:20001` → Lobby frame `OnDSStatusChanged` → kedua move `POST http://13.223.187.44:20001/.../moves` 200 → paper mengalahkan rock di dua layar → kartu hasil |
| `still-1-ds-available-user{1,2}.png`, `still-2-lobby-frames-user2.png`, `still-3-verdict-user{1,2}.png` | gambar diam dari momen kunci, di kedua tema |
| `rps-arena-m4-prove-2026-11-25-e2e.txt` | `node scripts/e2e-ams.mjs --cloud`: 8/8 OK (run pertama, DS di `44.200.242.32:20002`) |
| `v1/` | rekaman pertama (38 detik, 8 fps, kedua pemain di Parchment), disimpan sebagai pembanding |

Saat setiap rekaman dimulai, fleet sudah punya satu DS Ready (buffer 1), jadi claim langsung berhasil. Setelah sebuah duel, DS baru Ready dalam waktu sekitar 1 menit di VM yang sama (port berikutnya). Fleet dimatikan lagi setelah setiap sesi rekaman.

Temuan dari tema Slate: badge koin di status bar hampir tidak terbaca (1,46:1), karena `.statusbar__link { color: inherit }` menimpa `--on-ochre`. Sudah diperbaiki di `apps/client/src/styles/shell.css`, sekarang 7,78:1. Di Parchment bug ini tidak terlihat karena ink-nya gelap.

Temuan: `pnpm ams:fleet --instance ttx1.s --apply` gagal dengan `Failed to parse request: invalid UUID length: 6`, karena `dsHostConfiguration.instanceId` harus berisi UUID instance type, bukan nama. Dry-run tidak menangkapnya karena tidak dikirim ke server. Sekarang script mengubah nama menjadi UUID lewat `ags ams info list-supported-instances` (`ttx1.s` = `01884fee-1e9b-7b1b-b0d3-ab01420951d5`).

## Catatan

- Fleet AMS RPS Arena dinonaktifkan setelah verifikasi 2026-11-19 (ADR 007), dinyalakan lagi untuk demo Prove 2026-11-25, lalu dimatikan di hari yang sama. Langkah M4.2 tidak menyalakannya. Fleet aktif ditagih per VM.
- `docs/admin-portal-checklist.md` bagian Phase 9 belum dicentang dan timeout-nya (creation 120, session 600) berbeda dari yang dikirim `scripts/ams-fleet.mjs` (300/3600/1800/60/60). Sumber nilai yang benar adalah script.
- Kandidat PR dokumen (detail di M4.3): `core.md:388-390` menyebut `armada-core-api` padahal Session memanggil Fleet Commander; `justice-session-service/README.md:194` salah label; nama topic di `justice-ds-hub-service/docs/tech_spec/USE_CASES.md` berbeda dari kode Session; `ams.md` tidak menjelaskan jalur Session → Fleet Commander; sample `ams-samples` menamai port `default_port`.
- Belum dicek: arti `timeout.claim` 0 (default docs), perilaku retry Session selama `amsClaimTimeoutMinutes`, interval heartbeat resmi (docs publik 15 s, Confluence 2024 "paling lama 30 s").
