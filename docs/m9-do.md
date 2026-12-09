# M9 Do · telemetry downstream + Admin Portal ke core

Tugas Do dari program: *Pick two: send a telemetry event and find it downstream; capture a crash in ADT from a sample project; add a chart locally in analytics-metrics-api and run TestCatalog; follow one Admin Portal page down to its core/ service.*

## Kenapa Do ini ada

### Do dalam program

Setiap milestone New Engineer Program terdiri dari empat bagian: **Learn** (baca atau tonton), **Do** (hands-on, di namespace sendiri), **Prove** (satu artefak pendek), dan **Meet** (ngobrol dengan satu tim internal). Mentor menandatangani exit check di akhir milestone.

Do bukan tujuan akhir. Do mengumpulkan bukti yang kamu jalankan sendiri, lalu bukti itu dipakai untuk Prove. Salah satu ground rule program: *"Trust what you ran, not what you were told."* Di Learn M9 kamu membaca bagaimana Analytics dan Admin Portal bekerja. Di Do kamu memastikan sendiri apakah bacaan itu cocok dengan yang benar-benar jalan di environment kamu.

### Benang merah M1 ke M9

| Milestone | Yang diminta program |
| --- | --- |
| M1 Prove | *"A one-page product map in your own words and 15 glossary terms, both in KBOF."* |
| M9 Goal | *"Close the remaining gaps in your product map."* |
| M9 Prove | *"An updated version of your M1 product map, with what you got wrong in week 1 marked."* |

Di minggu pertama kamu menggambar product map dari bacaan: kotak-kotak produk AccelByte dan hubungannya. Di M9, map itu diperbarui, dan bagian yang dulu salah ditandai. Do M9 memberi bukti untuk dua kotak yang biasanya paling kabur di map minggu pertama: **Analytics** dan **Admin Portal**.

Kalau product map M1 belum ada di KBOF, buat versi singkat dulu (daftar kotak dan panah sudah cukup), karena Prove M9 adalah pembaruan dari map itu.

### Apa yang dijawab tiap bagian

| | A · Telemetry downstream | B · Admin Portal ke core |
| --- | --- | --- |
| Pertanyaan | Event dari game lewat jalur apa saja sebelum jadi angka di dashboard? | Saat admin membuka halaman Statistics, siapa yang memanggil siapa? |
| Kenapa penting bagi pelanggan | Studio memakai Game Analytics untuk playtesting dan LiveOps, misalnya mencari konten yang jarang dimainkan atau titik pemain berhenti. Game standard events sudah punya skema tetap, jadi datanya langsung muncul di dashboard AGS tanpa dashboard buatan sendiri. | Statistics menyimpan stat per pemain, dan stat itu dipakai Leaderboard, Achievement, dan matchmaking. Admin studio mengatur semua stat itu dari Admin Portal. |
| Celah yang biasanya ada di map minggu pertama | "Analytics" digambar sebagai satu kotak. Sebenarnya isinya rantai beberapa service (telemetry API, Kafka, connector, ETL, dbt, metrics-api), dan tiap hop punya jadwal sendiri: per menit, per jam, per hari. | "Admin Portal" digambar seolah service sendiri. Sebenarnya Admin Portal adalah UI React ditambah BFF (`adminportal-server`) yang memanggil service core. Service yang menjawab juga bisa berbeda dari nama repo yang kamu kira. |
| Bukti yang kamu bawa pulang | Tabel A7: lima hop dengan waktu dan baris log | Tabel B8: enam lapisan dengan file:baris dan bukti live |

### Cara memakai hasilnya untuk Prove

Dari tabel A7 dan B8, tulis koreksi untuk product map kamu. Contoh bentuknya (ganti dengan temuanmu sendiri):

- *Analytics:* telemetry API → Kafka (topic per event) → connector → S3 → ETL per jam → dbt per jam (Silver) → dbt harian (mart GSE) → metrics-api → Admin Portal. Dashboard GSE bisa tertinggal sampai satu hari.
- *Admin Portal:* browser memanggil BFF `adminportal-server`, bukan service core secara langsung. Permission dicek di tiga tempat: UI, BFF, dan service.
- *Statistics:* di environment internal, `/social` dilayani modulith Go `ags-online-go`, bukan service Java `justice-social-service`.

Tandai mana yang di map minggu pertama salah atau belum ada. Itu persis yang diminta Prove M9.

<details>
<summary>Sumber</summary>

- **Program:** overview New Engineer Program (artifact `7TAV1GHPyHFFVpvCB6m4nV`, Draft v0.1, cohort Nov 2026), bagian "How it runs", "Ground rules", M1, dan M9.
- **docs.accelbyte.io** (dicek terbuka 2026-12-07; sumbernya di repo `ags-docs/accelbyte-documentation`, commit `697f2aecb`):
  - [Introduction to Game Analytics](https://docs.accelbyte.io/gaming-services/modules/foundations/analytics/): use case playtesting dan LiveOps.
  - [Game telemetry](https://docs.accelbyte.io/gaming-services/modules/foundations/analytics/telemetry-types/game-telemetry/): alur telemetry ke Kafka lalu ke data warehouse.
  - [Game standard events](https://docs.accelbyte.io/gaming-services/modules/foundations/analytics/telemetry-types/game-standard-events/): event berskema tetap yang tampil di dashboard AGS.
  - [Game standard events dashboard](https://docs.accelbyte.io/gaming-services/modules/foundations/analytics/dashboards/analytics-game-standard-events-dashboard/): isi dashboard Missions, Matchinfo, Resources, dan lainnya.
  - [Introduction to Statistics](https://docs.accelbyte.io/gaming-services/modules/online/statistics/): stat per user sebagai dasar Leaderboard, Achievement, dan matchmaking.
- **Internal:**
  - `web/justice-adminportal-website/LLMS.md` dan `apps/adminportal-server-app` (BFF Admin Portal).
  - Confluence AIS onboarding (space AN, page 3161133095).
  - Cek live di environment kamu (`/social/version`, log Loki), dicatat di Bagian B.

</details>

## Yang dipilih

Dua yang dipilih (2026-12-07):

- **A. Telemetry downstream.** Kirim satu `GameStandardEvent` sebagai test user 3, lalu cari jejaknya di setiap hop sampai tabel Silver di lakehouse.
- **B. Admin Portal ke core.** Halaman **Statistics Configuration**, dari komponen React sampai handler di service social.

Dua yang tidak dipilih:

- **Crash di ADT:** MVP ADT v2 hanya mendukung Windows x64 (Unreal dan Unity), dan helper crash Unity juga hanya Windows. Laptop kamu Linux.
- **Chart + TestCatalog:** sudah dijalankan saat Learn M9.1f (`docs/m9-data-adt-portfolio.md`).

Waktu: semua selesai sebelum istirahat makan siang.

| WIB | Apa |
| --- | --- |
| sebelum 08:55 | A1-A2: kirim event |
| 08:55-09:05 | A3: cek connector. Mulai Bagian B sambil menunggu |
| 09:10-09:20 | A4: cek ETL |
| 09:30-09:35 | A5: cek dbt hourly. **Bagian A selesai** |
| sampai ±10:00 | selesaikan Bagian B |

Pipeline jalan per jam (ETL di menit :10 UTC, dbt di menit :30 UTC; WIB = UTC + 7). Kalau event baru terkirim setelah 08:55, semua jadwal di atas mundur satu jam, dan Bagian A selesai ±10:35. Bagian B sepenuhnya read-only, sekitar 45 menit.

Chart GSE di Admin Portal **tidak** termasuk Do ini. Mart-nya hanya dibangun job dbt harian jam 07:30 WIB, jadi baru bisa dicek keesokan hari. Ada di bagian opsional A6 kalau kamu penasaran.

## Aturan

- Satu-satunya mutasi di Do ini adalah satu telemetry event dari test user 3. Tidak ada yang diubah di Admin Portal.
- Token tidak pernah ditampilkan. `ags-call.mjs` sudah menulis `<redacted>`. Di DevTools, jangan salin header `Authorization` atau cookie.
- Baris access log berisi IP, userId, dan header. Untuk catatan bukti, salin field yang perlu saja (waktu, path, status), bukan baris mentahnya.
- Query Loki: rentang waktu maksimal 1 jam. Query 1-7 hari di environment internal sering timeout.

## Peta tempat

| Apa | Di mana |
| --- | --- |
| Environment AGS | `https://dzakwan-rpsarena.internal.gamingservices.accelbyte.io` |
| Admin Portal | `https://dzakwan.internal.gamingservices.accelbyte.io/admin/` (studio `dzakwan`, pilih game namespace **dzakwan-rpsarena**) |
| Grafana | `https://grafana.observability.accelbyte.io/explore`, datasource **Loki** |
| Label wajib di setiap query | `environment_name="foundations-justice-internal"` |
| Kode | `~/projects/ags-pseudo-monorepo` (path di bawah relatif ke folder ini, kecuali disebut lain) |

---

## Bagian A · Kirim telemetry event dan cari di downstream

Rantai yang akan kamu lacak:

| # | Hop | Bukti yang dicari |
| --- | --- | --- |
| 1 | `analytics-game-telemetry-api` | HTTP 204 dari `POST /game-telemetry/v1/protected/events` |
| 2 | Kafka topic | `analytics_game_telemetry.internal.dzakwan-rpsarena.GameStandardEvent` |
| 3 | `analytics-connector-worker` | log "S3 connector success uploaded file to S3 from topic ..." untuk topic di atas |
| 4 | `analytics-etl-v2` (menit :10 tiap jam) | log `batch enqueued` dan `cycle committed` setelah waktu kirim |
| 5 | `analytics-dbt-hourly` (menit :30, jam 01-23 UTC) | model Silver `stg_analytics_lakehouse__events` dibuat |
| 6-7 | *opsional, keesokan hari:* `analytics-dbt-daily` + Admin Portal | mart `agg_daily_gse_resource_stats`, chart Resources used |

Bagian A selesai di hop 5.

### A1 · Siapkan event (5 menit)

Kenapa `GameStandardEvent` dan bukan event RPS Arena seperti `rps_match_resolved`: `analytics-etl-v2` hanya membaca topic dan event yang ada di daftar scope (`analytics/analytics-etl-v2/internal/process/scope.go:7-10` untuk topic, `:63-64` untuk event). Topic event custom tidak dibaca sama sekali, kecuali `INGEST_CUSTOM_TELEMETRY=true` (`internal/config/config.go:132`, `internal/process/filter.go:16-18`). Event RPS Arena berhenti di landing bucket, sebelum hop 4.

Pilih nama resource unik dengan tanggal hari ini, misalnya `m9do_20261207`. Nama ini membuat event kamu mudah dikenali kalau nanti kamu cek chart di bagian opsional.

Buat file di luar repo, misalnya `~/m9-event.json`:

```json
[
  {
    "EventNamespace": "dzakwan-rpsarena",
    "EventName": "GameStandardEvent",
    "Payload": {
      "gameStandardEventName": "resource_Flow",
      "resourceName": "m9do_20261207",
      "flowType": "sink",
      "transactionType": "m9_do_test",
      "amount": 5,
      "endBalance": 95
    }
  }
]
```

Arti tiap field:

- Body berupa array karena API menerima batch (`TelemetryBodies`, `analytics/analytics-game-telemetry/go-telemetry/internal/services/api/models/telemetry_body.go`). Nama field PascalCase.
- `UserId` tidak dikirim. API mengisinya dari token (`internal/domain/repo/publisher/eventsender.go`, `event.UserID = userID`).
- `gameStandardEventName: "resource_Flow"` dipakai dbt untuk memilih baris (`analytics-dbt/projects/analytics_athena/models/intermediate/gse/int_gse__resource_flows.sql`, `WHERE gse_name = 'resource_Flow'`).
- `flowType: "sink"` dipilih karena chart **Resources used** hanya menjumlahkan sink (`analytics-metrics-api/internal/charts/catalog.go:139-143`, `-SUM(sum_sink)`).
- `ClientTimestamp` tidak perlu. dbt memakai waktu server (`EventTimestamp`), bukan waktu client.

### A2 · Kirim (5 menit)

Jalankan dari `~/projects/rps-arena`. Pertama dry-run:

```bash
node scripts/ags-call.mjs POST /game-telemetry/v1/protected/events --as user:3 --data @$HOME/m9-event.json
```

Output yang diharapkan:

```text
-> POST /game-telemetry/v1/protected/events  (as user:3, userId=58c306363feb4df7addf10fb807bbc12, token <redacted>)
   body: [{"EventNamespace":"dzakwan-rpsarena","EventName":"GameStandardEvent","Payload":{...}}]

[DRY-RUN] Request TIDAK dikirim. Tambahkan --confirm setelah kamu yakin.
```

Kalau body sudah benar, kirim:

Kirim **sebelum menit :55** (jam WIB mana pun). Connector butuh beberapa menit untuk menulis file ke bucket; file yang masuk setelah menit :10 baru diproses ETL jam berikutnya.

```bash
date -u +%H:%M:%S; date +%H:%M:%S   # catat T0 dalam UTC dan WIB
node scripts/ags-call.mjs POST /game-telemetry/v1/protected/events --as user:3 --data @$HOME/m9-event.json --confirm
```

Hasil yang diharapkan: status **204** tanpa body. Tulis T0 di tabel bukti (A7).

<details>
<summary>Kalau bukan 204</summary>

- **401:** token test user 3 gagal. Jalankan `pnpm smoke --user 3`.
- **400/422:** body tidak valid. Cek bahwa body berupa array, field `EventName`, `EventNamespace`, `Payload` ada semua, dan nama event hanya berisi `A-Z a-z 0-9 _ . -`.
- **429:** rate limit. Tunggu satu menit lalu kirim lagi. Jangan dikirim berulang kali, karena setiap event yang masuk tercatat.

</details>

### A3 · Hop 2-3: cek connector di Grafana (2-5 menit setelah T0)

Tujuannya: memastikan event kamu sudah keluar dari Kafka dan ditulis connector ke bucket S3. Buktinya satu baris log yang menyebut topic kamu.

1. Tunggu 2-5 menit setelah perintah `--confirm` di A2.
2. Buka `https://grafana.observability.accelbyte.io/explore`.
3. Di kiri atas, pilih datasource **Loki**.
4. Klik **Code** (bukan Builder), lalu tempel query ini:

   ```logql
   {environment_name="foundations-justice-internal", service="analytics-connector-worker"} |= "dzakwan-rpsarena.GameStandardEvent"
   ```

5. Set rentang waktu ke **Last 30 minutes**, lalu klik **Run query**.

Hasil yang benar: satu baris seperti ini.

```text
... [game-telemetry-s3-connector-0] INFO  Connector - S3 connector success uploaded file to S3 from topic analytics_game_telemetry.internal.dzakwan-rpsarena.GameStandardEvent with total 1 line(s).
```

Catat jamnya dan `total 1 line(s)` di tabel bukti A7, lalu tunggu A4 di menit :10.

**Kenapa topic-nya bernama begitu.** Telemetry API menulis setiap event ke topic Kafka dengan format `<prefix>.<realm>.<EventNamespace>.<EventName>` (`analytics/analytics-game-telemetry/go-telemetry/internal/domain/repo/publisher/eventsender.go:77`). Topic tunggal `all_events` hanya dipakai kalau `EnableSingleTopic` aktif (`eventsender.go:78-80`), dan di internal tidak aktif. Connector `analytics-connector-worker` membaca topic itu dan menulis file ke landing bucket S3. Log di atas berasal dari `analytics/ais-connector/connector-worker/src/main/java/net/accelbyte/util/s3/S3Connection.java:224`.

<details>
<summary>Kalau tidak ada baris untuk topic kamu</summary>

- Pastikan A2 memakai `--confirm` dan dapat 204. Tanpa `--confirm`, event tidak terkirim.
- Hilangkan filter dan cari `|= "uploaded"` saja. Kalau baris heartbeat muncul, connector sehat dan masalahnya di topic kamu.
- Connector menulis per batch. Lebarkan rentang sampai T0 + 30 menit.
- Ada thread lain bernama `justice-event-s3-connector-*` dengan topic `foundations.internal.*`. Itu event service AGS (bukan game telemetry), jangan tertukar.
- Topic baru untuk namespace yang belum pernah mengirim `GameStandardEvent` mungkin baru dibuat saat event pertama. Kalau tetap kosong setelah 30 menit, catat sebagai temuan dan tetap lanjut ke A4; ETL membaca dari bucket, jadi hop berikut memberi jawaban.

</details>

### A4 · Hop 4: analytics-etl-v2 (menit :10 berikutnya)

`analytics-etl-v2` adalah CronJob `10 * * * *`. Ia membaca file landing, membuang event di luar scope, lalu menulis tabel Bronze `raw_events` (Iceberg). Kalau T0 jam 01:20, tunggu run 02:10.

Rentang **:05 sampai :20** di jam itu, ditambah siklus satu jam sebelumnya untuk pembanding:

```logql
{environment_name="foundations-justice-internal", service="analytics-etl-v2"} |~ "batch enqueued|cycle committed"
```

Kalau grafik "Logs volume" menunjukkan ada baris tapi daftar log tertulis "No logs found", Loki sedang tidak konsisten untuk selector `service=...` (terjadi 2026-12-07). Pakai selector yang lebih lebar dengan rentang waktu absolut (misalnya 09:05-09:20 WIB):

```logql
{environment_name="foundations-justice-internal", namespace="justice"} |~ "batch enqueued|cycle committed"
```

Contoh baris nyata dari siklus 00:10 UTC:

```json
{"time":"2026-12-07T00:10:41Z","level":"INFO","msg":"batch enqueued","batch_id":"f4e2f83e-...","files":72,"retried_files":0,"tasks":1,"topics":5}
{"time":"2026-12-07T00:11:00Z","level":"INFO","msg":"cycle committed","role":"leader","epoch":791,"files":72,"events_out_of_scope":6,"events_count_only":0,"events_without_namespace":0,"events_rejected":{},"unverified_namespaces":{}}
```

Cara membacanya:

- `topics` di `batch enqueued`: jumlah topic yang punya file baru di siklus ini. Ini sinyal yang paling dekat ke event kamu. Kalau topic `dzakwan-rpsarena.GameStandardEvent` ikut diproses, angkanya biasanya satu lebih besar dari siklus sebelumnya. Tidak selalu: kalau topic lain kebetulan tidak punya file di jam itu, angkanya bisa sama. Bandingkan, catat, dan jangan dijadikan satu-satunya bukti.
- `files`: jumlah file landing yang diproses di siklus ini, dari semua namespace. Log ini tidak menyebut namespace, jadi kamu tidak akan melihat nama event kamu di sini.
- `events_out_of_scope`: event di topic yang dibaca, tapi tipe event-nya tidak ada di daftar scope. Angkanya biasanya 6 per siklus. Event dari topic di luar scope (misalnya `rps_match_resolved`) tidak ikut dihitung di sini, karena topic-nya tidak dibaca.
- `events_rejected` dan `unverified_namespaces` harus kosong. Kalau `dzakwan-rpsarena` muncul di salah satunya, event kamu ditolak. Catat sebagai temuan.

Bukti di hop ini tidak langsung: siklus sukses setelah T0, `topics` bertambah, event kamu tidak ditolak. Bukti langsung yang menyebut topic kamu ada di hop 3.

### A5 · Hop 5: dbt hourly (menit :30 berikutnya)

`analytics-dbt-hourly` jalan `30 1-23 * * *` (`analytics/analytics-dbt/deployment/k8s/kustomize-manifest/cronjob-hourly.yaml:26`). Jam 00:30 UTC dilewati karena job daily yang jalan. Job ini membangun Silver (`stg_analytics_lakehouse__events`) dan mart yang bertag `hourly`, tapi **tidak** mart GSE.

Rentang **:30 sampai :35**:

```logql
{environment_name="foundations-justice-internal", service="analytics-dbt-hourly"} |~ "stg_analytics_lakehouse__events|Completed successfully"
```

Cadangan kalau daftar log kosong padahal grafik ada baris:

```logql
{environment_name="foundations-justice-internal", namespace="justice"} |~ "stg_analytics_lakehouse__events|Completed successfully"
```

Contoh baris nyata:

```text
23:30:41  3 of 9 OK created sql incremental model ...analytics_lakehouse.stg_analytics_lakehouse__events  [OK 0 in 23.22s]
23:31:16  Completed successfully
```

Angka setelah `OK` **bukan** jumlah baris event. Model ini memakai `force_batch=true` dengan `incremental_strategy='merge'` (`analytics-dbt/projects/analytics_athena/models/staging/analytics_lakehouse/stg_analytics_lakehouse__events.sql:1-12`), dan untuk penulisan bertahap seperti itu dbt-athena tidak melaporkan jumlah baris, jadi angkanya selalu `0` (terlihat di setiap run hourly 2026-12-06/07). Yang dicek di hop ini:

- run dimulai setelah `cycle committed` di A4,
- `stg_analytics_lakehouse__events` berstatus `OK`, bukan `ERROR`,
- run ditutup `Completed successfully`.

Event kamu masuk jendela run ini karena model membaca Bronze `raw_events` 6 jam ke belakang (`lookback_hours`, default `6` di `macros/lookback_start.sql:20`).

**Di sini Bagian A selesai.** Event kamu sudah ada di Silver `stg_analytics_lakehouse__events`, satu baris per event. Semua mart membaca dari tabel ini: mart activity di run hourly berikutnya, mart GSE di run daily.

### A6 · Opsional: chart GSE (keesokan hari, setelah 07:30 WIB)

Tidak wajib untuk Do. Kerjakan kalau ingin melihat event kamu sampai ke chart.

**Job dbt harian.** Mart `agg_daily_gse_resource_stats` hanya dibangun oleh `analytics-dbt-daily` (`cronjob-daily.yaml:30`, komentar di baris 5-7: "the models outside tag:hourly (WAU, MAU, rolling, retention, session length, GSE, ...)"). Lookback-nya 72 jam, jadi event yang dikirim kapan pun hari ini ikut masuk.

Keesokan hari, rentang **00:30 sampai 01:30 UTC** (07:30-08:30 WIB):

```logql
{environment_name="foundations-justice-internal", service="analytics-dbt-daily"} |~ "agg_daily_gse_resource_stats|Completed successfully"
```

Yang dicari: `OK created sql incremental model ...agg_daily_gse_resource_stats [OK n ...]`, lalu `Completed successfully`.

Rantai model yang dilewati event kamu:

1. `stg_analytics_lakehouse__events` (Silver, satu baris per event)
2. `int_gse__events` memilih `event_name = 'GameStandardEvent'`, mengubah semua key payload jadi huruf kecil
3. `int_gse__resource_flows` memilih `resource_Flow`, membaca `resourceName`, `flowType`, `amount`, `endBalance`; `sink` jadi negatif
4. `agg_daily_gse_resource_stats` satu baris per hari, namespace, dan resource

**Chart di Admin Portal.**

1. Buka Admin Portal, pilih namespace **dzakwan-rpsarena**.
2. Sidebar: **Analytics** > **Game Standard Dashboards** (path `/admin/namespaces/dzakwan-rpsarena/analytics/game-dashboard/resource`).
3. Buka DevTools > Network, filter `gse/resource`, lalu reload halaman.
4. Cari dua request ini:

| Request | Isi yang dicari |
| --- | --- |
| `GET /analytics-metrics/v1/admin/namespaces/dzakwan-rpsarena/gse/resource/properties` | `m9do_20261207` ada di daftar resource |
| `GET /analytics-metrics/v1/admin/namespaces/dzakwan-rpsarena/gse/resource/resources-used?...` | tanggal kirim, resource `m9do_20261207`, nilai 5 |

5. Di halaman, filter resource ke `m9do_20261207`. Chart **Resources used** menunjukkan 5 di tanggal kirim.

Dari mana datanya: `properties` menjalankan `SELECT DISTINCT resource_name FROM agg_daily_gse_resource_stats WHERE $SCOPE` (`catalog.go:187-190`). `$SCOPE` diisi metrics-api dengan namespace dari path, sebagai parameter Athena. Endpoint ini butuh permission `ADMIN:NAMESPACE:{namespace}:ANALYTICS` READ, yang dimiliki akun admin kamu tapi tidak dimiliki test user atau `rps-backend`. Karena itu hop ini dilihat lewat Admin Portal, bukan `ags-call`.

<details>
<summary>Kalau halaman tidak ada atau datanya kosong</summary>

- **Menu tidak muncul:** halaman ini hanya tampil kalau flag `isAnalyticsMetricsApiEnabled` aktif (`modules-domain/ap-analytics/src/AnalyticsPrivateRoutes.tsx:55`). Kalau tidak aktif, Admin Portal menampilkan dashboard Superset lama. Catat sebagai temuan; bukti A1-A5 tetap sah.
- **Request 403:** akun admin kamu tidak punya permission ANALYTICS di namespace ini. Catat; jangan mengubah role.
- **Resource tidak ada:** pastikan job daily sudah selesai. Rentang tanggal di halaman harus mencakup tanggal kirim (UTC).

</details>

### A7 · Tabel bukti

Salin tabel ini ke catatanmu dan isi:

| # | Hop | Waktu (UTC) | Bukti |
| --- | --- | --- | --- |
| 1 | telemetry API | T0 = | 204 |
| 2-3 | connector | | `... from topic analytics_game_telemetry.internal.dzakwan-rpsarena.GameStandardEvent with total 1 line(s)` |
| 4 | etl-v2 | | `batch enqueued` topics = ... (siklus sebelumnya = ...); `cycle committed`, `events_rejected` kosong |
| 5 | dbt hourly | | `stg_analytics_lakehouse__events` OK, `Completed successfully` |
| *opsional* | dbt daily + chart | | `agg_daily_gse_resource_stats [OK n]`; `properties` berisi `m9do_...` |

### A8 · Kesimpulan (run 2026-12-07)

**Yang dikerjakan.** Satu `GameStandardEvent` (`resource_Flow`, `resourceName: m9do_20261207`, `flowType: sink`, `amount: 5`) dikirim sebagai test user 3 ke `dzakwan-rpsarena` lewat `ags-call --confirm`, lalu dilacak lewat log Loki sampai tabel Silver di lakehouse.

**Hasil:**

| # | Hop | Waktu (WIB) | Bukti | Jenis bukti |
| --- | --- | --- | --- | --- |
| 1 | telemetry API | sebelum 08:39 | HTTP 204 | langsung |
| 2-3 | Kafka + connector | 08:39:05 | `S3 connector success uploaded file to S3 from topic analytics_game_telemetry.internal.dzakwan-rpsarena.GameStandardEvent with total 1 line(s)` | langsung: menyebut namespace, nama event, dan 1 event |
| 4 | analytics-etl-v2 | 09:10:22 / 09:10:43 | `batch enqueued` files 84, topics 5 (run 08:10: topics 4); `cycle committed` batch `1a487983`, `events_rejected {}`, `unverified_namespaces {}` | tidak langsung: urutan waktu, satu topic bertambah, tidak ada yang ditolak |
| 5 | analytics-dbt-hourly | 09:30:39 / 09:31:10 | `stg_analytics_lakehouse__events` OK, `Completed successfully` | tidak langsung: run sukses setelah ETL, event masuk jendela lookback 6 jam |

Waktu total dari kirim sampai Silver: sekitar 52 menit (08:39 sampai 09:31). Sebagian besar waktu itu habis untuk menunggu jadwal per jam, bukan untuk pemrosesan. Setiap run sendiri cepat: ETL selesai kurang dari satu menit (`cycle committed` 43 detik setelah menit :10), dan dbt hourly 66 detik.

**Yang terbukti:**

1. **Topic per event, bukan topic tunggal.** Di internal, event masuk ke `analytics_game_telemetry.internal.<namespace>.<EventName>`. Ini menjawab pertanyaan terbuka 1 di tracker M9.
2. **Event kamu sampai ke S3** dalam waktu kurang dari satu menit setelah dikirim. Ini satu-satunya hop yang log-nya menyebut event kamu secara spesifik.
3. **Pipeline lakehouse jalan per jam:** ETL di menit :10, dbt Silver di menit :30. Event yang masuk S3 sebelum menit :10 akan ada di Silver sekitar 20 menit kemudian.
4. **Scope ETL menentukan event mana yang dipakai analytics.** `GameStandardEvent` masuk scope, sedangkan event custom seperti `rps_match_resolved` tidak dibaca kecuali `INGEST_CUSTOM_TELEMETRY=true`.

**Batas bukti:**

- Hop 4 dan 5 tidak mencatat namespace atau nama event, jadi buktinya berupa urutan waktu dan status sukses, bukan baris yang menyebut event kamu. Untuk melihat baris event di tabel, perlu query Athena lewat `athena-facade-api`, yang butuh permission `ANALYTICS:QUERY` dan tidak punya UI di Admin Portal.
- Angka `OK 0` di dbt bukan jumlah baris. Model Silver memakai `force_batch`, dan dbt-athena tidak melaporkan jumlah baris untuk mode itu.
- Hop 6-7 (mart GSE dan chart Admin Portal) baru bisa dicek setelah job dbt harian jam 07:30 WIB besok. Tidak wajib untuk Do.

**Koreksi untuk product map (bahan Prove M9):**

- Kotak "Analytics" sebenarnya rantai: telemetry API → Kafka (satu topic per namespace dan event) → `analytics-connector-worker` → S3 landing → `analytics-etl-v2` (per jam, :10) → Bronze `raw_events` → `analytics-dbt` hourly (:30) → Silver → `analytics-dbt` daily (07:30 WIB) → mart GSE → `analytics-metrics-api` → Admin Portal.
- Dashboard GSE bisa tertinggal sampai satu hari, karena mart-nya hanya dibangun job harian.
- Event custom game tidak otomatis muncul di analytics lakehouse. Hanya event yang masuk scope yang diproses.

---

## Bagian B · Halaman Statistics Configuration sampai core

Rantai yang akan kamu lacak:

| # | Lapisan | File / komponen |
| --- | --- | --- |
| 1 | Halaman React | `ConfigurationsList.tsx` |
| 2 | SDK BFF (hasil codegen) | `@accelbyte/ap-sdk-admin-server`, hook `useAdmFetchTableQuery_ByQuery` |
| 3 | BFF Koa: router | `AdminRouter.ts` |
| 4 | BFF: controller + adapter | `TableAdapterController.ts`, `SocialAdapter.ts` |
| 5 | Service social | modulith `ags-online-go`, module `social` |
| 6 | Handler | `justice-social-go-service`, `pkg/statistic/api/stat_config.go` |

Path Admin Portal relatif ke `web/justice-adminportal-website` (commit `cb8ee8bcd1`).

### B1 · Lihat request dari browser (10 menit)

1. Admin Portal, namespace **dzakwan-rpsarena**.
2. Sidebar: **Statistics** > **Configurations** (path `/admin/namespaces/dzakwan-rpsarena/statistics-management/statistics-configuration`).
3. DevTools > Network, filter `table-query`, reload.
4. Request yang muncul:

```text
POST /adminportal-server/v1/admin/namespaces/dzakwan-rpsarena/table-query/social.getStats
```

5. Klik request itu. Catat status, tab **Payload** (body berisi `pageIndex`, `pageSize`, filter, search), dan tab **Response** (daftar stat). Kamu harus melihat stat RPS Arena: `rps-wins` dan `rps-matches` (`packages/shared/src/ags-config.ts:20` di repo rps-arena).
6. Ketik `rps-wins` di kotak search, lihat request kedua. Body-nya sekarang membawa `search.statCode`.

Yang perlu diperhatikan: browser tidak memanggil `/social/...` sama sekali. Browser memanggil BFF Admin Portal, dan BFF yang memanggil service social.

### B2 · Frontend (10 menit)

Tujuannya: menemukan kode yang membuat request yang kamu lihat di B1. Cukup membaca, tidak ada yang dijalankan. Jalankan perintah di bawah dari folder `web/justice-adminportal-website`.

1. **Komponen halaman.**

   ```bash
   code -g modules-domain/ap-storage-statistic-management/src/components/ConfigurationsPage/ConfigurationsList.tsx:66
   ```

   Baris 66-80 memanggil `useAdmFetchTableQuery_ByQuery` dengan `query: STAT_CONFIGS_TABLE_QUERY` dan `data: { search, pagination, order, filter }`. Cocokkan dengan body di tab Request pada B1:
   - `filter: {}`: semua isian filter bernilai `undefined` karena kamu tidak memilih filter. Field `undefined` dibuang saat dijadikan JSON.
   - `pageIndex: null`: `offset` di URL kosong, `Number(undefined)` menghasilkan `NaN`, dan `NaN` ditulis sebagai `null` di JSON.
   - `pageSize: 20`: dari `Number(limit)`, sesuai pilihan "20 / page".
   - `search` tidak muncul karena `statCode` kosong. Saat kamu mencari `rps-wins`, isian ini ikut terkirim.

2. **Nama query.**

   ```bash
   code -g modules-domain/ap-storage-statistic-management/src/constants/common.ts:131
   ```

   `STAT_CONFIGS_TABLE_QUERY = 'social.getStats'`, persis segmen terakhir URL request di B1.

3. **Permission di UI.**

   ```bash
   code -g modules/ap-global-shared/src/utils/PermissionsCheckList/Statistic.ts:16
   ```

   `canReadStatistic` (baris 16-20) memeriksa `ADMIN:NAMESPACE:{namespace}:STAT` READ. Ini hanya menentukan apakah menu dan halaman ditampilkan. Pemeriksaan yang menentukan ada di BFF (B3) dan service (B6).

4. **Path halaman.**

   ```bash
   code -g modules/ap-global-shared/src/constants/sitemap.ts:166
   ```

   `/statistics-management/statistics-configuration`, sama dengan path di address bar.

Hook `useAdmFetchTableQuery_ByQuery` berasal dari paket SDK hasil codegen (`modules-sdk`), bukan ditulis tangan. Itu sebabnya namanya mengikuti pola `useAdm<Operasi>_By<Param>`.

Hasil: isi kolom file:baris untuk lapisan 1-2 di tabel B8.

### B3 · BFF (15 menit)

Ikuti request dari router sampai pemanggilan service:

1. **Router**, `apps/adminportal-server-app/src/router/AdminRouter.ts:123-129`:

   ```ts
   router.post(
     '/namespaces/:namespace/table-query/:query',
     ContentTypeFilter('application/json'),
     UserPermissionFilter({ adminOnly: true, replaceNamespace: true }),
     TableAdapterCacheFilter,
     TableAdapterController.createTableQuery
   )
   ```

   Filter berjalan berurutan: content type, cek bahwa pemanggil adalah admin, cache, lalu controller.

2. **Permission per query**, `apps/adminportal-server-app/src/constants/TableAdapters.ts:232`: `social.getStats` dipetakan ke `SocialPermission.adminCanReadStat`, yang isinya `ADMIN:NAMESPACE:{namespace}:STAT` READ (`constants/Permissions.ts:312-315`).

3. **Dispatch**, `controllers/table-adapters/TableAdapterController.ts:312-313`: `case AvailableQueries['social.getStats']: result = await doQuery(SocialAdapter.getStats, ctx)`.

4. **Adapter**, `controllers/table-adapters/SocialAdapter.ts:24-45`:
   - Baris 25: membuat client `StatConfigurationAdminApi` dari `@accelbyte/ap-sdk-social`.
   - Baris 28-29: kalau ada `search.statCode`, pakai `getStatsSearch` dengan `keyword`. Kalau tidak, `getStats`.
   - Baris 42: `fetchAllData(...)` mengambil **semua** halaman dari service social (`utils/api.ts:22-44`, `limit = 100`, loop sampai tidak ada `next`). Sorting dan paging tabel lalu dikerjakan di BFF.

Jawab untuk dirimu: kenapa BFF mengambil semua data dulu, padahal service social sudah mendukung `offset` dan `limit`?

<details>
<summary>Jawaban</summary>

Tabel Admin Portal mendukung sort, filter, dan search di kolom yang tidak didukung API social. BFF mengambil semua stat sekali, menyimpannya di cache (`TableAdapterCacheFilter`), lalu memotong per halaman sendiri. Untuk namespace dengan ribuan stat, ini berarti banyak request ke social per halaman pertama, tapi request berikutnya dilayani dari cache. Di namespace kamu, dua stat cukup dengan satu request.

</details>

### B4 · BFF di Loki (5 menit)

Rentang **5 menit di sekitar B1**:

```logql
{environment_name="foundations-justice-internal", service="justice-adminportal-server-app", logType="access"}
  |= "table-query/social.getStats" |= "dzakwan-rpsarena"
```

Field yang dicatat dari access log: `path`, `operation` (isinya `createTableQuery`), `resCode`, `resDuration`. Catatan: label `game_namespace` di log ini berisi namespace **studio** (`dzakwan`), bukan game namespace, jadi jangan filter dengan `game_namespace="dzakwan-rpsarena"`.

### B5 · Service mana yang menjawab `/social`? (5 menit)

Sebelum membaca kode service, pastikan dulu kode mana yang benar-benar jalan:

```bash
curl -s https://dzakwan-rpsarena.internal.gamingservices.accelbyte.io/social/version; echo
curl -s https://dzakwan-rpsarena.internal.gamingservices.accelbyte.io/leaderboard/version; echo
```

Hasil per 2026-12-07:

```text
{"buildDate":"2026-12-07T00:09:39+00:00","gitHash":"ab60d0132b...","name":"justice-social-service","version":"1.1.0",...}
{"buildDate":"2026-12-07T00:09:39+00:00","gitHash":"ef52e71b76...","name":"justice-leaderboard-service","version":"2.37.2",...}
```

Cara membacanya:

- `buildDate` sama persis untuk social dan leaderboard. Keduanya keluar dari satu binary: modulith `ags-online-go`.
- `name` masih `justice-social-service`, tapi `version` 1.1.0. Repo Java `core/justice-social-service` ada di versi 4.5.4. Jadi yang jalan bukan Java.
- `gitHash` `ab60d01` adalah commit repo **`justice-social-go-service`**, port Go dari service Java. Nama `justice-social-service` dipertahankan supaya kompatibel dengan klien dan dashboard lama.

Di Loki pun tidak ada service bernama `social`; yang ada hanya job `job-justice-social-go-service-*` (pembuat IAM client dan permission). Lognya ada di bawah `service="ags-online-go"`.

### B6 · Kode service (15 menit)

**Modulith**, `core/ags-online-go` (commit `39ab591`):

- `cmd/platform/main.go:109-112`: module social didaftarkan kalau `ENABLE_SOCIAL=true`.
- `modules/social/module.go:45`: `serviceBasePath = "/social"`.
- `go.mod:238`: `accelbyte.net/justice-social-go-service => ./services/social`. Kode service ada di submodule `services/social`.

Submodule itu belum di-checkout di monorepo. Clone dangkal ke folder sementara:

```bash
git clone --depth 1 git@ssh.bitbucket.org:accelbyte/justice-social-go-service.git /tmp/social-go
cd /tmp/social-go && git log -1 --format='%h %cd'   # ab60d01 kalau belum ada rilis baru
```

**Handler**, `pkg/statistic/api/stat_config.go`:

| Baris | Isi |
| --- | --- |
| 29 | `ResourceAdminStat = "ADMIN:NAMESPACE:{namespace}:STAT"` |
| 143 | `base = "/{namespace}/stats"`, di bawah web service `V1Admin` (`/social/v1/admin/namespaces`) |
| 183-188 | `GET base` dengan filter `apiCommon.Auth(ResourceAdminStat, iam.ActionRead)`, operasi `AdminListStats` |
| 191-196 | `GET base + "/search"` dengan query `keyword`, operasi `AdminSearchStats` |
| 334-343 | `adminListStatsHandler` membaca `isGlobal`, `isPublic`, `cycleIds`, `offset` (default 0), `limit` (default 20), lalu `svc.ListStats(...)` |

Bandingkan dengan sumber Java: `core/justice-social-service/statistic/src/main/java/net/accelbyte/social/statistic/resource/AdminStatResource.java:325`. Parameter dan permission-nya sama. `JAVA_SOURCE_TRACKING.md` di repo Go mencatat asal port ini.

### B7 · Bukti live di service social (5 menit)

Request GET ke `/social` **tidak** tercatat di access log Loki. Module social di `ags-online-go` tidak memasang filter access log (`core/ags-online-go/modules/social/module.go:443`: "Upstream registers no AccessLog filter, so none is added here either"). Dicek 2026-12-07: tidak ada baris `GET /social/...` sama sekali dalam 3 jam terakhir. Query ke Loki di hop ini selalu kosong, dan itu memang perilakunya, bukan kesalahan query.

Buktinya diambil dengan memanggil endpoint yang sama secara langsung, tanpa permission admin. Request ini read-only:

```bash
cd ~/projects/rps-arena
node scripts/ags-call.mjs GET '/social/v1/admin/namespaces/{namespace}/stats?limit=5' --as user:3
```

Hasil yang diharapkan:

```text
<- HTTP 403
{
  "errorCode": 20013,
  "errorMessage": "insufficient permission",
  "requiredPermission": { "action": 2, "resource": "ADMIN:NAMESPACE:{namespace}:STAT" }
}
```

Cara membacanya:

- Penolakan ini datang dari service social sendiri, dari filter `apiCommon.Auth(ResourceAdminStat, iam.ActionRead)` di `stat_config.go:185` yang kamu baca di B6.
- `action: 2` adalah READ (CREATE=1, READ=2, UPDATE=4, DELETE=8), dan `resource` sama persis dengan `ResourceAdminStat` di `stat_config.go:29`.
- Test user 3 dan IAM client `rps-backend` (`--as server`) sama-sama dapat 403. Akun admin kamu lolos di B1 karena punya permission itu.

Ini membuktikan poin di `<details>` B8: permission tetap dicek di service, walaupun UI dan BFF sudah mengecek lebih dulu.

### B8 · Tabel rantai

| # | Lapisan | File:baris | Bukti live |
| --- | --- | --- | --- |
| 1 | Halaman | `ConfigurationsList.tsx:67-71` | menu Statistics > Configurations |
| 2 | SDK BFF | `useAdmFetchTableQuery_ByQuery` | `POST .../table-query/social.getStats` di Network |
| 3 | Router BFF | `AdminRouter.ts:123-129` | access log `createTableQuery` |
| 4 | Adapter BFF | `SocialAdapter.ts:24-45`, `TableAdapters.ts:232` | |
| 5 | Modulith | `ags-online-go/modules/social/module.go:45` | `/social/version` buildDate = `/leaderboard/version` |
| 6 | Handler | `justice-social-go-service/pkg/statistic/api/stat_config.go:183-188` | `ags-call` sebagai user 3 → 403, `requiredPermission ADMIN:NAMESPACE:{namespace}:STAT` action 2 |

<details>
<summary>Permission dicek di mana saja</summary>

Tiga tempat, untuk tiga tujuan berbeda:

1. **Frontend** (`Statistic.ts`): menyembunyikan menu dan tombol. Hanya tampilan; bisa dilewati dengan memanggil API langsung.
2. **BFF** (`UserPermissionFilter` + `TableAdapters.ts:232`): menolak query tabel sebelum BFF memanggil service.
3. **Service** (`apiCommon.Auth(ResourceAdminStat, iam.ActionRead)`): pemeriksaan yang menentukan. Berlaku untuk siapa pun yang memanggil `/social` langsung, termasuk backend game.

Ketiganya memakai string yang sama, `ADMIN:NAMESPACE:{namespace}:STAT`.

</details>

---

## Selesai kalau

**Bagian A**

- [x] 204 untuk satu event, T0 tercatat.
- [x] Baris connector dengan topic `...dzakwan-rpsarena.GameStandardEvent`, atau temuan tertulis kenapa tidak ada.
- [x] `batch enqueued` dan `cycle committed` setelah T0, `topics` dibandingkan dengan siklus sebelumnya, `events_rejected` kosong.
- [x] `stg_analytics_lakehouse__events` berstatus OK di run dbt hourly setelah ETL itu, lalu `Completed successfully`.
- [ ] *Opsional, keesokan hari:* `m9do_...` terlihat di `gse/resource/properties`.

**Bagian B**

- [x] Request `table-query/social.getStats` tercatat dari DevTools (tanpa header auth).
- [x] Tabel B8 terisi, semua file:baris sudah kamu buka sendiri.
- [x] Bisa menjelaskan kenapa `/social` di environment ini dilayani `ags-online-go` dan bukan service Java.

Tabel A7 dan B8 adalah bahan untuk Prove M9.
