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

## Phase 11: Liar's Table di Extend (ADR 009)

Dikerjakan user. Saya menyiapkan dry-run dan memverifikasi read-only. Kondisi saat ditulis (2026-11-27, read-only):

- `ags csm apps list` di `dzakwan-rpsarena` masih kosong.
- `ags csm nosql get-cluster --namespace dzakwan` menjawab "cluster not found". API NoSQL merespons, tetapi belum terbukti namespace ini boleh membuat cluster (bisa jadi masih butuh allowlist).
- `pnpm ags:setup` (dry-run) hanya akan membuat dua hal baru: template `rps-table` dan pool `rps-table`.

Urutannya penting, karena template `rps-table` menunjuk ke app override. Semua perintah `ags` dijalankan dari root repo. Perintah yang mengubah sesuatu dijalankan dulu dengan `--dry-run`, lalu ulang tanpa flag itu.

### Langkah 1 · Docker

- [x] Pasang Docker Engine (panduan resmi untuk distro-mu), tambahkan user ke grup `docker`, lalu logout dan login.
- [x] Cek: `docker run --rm hello-world` berhasil tanpa `sudo`.

### Langkah 2 · Tiga app Extend

Menu di namespace `dzakwan-rpsarena`: **Extend → My Extend Apps**. Setiap jenis app punya tab sendiri: **Overridable Features**, **Service Extensions**, **Event Handler** → **Create App**.

Isi form yang sama untuk ketiganya:

| Field | Nilai | Alasan |
| --- | --- | --- |
| App Name | sesuai tabel di bawah, persis | nama dipakai di `ags-config.ts`, template session, dan URL `/ext-dzakwan-rpsarena-<nama>` |
| Description | sesuai tabel di bawah | penanda untuk orang lain di namespace |
| CPU | **300** (m) | 3 app × (300m + jatah sistem) masih muat di satu VM 2000m. Default 400m membuat ketiganya kemungkinan butuh VM kedua (VM kedua = biaya dobel) |
| Memory | **350** (MB, default) | app Go ini kecil; default cukup |
| Target CPU Utilization (advanced) | **50** (default) | tidak berpengaruh selama max replica 1 |
| Min replica / Max replica (advanced) | **1 / 1** | uji tidak butuh autoscaling, dan `TABLE_STORE=memory` hanya aman dengan satu replica |
| Opsi berbagi VM (kalau muncul di advanced) | pilih yang **shared / berbagi VM** | tiga app kecil di satu VM, ditagih satu VM-hour |

| Tab | App Name | Description |
| --- | --- | --- |
| Overridable Features | `rps-house-rules` | `Liar's Table: Session Manager override that writes the house rule (ADR 009)` |
| Service Extensions | `rps-liars-table` | `Liar's Table referee: sit, declare, lock, call (ADR 009)` |
| Event Handler | `rps-table-treasurer` | `Liar's Table treasurer: payouts, refunds, stats, history (ADR 009)` |

Catatan:

- Untuk Overridable Features, form tidak perlu tahu fitur apa yang di-override. Session Manager memanggil app ini karena template `rps-table` menyebut `appName: rps-house-rules` (langkah 8).
- Setelah Create, app berstatus belum ter-deploy. Itu normal; image datang di langkah 6.
- [x] Cek: `ags csm apps list --namespace dzakwan-rpsarena --format json --no-input --json '{}'` menampilkan tiga app.

### Langkah 3 · NoSQL (atau mode memory)

Pilihan A, NoSQL sungguhan:

- [x] Admin Portal → namespace studio **`dzakwan`** → Extend → NoSQL → buat cluster, min DCU **0,5**, max DCU **1**.
- [x] Di app `rps-liars-table` → bagian NoSQL/Database → buat database `liars_table`.
- [x] Di app `rps-table-treasurer` → buat database `table_treasury`.
- [x] Username dan password database dipilih dan disimpan sendiri (password manager). Jangan ditempel ke chat atau repo. CSM mengisinya ke app sebagai `DOCDB_*`.
- [x] Cek: `ags csm nosql get-cluster --namespace dzakwan --format json --no-input` tidak lagi "cluster not found".

Pilihan B, kalau menu NoSQL tidak ada atau butuh allowlist: lewati pembuatan cluster, lalu di langkah 5 isi `TABLE_STORE=memory` dan `LEDGER_STORE=memory`. Konsekuensinya: state meja dan ledger Bendahara hilang saat app restart. Cukup untuk uji, tidak untuk produksi.

Temuan 2026-11-27: dengan cluster Trial yang baru dibuat, `rps-liars-table` dan `rps-table-treasurer` gagal ping ke DocumentDB (`connection reset by peer`, sebelum autentikasi) lalu crash loop. App tampil DOWN, atau tertahan di "deploying replicas 75%". Konfigurasi `DOCDB_*` dari CSM sudah benar, dan TLS terbukti aktif (`connstring_test.go`). Sejak `v0.1.1`, kedua app mencoba ulang selama 120 detik (`DOCDB_CONNECT_SECONDS`) sebelum menyerah.

- Cek jalur dari mesinmu: `ags extend database-tunnel --resource-name <Resource Name di halaman database> --local-port 27018 --namespace dzakwan-rpsarena`. Kalau tunnel terbuka dan koneksi berhasil, cluster-nya hidup dan masalahnya di jalur app ke cluster: laporkan ke tim Extend.
- Hasil tunnel 2026-11-27: TLS 1.3 handshake ke cluster berhasil dari mesin dev. Artinya cluster sehat; yang ditolak adalah jalur dari VM Extend namespace ke cluster.
- Dugaan (belum terbukti): akses jaringan VM ke NoSQL diatur saat VM dibuat, dan VM namespace ini lahir sebelum cluster ada. Percobaan: stop ketiga app sampai semuanya stopped (VM dilepas), lalu nyalakan lagi.
- Status `deployment-running` atau badge UP tidak berarti app sehat. Lihat jumlah replica siap ("Replica 1 of N") dan log `connected to MongoDB`.
- Alternatif sementara: pilihan B (mode memory), `TABLE_STORE=memory` dan `LEDGER_STORE=memory`, max replica 1.

### Langkah 4 · Topic Async Messaging

Lewat menu **Extend → Event Topics**, atau CLI:

```bash
ags csm topics create --namespace dzakwan-rpsarena --json '{"topicName":"rps-table-events"}' --dry-run
ags csm topics subscribe --app rps-table-treasurer --namespace dzakwan-rpsarena --json '{"topicNames":["rps-table-events"]}' --dry-run
```

- [x] Topic `rps-table-events` dibuat.
- [x] `rps-table-treasurer` subscribe ke `rps-table-events`.
- [x] Cek: `ags csm topics list --namespace dzakwan-rpsarena --format json --no-input`.

### Langkah 5 · Environment variables

Di halaman app → **Environment Configuration** (Variables). Bukan secret, jadi isi sebagai variable biasa:

| App | Variable | Nilai | Wajib? |
| --- | --- | --- | --- |
| `rps-liars-table` | `ASYNC_MESSAGING_PUBLISHER_ENABLED` | `true` | wajib: tanpa ini event meja hanya masuk log dan tidak sampai ke Bendahara |
| `rps-liars-table` | `TABLE_STORE` | `memory` | hanya untuk pilihan B di langkah 3 |
| `rps-table-treasurer` | `LEDGER_STORE` | `memory` | hanya untuk pilihan B di langkah 3 |

Default lain (`TABLE_EVENTS_TOPIC=rps-table-events`, `TABLE_CURRENCY=RPSC`, nama stat dan record) sudah benar. `AB_*` dan `BASE_PATH` diisi CSM.

### Langkah 6 · Upload image dan deploy

Jalankan dari folder app-nya. `--dockerfile` (default `Dockerfile`) dibaca relatif ke folder kerja terminal, bukan ke `--work-dir`. Terbukti 2026-11-27: dari root repo, build gagal dengan `open Dockerfile: no such file or directory`.

```bash
cd ~/projects/rps-arena/extend/rps-house-rules
ags extend image-upload --app rps-house-rules --image-tag v0.1.0 --login --namespace dzakwan-rpsarena
ags extend deploy-app --app rps-house-rules --namespace dzakwan-rpsarena --json '{"imageTag":"v0.1.0"}' --dry-run
```

Ulangi dari `extend/rps-liars-table` (app `rps-liars-table`) dan `extend/rps-table-treasurer` (app `rps-table-treasurer`). User harus anggota grup `docker`; `ags` tidak dijalankan dengan `sudo`.

- Ganti versi tag setiap ada perubahan kode (`v0.1.1`, `v0.1.2`, ...). Tag yang sama tidak menimpa image lama dengan aman.
- [x] Ketiga image ter-upload (`ags extend list-images --app <nama> --namespace dzakwan-rpsarena`).
- [x] Ketiga app ter-deploy. Kalau statusnya belum RUNNING setelah beberapa menit: `ags extend start-app --app <nama> --namespace dzakwan-rpsarena` (VERIFY: apakah deploy langsung menyalakan app).
- [x] Cek: `ags csm apps get --app <nama> --namespace dzakwan-rpsarena` menunjukkan app berjalan.
- [ ] `rps-table-treasurer` dideploy setelah subscribe (langkah 4). Kalau subscribe dilakukan setelah deploy, restart app-nya.

### Langkah 7 · Permission tiap app

Halaman Extend **tidak punya** menu Permissions. CSM membuat satu IAM client `extend-<nama app>` per app, dan permission dipasang di client itu.

- Cara cepat: `pnpm ags:setup --apply --namespace dzakwan-rpsarena` memasang modul di bawah. Langkah 8 ikut jalan di perintah yang sama.
- Cara manual: Admin Portal → namespace `dzakwan-rpsarena` → **IAM Clients** → cari `extend-rps` → buka client-nya → Permissions.
- App yang pernah dihapus lalu dibuat ulang meninggalkan client lama dengan nama yang sama. Pakai yang `createdAt`-nya paling baru; `ags:setup` memilih itu otomatis.

Modul dan aksinya (namespace ini menolak permission kustom):

| App | Modul / grup | Aksi | Dipakai untuk |
| --- | --- | --- | --- |
| `rps-house-rules` | tidak ada | | tidak memanggil AGS; token dari Session divalidasi lewat JWKS |
| `rps-liars-table` | Session / Game Session | Read | anggota dan attribute `house_rule` session |
| | Platform Store / Wallet | Read, Update | debit buy-in (Update), cek transaksi `metadata.tableId` (Read) |
| | Lobby / Notification | Create | `rps_table_update` ke kedua pemain |
| `rps-table-treasurer` | Platform Store / Wallet | Read, Update | kredit payout dan refund (Update), cek transaksi (Read) |
| | Statistics / User's Statistics Value | Update | `rps-wins`, `rps-matches` |
| | Cloud Save / Player Records | Read, Update | `rps-history` |
| | Lobby / Notification | Create | `rps_table_settled` |

- [x] Permission terpasang. Kalau app sudah berjalan, restart app supaya token server-nya berisi permission baru.
- VERIFY: modul Wallet [Read] untuk `GET .../wallets/currencies/{currencyCode}/transactions`. `ags describe` tidak mencantumkan permission-nya. Kalau 403, catat di `docs/progress.md`.

### Langkah 8 · Template dan pool `rps-table`

```bash
pnpm ags:setup                                        # dry-run: harus hanya "session template rps-table" dan "match pool rps-table"
pnpm ags:setup --apply --namespace dzakwan-rpsarena
```

Hasilnya: template `rps-table` (NONE, 2–2, Auto Join, `grpcSessionConfig {appName: rps-house-rules, functionFlag: 1}`) dan pool `rps-table` (ruleset `rps-1v1`).

- [x] Cek: `ags session templates get --name rps-table --namespace dzakwan-rpsarena --format json --no-input` memuat `grpcSessionConfig`.

### Langkah 9 · Uji

- [x] `pnpm dev`, lalu `node scripts/e2e-table.mjs`. User1 dan user2 butuh minimal 20 RPSC.
- [x] Atau manual: dua browser (satu biasa, satu incognito), login user1 dan user2, keduanya klik "Play Liar's Table · 20 RPSC".
- [x] Bukti yang dicatat di `docs/progress.md`: attribute `house_rule` di session, saldo −20 saat duduk, saldo akhir = awal − 20 + chip akhir, `rps-history` berisi `mode: "liars-table"`, refund pada meja batal.

### Langkah 10 · Stop semuanya (biaya)

```bash
ags extend stop-app --app rps-house-rules --namespace dzakwan-rpsarena
ags extend stop-app --app rps-liars-table --namespace dzakwan-rpsarena
ags extend stop-app --app rps-table-treasurer --namespace dzakwan-rpsarena
ags csm nosql stop-cluster --namespace dzakwan            # hanya bila memakai pilihan A
```

- [ ] Ketiga app berstatus stopped. VM Extend ditagih $0,198/jam per VM, minimum satu jam.
- [ ] Cluster NoSQL stopped (ditagih per DCU-hour dan storage).
- [ ] Catat di `docs/progress.md` bahwa semuanya sudah di-stop.
