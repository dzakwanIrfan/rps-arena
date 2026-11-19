# Checklist Admin Portal: Phase 1 sampai 6

Semua di namespace sandbox `dzakwan-rpsarena`. Nama dan nilai harus persis; namanya juga tercatat di `packages/shared/src/ags-config.ts`.

**Status 2026-11-18: semua item terpasang lewat `pnpm ags:setup`** ([scripts/ags-setup.mjs](../scripts/ags-setup.mjs)). Skrip itu adalah sumber kebenaran: idempotent, dry-run secara default, dan `--apply --namespace <sandbox>` untuk memasang. Checklist di bawah tetap berguna untuk melihat hasilnya di Admin Portal.

Temuan saat memasang:

- `rps-web` adalah IAM client "Default Game Client" (`13ea…`). Redirect URI-nya sekarang `http://127.0.0.1,http://localhost:5173/callback`; IAM menerima daftar dipisah koma. Override access token 300 detik wajib disertai override refresh token (errorCode 20002); refresh token diset 86400 detik.
- `rps-backend` adalah "Trusted Backend Tool" (`d2bc…`). Namespace ini **menolak permission kustom** ("Invalid custom permission", 20002). Permission diberikan sebagai **modul** (`modulePermissions`), dan aksi yang dipilih berlaku untuk semua resource di satu grup. Katalognya: `ags iam client-config list-permissions`. Tabel resource di bawah tetap menjelaskan apa yang dibutuhkan; kolom "Modul" menunjukkan grup yang benar-benar dipasang.
- Permission baru hanya ikut di token server yang baru. Backend yang sedang berjalan menyimpan token lama di cache (sampai ±80% masa berlaku), jadi restart backend setelah mengubah permission.

## Phase 1: IAM

- [x] IAM Clients → `rps-web` → override masa berlaku access token menjadi **300 detik** (khusus dev, agar refresh token teruji).
- [x] IAM Clients → `rps-web` → Redirect URI persis `http://localhost:5173/callback`.

## Phase 3: Session dan Matchmaking

- [x] Session template `rps-party`: type **None**, joinability **Invite Only**, max players **4**, Text Chat **on**.
- [x] Session template `rps-duel`: type **None** (kalau match pool menolak None, pakai **P2P**), min players **2**, max players **2**, Auto Join **on**, Text Chat **on**, invite timeout **60** detik, inactive timeout **60** detik.
- [x] Matchmaking ruleset `rps-1v1`:

  ```json
  { "alliance": { "min_number": 2, "max_number": 2, "player_min_number": 1, "player_max_number": 1 }, "auto_backfill": false }
  ```

- [x] Match pool `rps-quick`: ruleset `rps-1v1`, session template `rps-duel`.

## Phase 4: Gameplay otoritatif

Permission IAM client `rps-backend`:

| Resource | Aksi | Dipakai untuk |
| --- | --- | --- |
| `NAMESPACE:{namespace}:SESSION:GAME` | Read | membaca member game session sebelum menerima pilihan |
| `ADMIN:NAMESPACE:{namespace}:NOTIFICATION` | Create | mengirim hasil match ke kedua pemain lewat Lobby |

Modul terpasang: Session / Game Session [Read] (ikut mencakup `ADMIN:...:SESSION:GAME` Read) · Lobby / Notification [Create].

## Phase 5: Progression

- [x] Statistic `rps-wins`: Set By **Server**, **Increment Only**, min **0**, default **0**.
- [x] Statistic `rps-matches`: Set By **Server**, **Increment Only**, min **0**, default **0**.
- [x] Leaderboard v3 `rps-wins-alltime`: stat `rps-wins`, **All Time**, urutan **descending**.
- [x] Achievement `first-win`: incremental, stat `rps-wins`, goal **1**.
- [x] Achievement `ten-wins`: incremental, stat `rps-wins`, goal **10**.

Permission IAM client `rps-backend`:

| Resource | Aksi | Dipakai untuk |
| --- | --- | --- |
| `ADMIN:NAMESPACE:{namespace}:STATITEM` | Update | menaikkan `rps-wins` dan `rps-matches` dalam satu panggilan bulk |
| `ADMIN:NAMESPACE:{namespace}:USER:{userId}:CLOUDSAVE:RECORD` | Read, Update | player record `rps-history` dan admin record `rps-integrity` (backend hanya GET dan PUT; PUT membuat record bila belum ada) |

Modul terpasang: Statistics / User's Statistics Value [Update] · Cloud Save / Player Records [Read, Update].

## Phase 6: Ekonomi

- [x] Virtual currency `RPSC` (desimal 0).
- [x] Draft store → daftarkan App bertipe **Game** (syarat In-Game Item) → kategori `/skins` → item `skin-rock-gold`: In-Game Item, **Durable**, purchase limit **1**, harga **50 RPSC** → **Publish**. ID published store berbeda dari draft.
- [x] Harga RPSC diisi di **region default** store (client tidak mengirim `region`, jadi lookup item dan order memakai region default). Cek: `node scripts/e2e-store.mjs` menampilkan `skin offer listed by SKU`.
- [ ] Katalog skin per move (ADR 006). Delapan item baru di kategori `/skins`, semuanya In-Game Item, Durable, purchase limit 1, lalu **Publish**. Nama dan harganya ada di `SKIN_CATALOG` (`scripts/ags-setup.mjs`):

  | Move | Item | Harga |
  | --- | --- | --- |
  | Rock | `skin-rock-moss` | 30 RPSC |
  | Rock | `skin-rock-geode` | 80 RPSC |
  | Paper | `skin-paper-map` | 30 RPSC |
  | Paper | `skin-paper-leaf` | 50 RPSC |
  | Paper | `skin-paper-plane` | 80 RPSC |
  | Scissors | `skin-scissors-garden` | 30 RPSC |
  | Scissors | `skin-scissors-gold` | 50 RPSC |
  | Scissors | `skin-scissors-crab` | 80 RPSC |

  Cara tercepat: `pnpm ags:setup` (dry-run), lalu `pnpm ags:setup --apply --namespace <sandbox>`.

Permission IAM client `rps-backend`:

| Resource | Aksi | Dipakai untuk |
| --- | --- | --- |
| `ADMIN:NAMESPACE:{namespace}:USER:{userId}:WALLET` | Update | kredit hadiah kemenangan ke pemenang |
| `ADMIN:NAMESPACE:{namespace}:USER:{userId}:ENTITLEMENT` | Read | memastikan skin yang dipakai benar-benar dimiliki |

Modul terpasang: Platform Store / Wallet [Update] · Platform Store / Entitlement [Read]. Grup Wallet dengan Update ikut mencakup `WALLET:CONFIG`; ini lebih luas dari kebutuhan dan tidak bisa dipersempit di model modul.

Tidak perlu permission tambahan untuk telemetry: endpoint `POST /game-telemetry/v1/protected/events` hanya butuh token yang valid.

## Phase 9: AMS (ADR 007)

Dikerjakan user. Saya memverifikasi read-only dan menjalankan dry-run. Urutannya penting.

- [ ] **AMS account.** Admin Portal → namespace game `dzakwan-rpsarena` → AMS → isi nama akun (misalnya `rps-arena`) → Create. Kalau menu AMS tidak muncul, aktifkan dulu di namespace studio `dzakwan` (AMS → Start Free Trial). Cek: `ags ams account get --namespace dzakwan-rpsarena`.
- [ ] **IAM client `rps-ds`**, untuk dedicated server di VM AMS:
  - type **Confidential**, grant **Client Credentials** saja;
  - permission tidak perlu dipilih manual: `pnpm ags:setup --apply` memasang modul yang sama persis dengan `rps-backend`.
- [ ] **IAM client `rps-ams-tools`**, hanya untuk mesin dev:
  - type **Confidential**, grant **Client Credentials**;
  - `ags:setup` memasang modul AMS / Dedicated Server Toolkit [Create, Update] untuk upload, ditambah AMS / Watchdogs [Create] untuk registrasi `amssim`;
  - di model modul, Toolkit [Create, Update] ikut mencakup pembuatan dan perubahan fleet. Itu lebih luas dari `AMS:UPLOAD` saja, sama seperti kasus Wallet di Phase 6.
- [ ] **File env lokal**: tambahkan `AB_DS_CLIENT_ID`, `AB_DS_CLIENT_SECRET`, `AB_AMS_TOOLS_CLIENT_ID`, `AB_AMS_TOOLS_CLIENT_SECRET`, **tanpa** prefiks `VITE_`. Secret hanya muncul sekali di Admin Portal, jadi salin langsung ke file env. Cek: `pnpm check:env`.
- [ ] **Template dan pool:** `pnpm ags:setup` (dry-run), lalu `pnpm ags:setup --apply --namespace dzakwan-rpsarena`. Yang dibuat:
  - template `rps-duel-ams` (DS, sumber AMS, claim key `rps-arena-v1`, region yang dipilih);
  - pool `rps-quick-ams`;
  - permission modul kedua client baru.
- [ ] **QoS** aktif untuk region fleet: AMS → QoS. Perintahnya disiapkan setelah `ags ams info list-regions`.
- [ ] **Upload:** `pnpm ams:package`, lalu `pnpm ams:upload`. Image `rps-arena-ds-<versi>-<sha>` muncul di AMS → Images.
- [ ] **Fleet `rps-arena-ds`** (production):
  - 1 region, instance terkecil, min 0, buffer 1, max 2;
  - satu port **TCP** bernama `default`;
  - command line `-dsid=${dsid} -port=${default_port} -watchdog_url=${watchdog_url}`;
  - claim key `rps-arena-v1`;
  - timeout: creation 120 s, session 600 s, unresponsive 60 s;
  - sampling log: sukses 100%, crash 100%.

  Payload disiapkan oleh `pnpm ams:fleet` (dry-run).
- [ ] **Setelah E2E cloud lulus:** nonaktifkan fleet (keputusan biaya). Image tetap disimpan agar fleet bisa diaktifkan lagi.

Batas yang perlu diingat:

- Buffer 0 dan min 0 berarti tidak ada server siap, sehingga setiap klaim gagal.
- Fleet yang aktif dengan buffer 1 berarti satu VM menyala dan ditagih.
- Satu namespace hanya boleh punya 10 registrasi DS lokal.
