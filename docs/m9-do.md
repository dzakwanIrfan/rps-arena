# M9 Do · telemetry downstream + Admin Portal ke core

Tugas Do dari program: *Pick two: send a telemetry event and find it downstream; capture a crash in ADT from a sample project; add a chart locally in analytics-metrics-api and run TestCatalog; follow one Admin Portal page down to its core/ service.*

Dua yang dipilih (2026-12-07):

- **A. Telemetry downstream.** Kirim satu `GameStandardEvent` sebagai test user 3, lalu cari jejaknya di setiap hop sampai chart di Admin Portal.
- **B. Admin Portal ke core.** Halaman **Statistics Configuration**, dari komponen React sampai handler di service social.

Dua yang tidak dipilih:

- **Crash di ADT:** MVP ADT v2 hanya mendukung Windows x64 (Unreal dan Unity), dan helper crash Unity juga hanya Windows. Laptop kamu Linux.
- **Chart + TestCatalog:** sudah dijalankan saat Learn M9.1f (`docs/m9-data-adt-portfolio.md`).

Waktu: A butuh sekitar 45 menit kerja, tapi hop terakhir baru muncul **besok pagi** setelah dbt daily jalan jam 00:30 UTC (07:30 WIB). B butuh sekitar 45 menit dan sepenuhnya read-only. Kerjakan A dulu, lalu B sambil menunggu.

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
| 4 | `analytics-etl-v2` (menit :10 tiap jam) | log `cycle committed` setelah waktu kirim |
| 5 | `analytics-dbt-hourly` (menit :30, jam 01-23 UTC) | model Silver `stg_analytics_lakehouse__events` dibuat |
| 6 | `analytics-dbt-daily` (00:30 UTC) | mart `agg_daily_gse_resource_stats` dibuat |
| 7 | `analytics-metrics-api` + Admin Portal | resource `m9do_...` muncul di halaman Game Standard Events, Resource |

### A1 · Siapkan event (5 menit)

Kenapa `GameStandardEvent` dan bukan event RPS Arena seperti `rps_match_resolved`: `analytics-etl-v2` hanya membaca topic dan event yang ada di daftar scope (`analytics/analytics-etl-v2/internal/process/scope.go:7-10` untuk topic, `:63-64` untuk event). Topic event custom tidak dibaca sama sekali, kecuali `INGEST_CUSTOM_TELEMETRY=true` (`internal/config/config.go:132`, `internal/process/filter.go:16-18`). Event RPS Arena berhenti di landing bucket, sebelum hop 4.

Pilih nama resource unik dengan tanggal hari ini, misalnya `m9do_20261207`. Nama ini yang nanti kamu cari di chart.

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

```bash
date -u +%H:%M:%S   # catat ini sebagai T0
node scripts/ags-call.mjs POST /game-telemetry/v1/protected/events --as user:3 --data @$HOME/m9-event.json --confirm
```

Hasil yang diharapkan: status **204** tanpa body. Tulis T0 di tabel bukti (A8).

<details>
<summary>Kalau bukan 204</summary>

- **401:** token test user 3 gagal. Jalankan `pnpm smoke --user 3`.
- **400/422:** body tidak valid. Cek bahwa body berupa array, field `EventName`, `EventNamespace`, `Payload` ada semua, dan nama event hanya berisi `A-Z a-z 0-9 _ . -`.
- **429:** rate limit. Tunggu satu menit lalu kirim lagi. Jangan dikirim berulang kali, karena setiap event yang masuk tercatat.

</details>

### A3 · Hop 2-3: topic dan connector (5 menit setelah T0)

API menulis ke topic dengan format `<prefix>.<realm>.<EventNamespace>.<EventName>` (`eventsender.go:77`). Topic tunggal `all_events` hanya dipakai kalau `EnableSingleTopic` aktif (`eventsender.go:78-80`), dan di internal tidak aktif. Jadi topic kamu adalah:

```text
analytics_game_telemetry.internal.dzakwan-rpsarena.GameStandardEvent
```

Connector `analytics-connector-worker` membaca topic itu dan menulis file ke landing bucket S3. Di Grafana Explore, rentang **T0 - 5 menit sampai T0 + 15 menit**:

```logql
{environment_name="foundations-justice-internal", service="analytics-connector-worker"}
  |= "dzakwan-rpsarena.GameStandardEvent"
```

Contoh baris yang benar (diambil dari topic heartbeat di environment yang sama):

```text
2026-12-07 00:50:06,005 [game-telemetry-s3-connector-0] INFO  Connector - S3 connector success uploaded file to S3 from topic analytics_game_telemetry.internal.foundations.analyticsHeartbeat with total 2 line(s).
```

Yang perlu dicatat: waktu, nama thread `game-telemetry-s3-connector-*`, dan `total 1 line(s)`. Kode log ini ada di `analytics/ais-connector/connector-worker/src/main/java/net/accelbyte/util/s3/S3Connection.java:224`.

<details>
<summary>Kalau tidak ada baris untuk topic kamu</summary>

- Hilangkan filter dan cari `|= "uploaded"` saja. Kalau baris heartbeat muncul, connector sehat dan masalahnya di topic kamu.
- Connector menulis per batch. Lebarkan rentang sampai T0 + 30 menit.
- Ada thread lain bernama `justice-event-s3-connector-*` dengan topic `foundations.internal.*`. Itu event service AGS (bukan game telemetry), jangan tertukar.
- Topic baru untuk namespace yang belum pernah mengirim `GameStandardEvent` mungkin baru dibuat saat event pertama. Kalau tetap kosong setelah 30 menit, catat sebagai temuan dan tetap lanjut ke A4; ETL membaca dari bucket, jadi hop berikut memberi jawaban.

</details>

### A4 · Hop 4: analytics-etl-v2 (menit :10 berikutnya)

`analytics-etl-v2` adalah CronJob `10 * * * *`. Ia membaca file landing, membuang event di luar scope, lalu menulis tabel Bronze `raw_events` (Iceberg). Kalau T0 jam 01:20, tunggu run 02:10.

Rentang **:10 sampai :20** di jam itu:

```logql
{environment_name="foundations-justice-internal", service="analytics-etl-v2"} |= "cycle committed"
```

Contoh baris nyata:

```json
{"time":"2026-12-07T00:11:00Z","level":"INFO","msg":"cycle committed","role":"leader","epoch":791,"files":72,"events_out_of_scope":6,"events_count_only":0,"events_without_namespace":0,"events_rejected":{},"unverified_namespaces":{}}
```

Cara membacanya:

- `files`: jumlah file landing yang diproses di siklus ini, dari semua namespace. Log ini tidak menyebut namespace, jadi kamu tidak akan melihat nama event kamu di sini.
- `events_out_of_scope`: event di topic yang dibaca, tapi tipe event-nya tidak ada di daftar scope. Angkanya biasanya 6 per siklus. Event dari topic di luar scope (misalnya `rps_match_resolved`) tidak ikut dihitung di sini, karena topic-nya tidak dibaca.
- `events_rejected` dan `unverified_namespaces` harus kosong. Kalau `dzakwan-rpsarena` muncul di salah satunya, event kamu ditolak. Catat sebagai temuan.

Bukti di hop ini tidak langsung (siklus sukses setelah T0, event kamu tidak ditolak). Bukti langsung datang di hop 5-7.

### A5 · Hop 5: dbt hourly (menit :30 berikutnya)

`analytics-dbt-hourly` jalan `30 1-23 * * *` (`analytics/analytics-dbt/deployment/k8s/kustomize-manifest/cronjob-hourly.yaml:26`). Jam 00:30 UTC dilewati karena job daily yang jalan. Job ini membangun Silver (`stg_analytics_lakehouse__events`) dan mart yang bertag `hourly`, tapi **tidak** mart GSE.

Rentang **:30 sampai :35**:

```logql
{environment_name="foundations-justice-internal", service="analytics-dbt-hourly"} |~ "stg_analytics_lakehouse__events|Completed successfully"
```

Contoh baris nyata:

```text
23:30:41  3 of 9 OK created sql incremental model ...analytics_lakehouse.stg_analytics_lakehouse__events  [OK 0 in 23.22s]
23:31:16  Completed successfully
```

Angka setelah `OK` adalah jumlah baris yang ditambahkan ke Silver di run itu, dari semua namespace. Kalau angkanya lebih dari 0 di run setelah event kamu, itu konsisten dengan event kamu ikut masuk. Kalau 0, cek lagi apakah run ETL sebelumnya (A4) memang sesudah T0.

### A6 · Hop 6: dbt daily (besok 00:30 UTC / 07:30 WIB)

Mart `agg_daily_gse_resource_stats` hanya dibangun oleh `analytics-dbt-daily` (`cronjob-daily.yaml:30`, komentar di baris 5-7: "the models outside tag:hourly (WAU, MAU, rolling, retention, session length, GSE, ...)"). Lookback-nya 72 jam, jadi event yang dikirim kapan pun hari ini ikut masuk.

Besok, rentang **00:30 sampai 01:30 UTC**:

```logql
{environment_name="foundations-justice-internal", service="analytics-dbt-daily"} |~ "agg_daily_gse_resource_stats|Completed successfully"
```

Yang dicari: `OK created sql incremental model ...agg_daily_gse_resource_stats [OK n ...]`, lalu `Completed successfully`.

Rantai model yang dilewati event kamu:

1. `stg_analytics_lakehouse__events` (Silver, satu baris per event)
2. `int_gse__events` memilih `event_name = 'GameStandardEvent'`, mengubah semua key payload jadi huruf kecil
3. `int_gse__resource_flows` memilih `resource_Flow`, membaca `resourceName`, `flowType`, `amount`, `endBalance`; `sink` jadi negatif
4. `agg_daily_gse_resource_stats` satu baris per hari, namespace, dan resource

### A7 · Hop 7: chart di Admin Portal (besok, setelah A6)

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

- **Menu tidak muncul:** halaman ini hanya tampil kalau flag `isAnalyticsMetricsApiEnabled` aktif (`modules-domain/ap-analytics/src/AnalyticsPrivateRoutes.tsx:55`). Kalau tidak aktif, Admin Portal menampilkan dashboard Superset lama. Catat sebagai temuan; bukti A1-A6 tetap sah.
- **Request 403:** akun admin kamu tidak punya permission ANALYTICS di namespace ini. Catat; jangan mengubah role.
- **Resource tidak ada:** pastikan job daily sudah selesai (A6). Rentang tanggal di halaman harus mencakup tanggal kirim (UTC).

</details>

### A8 · Tabel bukti

Salin tabel ini ke catatanmu dan isi:

| # | Hop | Waktu (UTC) | Bukti |
| --- | --- | --- | --- |
| 1 | telemetry API | T0 = | 204 |
| 2-3 | connector | | `... from topic analytics_game_telemetry.internal.dzakwan-rpsarena.GameStandardEvent with total 1 line(s)` |
| 4 | etl-v2 | | `cycle committed`, `events_rejected` kosong |
| 5 | dbt hourly | | `stg_analytics_lakehouse__events [OK n]` |
| 6 | dbt daily | | `agg_daily_gse_resource_stats [OK n]` |
| 7 | metrics-api | | `properties` berisi `m9do_...`; Resources used = 5 |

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

| File | Baris | Isi |
| --- | --- | --- |
| `modules-domain/ap-storage-statistic-management/src/components/ConfigurationsPage/ConfigurationsList.tsx` | 12, 67-71 | import dan panggilan `useAdmFetchTableQuery_ByQuery` dengan `query: STAT_CONFIGS_TABLE_QUERY` |
| `modules-domain/ap-storage-statistic-management/src/constants/common.ts` | 131 | `STAT_CONFIGS_TABLE_QUERY = 'social.getStats'` |
| `modules/ap-global-shared/src/utils/PermissionsCheckList/Statistic.ts` | 12 | menu dan tombol diatur oleh `ADMIN:NAMESPACE:{namespace}:STAT` |
| `modules/ap-global-shared/src/constants/sitemap.ts` | 166 | path `/statistics-management/statistics-configuration` |

Hook `useAdmFetchTableQuery_ByQuery` berasal dari paket SDK hasil codegen (`modules-sdk`), bukan ditulis tangan. Itu sebabnya namanya mengikuti pola `useAdm<Operasi>_By<Param>`.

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

### B7 · Service social di Loki (5 menit)

Rentang **5 menit di sekitar B1**:

```logql
{environment_name="foundations-justice-internal", service="ags-online-go", logType="access"}
  |= "/social/v1/admin/namespaces/dzakwan-rpsarena/stats"
```

Field yang dicatat: `path`, `reqMethod` (`GET`), `resCode`, `resDuration`, `userAgent`. `userAgent` di sini milik BFF, bukan browser kamu. Itu bukti bahwa request ini datang dari hop 4.

Kalau kosong: respons B1 mungkin dilayani dari cache BFF (`TableAdapterCacheFilter`), jadi BFF tidak memanggil social. Ubah kata search atau tunggu beberapa menit, lalu ulangi B1. BFF juga punya route `DELETE .../table-query/:query/cache` (`AdminRouter.ts:136`) untuk menghapus cache ini.

### B8 · Tabel rantai

| # | Lapisan | File:baris | Bukti live |
| --- | --- | --- | --- |
| 1 | Halaman | `ConfigurationsList.tsx:67-71` | menu Statistics > Configurations |
| 2 | SDK BFF | `useAdmFetchTableQuery_ByQuery` | `POST .../table-query/social.getStats` di Network |
| 3 | Router BFF | `AdminRouter.ts:123-129` | access log `createTableQuery` |
| 4 | Adapter BFF | `SocialAdapter.ts:24-45`, `TableAdapters.ts:232` | |
| 5 | Modulith | `ags-online-go/modules/social/module.go:45` | `/social/version` buildDate = `/leaderboard/version` |
| 6 | Handler | `justice-social-go-service/pkg/statistic/api/stat_config.go:183-188` | access log `GET /social/v1/admin/namespaces/dzakwan-rpsarena/stats` |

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

- [ ] 204 untuk satu event, T0 tercatat.
- [ ] Baris connector dengan topic `...dzakwan-rpsarena.GameStandardEvent`, atau temuan tertulis kenapa tidak ada.
- [ ] `cycle committed` setelah T0 dengan `events_rejected` kosong.
- [ ] `agg_daily_gse_resource_stats` OK di run daily besok.
- [ ] `m9do_...` terlihat di `gse/resource/properties` dan Resources used = 5.

**Bagian B**

- [ ] Request `table-query/social.getStats` tercatat dari DevTools (tanpa header auth).
- [ ] Tabel B8 terisi, semua file:baris sudah kamu buka sendiri.
- [ ] Bisa menjelaskan kenapa `/social` di environment ini dilayani `ags-online-go` dan bukan service Java.

Tabel A8 dan B8 adalah bahan untuk Prove M9.
