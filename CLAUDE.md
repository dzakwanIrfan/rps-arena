# RPS Arena: studi kasus AccelByte Gaming Services (AGS)

Proyek belajar satu malam milik junior developer AccelByte: game suit (gunting–batu–kertas) 1v1 berbasis web untuk memahami AGS end-to-end. **Pemahaman lebih penting daripada kecepatan.**

- Status fase: `docs/progress.md`. Konteks environment pribadi (tanpa secret): `CLAUDE.local.md`.

## Arsitektur: tiga zona kepercayaan

| Zona | Lokasi | Identitas AGS | Boleh | Tidak boleh |
| --- | --- | --- | --- | --- |
| 1 · Game client | `apps/client` (React + Vite) | Public IAM client `rps-web`; token pemain lewat Authorization Code + PKCE | Aksi atas nama pemain sendiri: Lobby, party, match ticket, baca data, order virtual currency, telemetry | Menyimpan secret; menulis stat, saldo wallet, hasil match |
| 2 · Backend "DS-lite" | `apps/server` (Fastify) | Confidential IAM client `rps-backend`; token server lewat client_credentials | Menentukan pemenang; update stat; kredit wallet; record Cloud Save server; cek kepemilikan item | Mempercayai `userId`, harga, atau kepemilikan dari body request |
| 3 · AGS | Layanan terkelola | IAM, Lobby, Session, Matchmaking v2, Statistics, Leaderboard, Achievement, Cloud Save, Platform, Game Telemetry, Extend | Sumber kebenaran; Lobby adalah bus notifikasi | — |

Aturan emas: **client meminta, server dan AGS memutuskan.** Pilihan pemain hanya dikirim lewat `POST /matches/:sessionId/moves` dan disimpan di memori backend sampai match selesai, karena session attributes terlihat oleh semua member.

Di produksi, backend DS-lite menjadi dedicated server di AMS (diklaim Session lewat claim key) atau Extend Service Extension.

## Tech stack

- Node.js ≥ 22, pnpm workspace, TypeScript `strict` di semua paket.
- Client: React + Vite; `@accelbyte/sdk` + paket per layanan `@accelbyte/sdk-*` (iam, basic, lobby, session, platform, cloudsave, achievement, dst.).
- Server: Fastify dengan JSON schema validation; `jose` untuk verifikasi JWT; `fetch` bawaan Node untuk REST AGS yang tidak ada di SDK.
- Tes: Vitest. Tooling: AGS CLI (`ags`), AccelByte AI plugin (skill `ags` dan `ags-extend`) bila terpasang.

## Struktur folder

```text
apps/client/src/ags/       sdk.ts, auth.ts, lobby.ts, session.ts, matchmaking.ts, progression.ts, commerce.ts, telemetry.ts
apps/client/src/panels/    satu panel UI per pilar: Account, Social, Match, Progress, Store, Log
apps/client/src/audio/     audioManager.ts (satu-satunya pemegang AudioContext), settings.ts, cues.ts (19 cue), motif.ts, music.ts + bgm.ts (BGM dua layer), director.ts (event game → cue, dipasang installDirector.ts), bank.ts, synth/ (DSP murni), useAudio.ts (ADR 014); Sound board di dev/SoundBoard.tsx
apps/client/src/components/ ui/ (primitif Pixel*), pixel-art/ (sprite SVG); plus shell/, state/, styles/ (UI v2, dibuat bertahap)
apps/server/src/ags/       serverToken.ts, agsFetch.ts, wrapper per layanan
apps/server/src/plugins/   auth.ts (verifikasi JWT pemain)
apps/server/src/routes/    health.ts, me.ts, matches.ts
apps/server/src/services/  match.ts, progression.ts, economy.ts
packages/shared/src/       ags-config.ts (kode stat, template, pool, SKU), types.ts, telemetry-events.ts, liars.ts
extend/                    tiga app Extend Go untuk Liar's Table (ADR 009): rps-house-rules, rps-liars-table, rps-table-treasurer; tes: pnpm extend:test
scripts/                   check-env, ags-smoke, ags-call, scan-secrets (tidak pernah mencetak secret)
docs/                      progress.md, journal.md (milik user), adr/
.claude/                   settings.json, hooks/guard-secrets.mjs, rules/
```

## Perintah

| Perintah | Kegunaan |
| --- | --- |
| `pnpm dev` | client di :5173 dan server di :3001 |
| `pnpm play` | dua jendela game, login otomatis sebagai test user 1 dan 2; satu layar dibagi dua tepat, dua monitor satu jendela per monitor (`--layout auto\|split\|monitors\|manual`, `--users 1,3`, `--debug`, `--reduced-motion`, `--audio 1\|2\|both\|none`, default jendela 1 saja yang bersuara); menyalakan `pnpm dev` bila perlu; Ctrl+C sign out kedua akun |
| `pnpm typecheck`, `pnpm test`, `pnpm lint` | wajib hijau sebelum checkpoint |
| `node scripts/e2e-profile.mjs` | profil sebagai test user 3: look, display name, form keamanan tanpa submit, kode teman; selalu mengembalikan nilai awal |
| `node scripts/e2e-audio.mjs` | audio sebagai test user 3: tanpa AudioContext sebelum klik, `running` setelah klik pertama, Test sound, popover, Mute tersimpan, nol file audio |
| `pnpm check:env` | validasi `.env` tanpa menampilkan secret |
| `pnpm smoke` | JWKS + token server `rps-backend` |
| `pnpm smoke --user 1` | siklus token test user: login, refresh, `/users/me`, revoke |
| `node scripts/ags-call.mjs GET <path> --as server` | panggil REST AGS sebagai backend; token tidak dicetak |
| `node scripts/ags-call.mjs GET <path> --as user:1` | panggil REST AGS sebagai test user; `{namespace}` dan `{userId}` diganti otomatis |
| `pnpm scan:secrets` | wajib sebelum setiap commit |
| `ags <service> <resource> <method> --namespace "$AGS_NAMESPACE" --format json --no-input` | cek konfigurasi AGS (read-only) |

Untuk `ags-call.mjs`, method selain GET hanya dry-run sampai ditambah `--confirm`. Untuk `ags`, perintah mutasi ditampilkan dengan `--dry-run` dulu dan tidak pernah memakai `--yes`.

## Aturan keamanan (tidak bisa ditawar)

1. Secret hanya ada di `.env` (gitignored). Jangan membaca, mengutip, menyalin, atau menebak isinya. Deny rule di `.claude/settings.json` dan hook `guard-secrets` memblokir upaya itu; jangan mencari jalan memutar.
2. Jangan pernah memberi prefiks `VITE_` pada secret. Vite memasukkan semua variabel `VITE_*` ke bundle browser.
3. Jangan mencetak access token, refresh token, atau header `Authorization` ke log, snapshot tes, atau output terminal. Tulis `<redacted>`.
4. Butuh menjalankan sesuatu yang memakai secret? Pakai skrip `pnpm` atau `scripts/*` yang memuat `.env` sendiri. Jangan `source .env`, `printenv`, `env`, atau `ags auth token`.
5. IAM client `rps-backend` memakai permission minimum. Saat 403, tambahkan satu permission spesifik (user yang mengklik di Admin Portal) dan catat di `docs/progress.md`. Wildcard dilarang.
6. Jalankan `pnpm scan:secrets` sebelum commit. Jika secret pernah muncul di output, prompt, atau commit: hentikan pekerjaan dan minta user me-rotate secret di Admin Portal.

## Standar kode SDK AccelByte

- Satu instance SDK per aplikasi di `apps/client/src/ags/sdk.ts`, dibuat dengan `AccelByte.SDK({ coreConfig: { baseURL, clientId, redirectURI, namespace } })` dari `import.meta.env.VITE_*`.
- Komponen UI tidak memanggil SDK langsung; selalu lewat modul di `src/ags/`, satu file per layanan.
- Utamakan paket `@accelbyte/sdk-*`. REST langsung hanya bila endpoint tidak ada di SDK, lewat `agsFetch()` yang menangani base URL, namespace, auth, timeout 10 detik, dan parsing error.
- Jangan menebak nama class, method, endpoint, atau permission. Cek `.d.ts` di `node_modules/@accelbyte/`, lalu `ags describe`, lalu docs.accelbyte.io. Asumsi yang belum terverifikasi diberi komentar `// VERIFY:`.
- Base URL, namespace, dan client ID berasal dari env. Nama konfigurasi AGS (stat code, template, pool, currency, SKU) hanya didefinisikan di `packages/shared/src/ags-config.ts`.
- Error AGS dibungkus menjadi `AgsError { status, errorCode, message, endpoint }`. Log `errorCode` dan endpoint, bukan header atau body sensitif.
- Client: token di memori; `code_verifier` dan `state` di `sessionStorage` hanya selama redirect login; refresh single-flight lewat interceptor SDK; setelah refresh, token baru dikirim ke Lobby.
- Server: plugin `auth` memverifikasi JWT (signature via JWKS, `exp`, claim `namespace`) di semua route kecuali `/health`. Otorisasi tambahan per route: keanggotaan session, kepemilikan item. `userId` selalu dari claim `sub`, tidak pernah dari body.
- Token server di-cache sampai ±80% masa berlakunya dan diambil secara single-flight.
- Operasi yang memberi nilai (update stat, kredit wallet, grant item) idempotent dengan `sessionId` sebagai kunci; resolve match hanya terjadi sekali.
- Pesan Lobby ditangani satu dispatcher; payload notifikasi session dan matchmaking di-decode (base64) di satu tempat; handler idempotent karena urutan notifikasi tidak dijamin.
- Request body backend divalidasi dengan JSON schema Fastify. Tidak ada `any` pada respons AGS.
- Komentar khusus: `// AGS:` menjelaskan konsep AGS, `// SECURITY:` menjelaskan keputusan keamanan, `// VERIFY:` menandai asumsi API.

## Konvensi kerja

- Jawab dalam Bahasa Indonesia. Identifier, nama file, dan komentar kode dalam English.
- Tanpa Mentor Mode (keputusan user 2026-11-20). Implement atau fix fitur: kerjakan sampai selesai dengan best practices tanpa berhenti per langkah, lalu laporkan sekali di akhir. Aturan keamanan, konfigurasi Admin Portal oleh user, dan `scan:secrets` tetap berlaku.
- Saat menjelaskan konsep: jelaskan langsung dan lengkap. Jangan menutup dengan pertanyaan cek pemahaman, kuis, teach-back, atau "coba jawab sendiri" (keputusan user 2026-11-20).
- Konfigurasi Admin Portal dikerjakan user. Kamu memberi checklist yang spesifik lalu memverifikasi secara read-only.
- Untuk mencari di kode, pakai tool Grep bawaan atau `git grep`, bukan `grep -r .` (hook memblokirnya karena ikut membaca `.env`).
- Commit kecil per checkpoint, misalnya `feat(phase-3): quick match via matchmaking v2`.
- Keputusan arsitektur dicatat di `docs/adr/NNN-judul.md` mengikuti `docs/adr/000-template.md`.
- `docs/journal.md` milik user. Kamu tidak menulis refleksinya.

## UI & Frontend Guardrails
- Setiap kali membuat, mengedit, atau merombak komponen UI, styling CSS, layout, atau microcopy, WAJIB aktifkan dan ikuti aturan dari skill `anti-slop` secara otomatis tanpa perlu diminta ulang di prompt.
- Arah visual dan design system: `.claude/rules/ui-design.md` (UI v2, 8-bit retro muted). `docs/DESIGN.md` hanya ringkasannya.
