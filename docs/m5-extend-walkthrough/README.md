# Walkthrough kode Extend: Liar's Table

Penjelasan kode tiga app Extend Go yang dibangun di Phase 11 ([ADR 009](../adr/009-liars-table-di-extend.md)), file per file, termasuk syntax Go-nya.

> **Status (per 2026-11-30)**
>
> - **Sudah jalan live:** ketiga app pernah ter-deploy di namespace `dzakwan-rpsarena` dan lulus `e2e-table` 21/21 (2026-11-27) serta 17/17 `--skip-cancel` (2026-11-29).
> - **Dokumen ini menjelaskan kode**, bukan status deploy saat ini. Apakah app sedang menyala atau sudah di-stop, cek dengan `ags csm apps list --namespace dzakwan-rpsarena --format json --no-input`.
> - Mode duel klasik **tidak** memakai Extend. Wasitnya tetap backend Fastify atau DS di AMS. Hanya Liar's Table yang memakai ketiga app ini.

## Gambaran besar

Liar's Table = duel bluff 5 hand. Setiap pemain bayar 20 RPSC, mendapat 20 chip, dan di setiap hand boleh berbohong tentang move-nya.

Tiga app, tiga jenis Extend, tiga arah panggilan:

| App | Jenis Extend | Siapa memanggil siapa | Tugas |
| --- | --- | --- | --- |
| [`rps-house-rules`](01-rps-house-rules.md) | **Override** (Session Manager) | AGS → app | mengundi house rule saat session `rps-table` dibuat |
| [`rps-liars-table`](02-rps-liars-table.md) | **Service Extension** | client → app → AGS | wasit: duduk, declare, lock, call; simpan meja; terbitkan hasil |
| [`rps-table-treasurer`](03-rps-table-treasurer.md) | **Event Handler** (Async Messaging) | app ← topic; app → AGS | bendahara: bayar chip, refund, stat, riwayat |

```text
 Pemain A / Pemain B (browser)
      │ 1. matchmaking pool rps-table
      ▼
 ┌──────────────────┐  2. OnSessionCreated (gRPC)   ┌─────────────────┐
 │ AGS Session      │ ────────────────────────────► │ rps-house-rules │
 │ (template        │ ◄──────────────────────────── │  (Override)     │
 │  rps-table)      │   session + house_rule        └─────────────────┘
 └──────────────────┘
      │ 3. client membaca session (house_rule)
      ▼
 Browser ── 4. REST + Bearer token pemain ──► ┌─────────────────┐ ── baca session ──► AGS Session
                                              │ rps-liars-table │ ── debit buy-in ──► AGS Wallet
 Browser ◄── 5. Lobby rps_table_update ────── │ (Service Ext.)  │ ── notifikasi  ───► AGS Lobby
                                              │  + NoSQL meja   │
                                              └─────────────────┘
                                                      │ 6. TABLE_FINISHED / TABLE_CANCELLED
                                                      ▼
                                           topic Async Messaging rps-table-events
                                                      │ 7. onMessage (gRPC dari sidecar)
                                                      ▼
                                              ┌─────────────────────┐ ── kredit RPSC ──► AGS Wallet
                                              │ rps-table-treasurer │ ── stat ─────────► AGS Statistics
 Browser ◄── 8. Lobby rps_table_settled ───── │ (Event Handler)     │ ── rps-history ──► AGS Cloud Save
                                              │  + NoSQL ledger     │
                                              └─────────────────────┘
```

## Satu meja dari awal sampai akhir

Contoh nyata yang dipakai di semua bab. Saldo awal Pemain A dan B masing-masing 50 RPSC.

| # | Kejadian | App | Hasil |
| --- | --- | --- | --- |
| 1 | Matchmaking membuat session dari template `rps-table` | AGS → `rps-house-rules` | `attributes.house_rule = "NONE"` |
| 2 | Pemain A `POST .../sit` | `rps-liars-table` | meja dibuat (`WAITING`), A didebit 20 → saldo 30 |
| 3 | Pemain B `POST .../sit` | `rps-liars-table` | B didebit 20 → saldo 30. Meja `ACTIVE`, hand 1, `DECLARE` |
| 4 | Hand 1: A declare rock, lock paper (bohong). B declare scissors, lock scissors. B call | `rps-liars-table` | B menang suit (+4) dan benar menuduh (+4): chip `[12, 28]` |
| 5 | Hand 2–5 dimainkan (atau timeout) | `rps-liars-table` | misal chip akhir tetap `[12, 28]` |
| 6 | Meja `FINISHED`; outbox `pending` → publish `TABLE_FINISHED` → `sent` | `rps-liars-table` | pesan di topic `rps-table-events` |
| 7 | Bendahara: ledger klaim → kredit A 12, B 28 → ledger `done` | `rps-table-treasurer` | saldo A 42, B 58 |
| 8 | Bendahara: `rps-matches` +1 keduanya, `rps-wins` +1 B, entri `rps-history` | `rps-table-treasurer` | |
| 9 | Lobby `rps_table_settled` | `rps-table-treasurer` | client membaca ulang wallet |

Cek: A = 50 − 20 + 12 = 42. B = 50 − 20 + 28 = 58. Total chip selalu 40.

## Multiplayer: apa yang dikerjakan AGS Online, apa yang dikerjakan Extend

Liar's Table **tetap memakai AGS Online**. Extend hanya mengambil bagian **wasit/otoritas permainan**, peran yang di game biasa dipegang dedicated server.

| Bagian multiplayer | Siapa yang mengerjakan |
| --- | --- |
| Login pemain | AGS IAM |
| Mencari lawan | AGS Matchmaking v2 (pool `rps-table`) |
| Mengumpulkan dua pemain dalam satu "ruang" | AGS Session (template `rps-table`) |
| Kabar real-time ke client | AGS Lobby (`rps_table_update`, `rps_table_settled`) |
| Uang, stat, riwayat | AGS Platform Wallet, Statistics, Cloud Save |
| **Aturan permainan dan keputusan hasil** | **Extend Service Extension** `rps-liars-table` |

Di RPS Arena:

| Mode | Wasit berjalan di |
| --- | --- |
| Duel klasik `rps-duel` | backend Fastify kita |
| Duel klasik `rps-duel-ams` | dedicated server di **AMS** (ADR 007) |
| Liar's Table `rps-table` | **Extend Service Extension** |

AMS = satu proses server per match, cocok untuk game real-time. Service Extension = satu service untuk semua meja dengan state di database, cocok untuk game turn-based. Detail perbandingan di [bab 02 §12](02-rps-liars-table.md#12-padanannya-di-rps-arena-fastify-ams-service-extension).

## Data disimpan di mana

| App | NoSQL | Isi | Satu dokumen = |
| --- | --- | --- | --- |
| `rps-house-rules` (Override) | **tidak ada** | rule ditulis ke `attributes` session AGS | |
| `rps-liars-table` (Service Extension) | database `liars_table`, collection `tables` | state lengkap meja: kursi, rule meja, fase, move rahasia, riwayat hand, outbox, version | satu meja |
| `rps-table-treasurer` (Event Handler) | database `table_treasury`, collection `ledger` | status pembayaran `pending`/`done` | satu pembayaran (meja × pemain × jenis) |

**Dokumen meja (wasit).** Yang disimpan bukan data pemain secara umum, dan bukan daftar aturan:

- "pemain" = hanya **dua kursi** di meja itu: user ID, sudah duduk, status buy-in, chip. Profil, saldo, dan stat tetap di AGS.
- "rule" = hanya **house rule meja ini**, disalin dari attributes session. Definisi aturan (stake 4, 5 hand, 30 detik) ada di **kode** `table.go`.

Contoh dokumen saat hand 2 fase LOCK:

```json
{
  "_id": "a1b2c3",
  "namespace": "dzakwan-rpsarena",
  "rule": "NONE",
  "bannedMove": "",
  "seats": [
    { "userId": "<Pemain A>", "seated": true, "buyIn": "done", "chips": 12 },
    { "userId": "<Pemain B>", "seated": true, "buyIn": "done", "chips": 28 }
  ],
  "status": "ACTIVE",
  "hand": 2,
  "phase": "LOCK",
  "deadline": "2026-11-27T10:02:00Z",
  "current": [
    { "declared": "rock", "locked": "paper", "called": null },
    { "declared": "scissors", "locked": "", "called": null }
  ],
  "hands": [
    { "number": 1, "seats": ["..."], "lied": [true, false], "winner": 1, "chipsAfter": [12, 28] }
  ],
  "createdAt": "...", "firstSitAt": "...", "finishedAt": "...",
  "outbox": null,
  "version": 9
}
```

| Field | Arti |
| --- | --- |
| `_id` | ID game session. Satu session = satu meja |
| `current` | aksi hand yang sedang berjalan, termasuk **lock rahasia**. Karena itu tidak boleh ditaruh di attributes session, yang bisa dibaca semua member |
| `hands` | hand yang sudah selesai |
| `outbox` | terisi `{type: "TABLE_FINISHED", state: "pending"}` saat meja selesai, supaya pesan ke Bendahara tidak hilang |
| `version` | untuk compare-and-swap antar replica |

**Dokumen ledger (Bendahara):**

```json
{ "_id": "a1b2c3|<Pemain A>|payout", "state": "done", "claimedAt": "...", "doneAt": "..." }
{ "_id": "a1b2c3|<Pemain B>|payout", "state": "done", "claimedAt": "...", "doneAt": "..." }
```

Untuk meja batal kind-nya `refund`. Saldo RPSC, `rps-wins`/`rps-matches`, dan `rps-history` **tidak** ada di sini; semuanya di AGS (Wallet, Statistics, Cloud Save). Ledger hanya mencatat "pembayaran ini sudah kukerjakan".

Kedua database terpisah. CSM memberi satu database per app, dan Bendahara tidak pernah membaca database wasit; semua yang ia butuhkan ada di pesan `TABLE_FINISHED`.

## Urutan baca

| # | File | Isi | Waktu baca |
| --- | --- | --- | --- |
| 0 | [00-go-primer.md](00-go-primer.md) | syntax Go yang dipakai, dengan potongan kode asli | 20 menit |
| 1 | [01-rps-house-rules.md](01-rps-house-rules.md) | app terkecil, cocok untuk mulai: satu handler | 15 menit |
| 2 | [02-rps-liars-table.md](02-rps-liars-table.md) | bab terbesar: aturan, state machine, optimistic concurrency, outbox, auth | 60 menit |
| 3 | [03-rps-table-treasurer.md](03-rps-table-treasurer.md) | idempotensi dengan ledger | 25 menit |
| 4 | [04-jalan-dan-uji.md](04-jalan-dan-uji.md) | test, jalan lokal, konfigurasi AGS, sisi client, e2e, jebakan | 15 menit |

Kalau sudah paham Go, lewati bab 0 dan kembali ke sana hanya saat ada rujukan "primer §N".

Setiap potongan kode di bab 01–04 disalin persis dari repo, dengan link ke baris aslinya. Kalau kode berubah, link baris bisa bergeser.

## Kamus kecil

| Istilah | Arti di proyek ini |
| --- | --- |
| **Extend** | layanan AGS untuk menjalankan kode kita sendiri (container) di dalam platform AGS |
| **CSM** | Custom Service Manager, bagian AGS yang membuat, men-deploy, dan menjalankan app Extend; juga mengisi env `AB_*`, `BASE_PATH`, `DOCDB_*` |
| **Override** | jenis Extend yang dipanggil AGS di titik tertentu (di sini: saat session dibuat) untuk mengubah perilaku bawaan |
| **Service Extension** | jenis Extend yang menambah REST API baru, dipanggil client |
| **Event Handler** | jenis Extend yang bereaksi ke event/pesan, tidak dipanggil langsung oleh client |
| **Async Messaging** | antrean pesan antar app Extend: satu app menerbitkan ke **topic**, app lain **subscribe** |
| **Sidecar** | proses pendamping di pod yang sama. Async Messaging berjalan sebagai sidecar yang diajak bicara lewat gRPC `localhost` |
| **gRPC** | protokol RPC biner berbasis HTTP/2; kontraknya ditulis di file `.proto` |
| **grpc-gateway** | lapisan yang membuat REST/JSON di depan service gRPC |
| **protobuf / `.proto`** | bahasa kontrak. `protoc` menghasilkan kode Go di `pkg/pb/` |
| **Interceptor** | middleware gRPC yang berjalan sebelum handler (auth, logging, metrics) |
| **`sub` claim** | user ID di dalam access token JWT |
| **House rule** | aturan tambahan satu meja: `NONE`, `INVERSION`, `DOUBLE_STAKES`, `BANNED_MOVE` |
| **Optimistic concurrency / compare-and-swap** | simpan hanya kalau `version` di database masih sama dengan saat dibaca; kalau tidak, ulang |
| **Outbox** | menyimpan pesan yang akan dikirim di dokumen yang sama dengan perubahan datanya, lalu mengirimnya terpisah |
| **At-least-once** | setiap pesan sampai minimal sekali, mungkin lebih |
| **Idempotent** | dijalankan berkali-kali hasilnya sama dengan sekali |
| **Ledger** | catatan Bendahara tentang pembayaran yang sudah dilakukan, kunci `tableId\|userId\|kind` |
| **Sweeper** | goroutine yang tiap 10 detik memajukan meja yang ditinggal dan mengirim ulang outbox |
| **Extend NoSQL** | database kompatibel MongoDB (DocumentDB) yang disediakan AGS untuk app Extend |
| **Replica** | salinan proses app yang berjalan bersamaan di belakang load balancer |

## Sumber

- Keputusan dan kontrak: [ADR 009](../adr/009-liars-table-di-extend.md), latar belakang di [ADR 004](../adr/004-resolver-ke-extend-service-extension.md).
- Konfigurasi AGS: [admin-portal-checklist.md](../admin-portal-checklist.md) bagian Phase 11.
- Materi Learn M5 (artifact) dan status Prove: [m5-extend.md](../m5-extend.md).
- README per app: [rps-house-rules](../../extend/rps-house-rules/README.md), [rps-liars-table](../../extend/rps-liars-table/README.md), [rps-table-treasurer](../../extend/rps-table-treasurer/README.md).
