# Checklist Admin Portal: Phase 1 sampai 6

Semua di namespace sandbox `dzakwan-rpsarena`. Nama dan nilai harus persis; namanya juga tercatat di `packages/shared/src/ags-config.ts`.
Permission `rps-backend` diambil dari spec OpenAPI resmi AccelByte (`x-security`) dan dari `ags describe`, bukan tebakan. Tambahkan hanya yang tertulis di sini; tidak ada wildcard.

## Phase 1: IAM

- [ ] IAM Clients → `rps-web` → override masa berlaku access token menjadi **300 detik** (khusus dev, agar refresh token teruji).
- [ ] IAM Clients → `rps-web` → Redirect URI persis `http://localhost:5173/callback`.

## Phase 3: Session dan Matchmaking

- [ ] Session template `rps-party`: type **None**, joinability **Invite Only**, max players **4**, Text Chat **on**.
- [ ] Session template `rps-duel`: type **None** (kalau match pool menolak None, pakai **P2P**), min players **2**, max players **2**, Auto Join **on**, Text Chat **on**, invite timeout **60** detik, inactive timeout **60** detik.
- [ ] Matchmaking ruleset `rps-1v1`:

  ```json
  { "alliance": { "min_number": 2, "max_number": 2, "player_min_number": 1, "player_max_number": 1 }, "auto_backfill": false }
  ```

- [ ] Match pool `rps-quick`: ruleset `rps-1v1`, session template `rps-duel`.

## Phase 4: Gameplay otoritatif

Permission IAM client `rps-backend`:

| Resource | Aksi | Dipakai untuk |
| --- | --- | --- |
| `NAMESPACE:{namespace}:SESSION:GAME` | Read | membaca member game session sebelum menerima pilihan |
| `ADMIN:NAMESPACE:{namespace}:NOTIFICATION` | Create | mengirim hasil match ke kedua pemain lewat Lobby |

## Phase 5: Progression

- [ ] Statistic `rps-wins`: Set By **Server**, **Increment Only**, min **0**, default **0**.
- [ ] Statistic `rps-matches`: Set By **Server**, **Increment Only**, min **0**, default **0**.
- [ ] Leaderboard v3 `rps-wins-alltime`: stat `rps-wins`, **All Time**, urutan **descending**.
- [ ] Achievement `first-win`: incremental, stat `rps-wins`, goal **1**.
- [ ] Achievement `ten-wins`: incremental, stat `rps-wins`, goal **10**.

Permission IAM client `rps-backend`:

| Resource | Aksi | Dipakai untuk |
| --- | --- | --- |
| `ADMIN:NAMESPACE:{namespace}:STATITEM` | Update | menaikkan `rps-wins` dan `rps-matches` dalam satu panggilan bulk |
| `ADMIN:NAMESPACE:{namespace}:USER:{userId}:CLOUDSAVE:RECORD` | Create, Read, Update | player record `rps-history` dan admin record `rps-integrity` |

## Phase 6: Ekonomi

- [ ] Virtual currency `RPSC` (desimal 0).
- [ ] Draft store → daftarkan App bertipe **Game** (syarat In-Game Item) → kategori `/skins` → item `skin-rock-gold`: In-Game Item, **Durable**, purchase limit **1**, harga **50 RPSC** → **Publish**. ID published store berbeda dari draft.
- [ ] Harga RPSC diisi di **region default** store (client tidak mengirim `region`, jadi lookup item dan order memakai region default). Cek: `node scripts/e2e-store.mjs` menampilkan `skin offer listed by SKU`.

Permission IAM client `rps-backend`:

| Resource | Aksi | Dipakai untuk |
| --- | --- | --- |
| `ADMIN:NAMESPACE:{namespace}:USER:{userId}:WALLET` | Update | kredit hadiah kemenangan ke pemenang |
| `ADMIN:NAMESPACE:{namespace}:USER:{userId}:ENTITLEMENT` | Read | memastikan skin yang dipakai benar-benar dimiliki |

Tidak perlu permission tambahan untuk telemetry: endpoint `POST /game-telemetry/v1/protected/events` hanya butuh token yang valid.
