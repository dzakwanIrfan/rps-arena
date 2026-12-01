# M5 · Extend

Checklist untuk menyelesaikan M5 New Engineer Program. Tracker: Notion → database **Checklist**, item M5 di kolom `Dzakwan`.

**Goal M5:** build and deploy studio-style code on AGS, the way a customer would.

## Status

| Item | Tipe | Isi | Status |
| --- | --- | --- | --- |
| Persiapan | Setup | `ags auth login` (CLI belum login per 2026-11-26); opsional pasang Extend SDK MCP | |
| M5.1 | Learn | Empat app type: Override (gRPC plugin), Service Extension (REST API baru), Event Handler (Kafka events), App UI | materi siap 2026-11-26 |
| M5.2 | Learn | App configuration, limits, cost | materi siap 2026-11-26 |
| M5.3 | Learn | `ags extend`, pengganti `extend-helper-cli` | materi siap 2026-11-26 |
| M5.4 | Learn | Extend SDK MCP server | materi siap 2026-11-26 |
| M5 Do | Do | Clone template Go Service Extension, tambah satu endpoint yang membaca stat, deploy dengan `ags extend`, panggil. Lalu Event Handler yang bereaksi ke stat update. Baca `extend-challenge-suite`. Stop kedua app | kode siap 2026-11-27 lewat Liar's Table (ADR 009, bagian "Do lewat Liar's Table"); deploy menunggu langkah user |
| M5 Prove | Prove | Kedua app ter-deploy dan berjalan, plus daftar jebakan yang ditemui, ditambahkan ke KBOF | draft Confluence "5. Extend" (space AI, id 5271224349) terisi 2026-11-29: video demo, 14 screenshot Admin Portal, 9 jebakan; `e2e-table` 17/17. Menunggu publish oleh user |
| Meet | Meet | Tim Extend: apa yang paling sering salah dilakukan pelanggan | |

## Materi

| Artifact | Isi |
| --- | --- |
| [Peta Extend AGS](https://claude.ai/artifact/25JD3SuYU8wpMUEzCvJE2G) | Hub: lima kebutuhan RPS Arena dipetakan ke empat app type (diagram arah panggilan), repo di balik Extend, tempat melihat setiap bagian, checklist 5 langkah |
| [Siapa Memanggil Siapa](https://claude.ai/artifact/2kz4Jv6DSiGR58nM4qW4k5) | M5.1: tabel arah panggilan, Override `BeforeWritePlayerRecord` untuk `rps-settings`, katalog 10 override point, Service Extension `rps-resolver` dan permission per endpoint, Event Handler (bonus `ten-wins` dibayar dua kali, kunci idempotensi, subscription lewat reflection), App UI, code map 7 tempat, 9 drift, 6 pertanyaan studio |
| [Config, Batas, Ongkos](https://claude.ai/artifact/GjcNA9Sy4d7tipsEomtcVP) | M5.2: config bawaan app baru, empat jenis config dan kapan berlaku, jebakan start vs deploy, tabel batas, rumus replica per VM, tagihan bulanan `rps-resolver`, stop vs delete, pesan error CSM, 9 drift |
| [Dari Helper ke ags](https://claude.ai/artifact/4B4kxzCX6zNWbJML3UYQF3) | M5.3: siklus hidup `rps-resolver` dalam 10 perintah dengan request dari `--dry-run`, shortcut vs `ags csm`, tabel perintah lama ke baru, login, 7 drift |
| [Extend SDK MCP](https://claude.ai/artifact/1mjKNwAackGeYz36NXYMZR) | M5.4: panggilan nyata `search-symbols`/`describe-symbols` ke server hosted, isi index, banding dengan AGS API MCP, cara pasang, 5 jebakan |
| [Walkthrough kode Extend](m5-extend-walkthrough/README.md) | Do: penjelasan kode tiga app Liar's Table file per file (Override `rps-house-rules`, Service Extension `rps-liars-table`, Event Handler `rps-table-treasurer`), primer syntax Go, test, jalan lokal, sisi client |

Link file di dalam artifact terkunci ke commit:

| Repo | Commit |
| --- | --- |
| monorepo (`docs/groups/extend.md`) | `9495e22` |
| `custom-service-manager` | `da5db7e4` |
| `kafka-connect-grpc-bridge` | `4d9c994` |
| `cloudsave-validator-grpc-plugin-server-go` | `0d5cb46` |
| `matchmaking-function-grpc-plugin-server-go` | `8c6167c` |
| `extend-tournament-system` | `c523db4` |
| `extend-inventory-event-handler` | `e8e3232` |
| `extend-helper-cli` | `08fc49f` |
| `extend-sdk-mcp-server` | `e79317a` |
| `justice-codegen-modular-sdk` | `c410ec4` |
| `extend-billing-glue` | `4149f67` |
| `extend-service-extension-go` (GitHub) | `5bc2d38` |
| `extend-event-handler-go` (GitHub) | `99e9d0d` |
| `extend-challenge-suite` (GitHub) | `9c0484a` |
| RPS Arena | `a64c942` |

Sumber lain: docs.accelbyte.io bagian Extend (app configuration diperbarui 30 September 2026, pricing 28 Oktober 2026), skill `ags-extend` di AccelByte AI plugin 0.11.0, `ags` 0.5.4, dan Extend SDK MCP server hosted versi 2026.4.1.

---

## Persiapan

- [x] Login CLI: `ags auth login` (terautentikasi per 2026-11-27). Setelah itu `ags csm apps list --namespace dzakwan-rpsarena --format json` (read-only) untuk melihat app yang ada.
- [ ] Opsional, untuk M5.4: `claude mcp add --transport http extend-sdk-go https://prod.gamingservices.accelbyte.io/extend-mcp/go`. URL ini terbukti menjawab `initialize` pada 2026-11-26.

## Rencana Do

Isi sebelum membuat app (checklist M5.2 langkah 4 dan M5.4 langkah 3):

| App | Template | CPU / memory / replica | Jam nyala | Fungsi SDK dan permission |
| --- | --- | --- | --- | --- |
| Service Extension | `extend-service-extension-go` | | | `GetUserStatItemsShort` butuh `ADMIN:NAMESPACE:{namespace}:USER:{userId}:STATITEM [READ]` |
| Event Handler | `extend-event-handler-go` | | | |

Ingat: Extend ditagih $0,198 per VM-hour, minimum satu jam per VM. Dengan CPU default 1.000m, setiap replica butuh satu VM. Stop kedua app setelah latihan.

## Do lewat Liar's Table (Phase 11)

Do dikerjakan dengan tiga app Go sungguhan, bukan latihan terpisah. Keputusan dan kontraknya ada di [ADR 009](adr/009-liars-table-di-extend.md). Checklist deploy ada di [admin-portal-checklist.md](admin-portal-checklist.md) bagian Phase 11.

| App | Jenis | Template asal | Status 2026-11-27 |
| --- | --- | --- | --- |
| `rps-house-rules` | Override Session Manager | `session-manager-grpc-plugin-server-go` @ `f60cdc9` | kode dan unit test hijau; belum dibuat di AGS |
| `rps-liars-table` | Service Extension | `extend-service-extension-with-am-publisher-go` @ `74512ea` | kode, unit test, dan UI client hijau; belum dibuat di AGS |
| `rps-table-treasurer` | Event Handler (Async Messaging) | `extend-event-handler-with-am-consumer-go` @ `1aba490` | kode dan unit test hijau; belum dibuat di AGS |

Bedanya dengan teks Do:

- Service Extension tidak punya endpoint "baca stat". Endpoint-nya membaca game session dan wallet. Kalau penilai meminta endpoint stat persis, `GetUserStatItemsShort` bisa ditambahkan sebagai satu RPC kecil di app yang sama (permission `ADMIN:NAMESPACE:{namespace}:USER:{userId}:STATITEM [READ]`).
- Event Handler bereaksi ke pesan Async Messaging `rps-table-events` dari Service Extension, bukan ke event stat update AGS. Alasannya di ADR 009 (payload event AGS hanya berisi key, jadi kontraknya implisit).

Jebakan yang ditemui (bahan Prove):

- `ags extend image-upload` membaca `Dockerfile` relatif ke folder terminal, bukan `--work-dir`. Jalankan dari folder app.
- `image-upload` butuh user di grup `docker`; `sudo ags` tidak bisa karena login `ags` milik user biasa.
- App yang gagal saat start tetap bisa tampil `deployment-running`. Yang menentukan adalah jumlah replica siap dan log aplikasi.
- Deploy baru ditolak (`deployment-in-progress`) selama deployment lama masih crash loop. Stop app dulu.
- App yang crash loop karena database: ping NoSQL di-reset, padahal tunnel dari mesin dev berhasil (Meet pertanyaan 7).
- Stream "Live app logs" di Admin Portal menjawab 404 (`csm/v4/.../logs`) di environment ini (2026-11-29). `ags extend logs stream --app <name>` berhasil. Sejak 2026-11-30 gejalanya berupa toast "No running pods available". Admin Portal menampilkan toast itu untuk setiap 404 (`AppLogsTab.tsx`). CSM sendiri membedakan dua kasus lewat `errorCode` di body: `20024` (tidak ada pod ber-phase `Running` dengan label `extend.accelbyte.io/game`/`app` dan container `service`) dan `13102` (app tidak ditemukan). Lihat `errorCode` dan `x-ab-traceid` di DevTools → Network → request `logs?`. Badge "Replica 1 of 3" dan `rolloutReadyReplicas` berasal dari data rollout yang disimpan, bukan status pod live. Hasil pengecekan 2026-11-30:
  - Pod `rps-table-treasurer` sudah `Running` sejak 06:33:37 UTC. `ags extend logs stream --follow` dengan parameter yang sama persis seperti AP (`follow=true&tailLines=100&pods=1`) berhasil pada 06:52 UTC, sedangkan Retry di AP tetap memunculkan toast.
  - Akar masalah (DevTools, 06:55 UTC, trace `661f06395dc54fbbaee084a59248c6d2`):
    - AP memanggil host apex `https://internal.gamingservices.accelbyte.io/csm/v4/...`. Pemanggilnya `useAppLogStream.ts` lewat `fetch(joinBaseAndPath(globalVar.JUSTICE_BASE_URL, path))`.
    - Auth filter `go-restful-plugins` (`validateSubdomainAgainstNamespace`) membandingkan subdomain host (`internal`) dengan namespace token (`dzakwan`), lalu menjawab 404 `20030 "data not found: subdomain mismatch"`. Toast menerjemahkan 404 itu menjadi "No running pods".
    - Panggilan SDK lain di AP tidak terkena karena URL-nya ditulis ulang ke subdomain namespace (`prependUrlWithNamespace` dan `doesEndpointNeedNamespaceSubDomain` di `urlHelper.ts`). `fetch` untuk log stream melewati jalur itu.
    - CLI memakai host `dzakwan-rpsarena.` yang cocok dengan token-nya, jadi berhasil.
  - Laporan: workflow "Extend - Report an issue" di #help-ags-extend (Meet pertanyaan 8). Dikonfirmasi bug oleh Extend team pada 2026-11-30, ticket [CG-6560](https://accelbyte.atlassian.net/jira/browse/CG-6560) (P2). Sampai fix ter-deploy, pakai `ags extend logs stream`.
  - Jebakan terpisah: setelah `start-app`, tombol Start di tab Logs sudah aktif selama status `deployment-in-progress` (`STREAMABLE_STATUSES` berasumsi rolling update), padahal pod belum ada. Tunggu sampai status running sebelum membuka Logs.
- Bagian "Environment Configuration" di halaman detail app menampilkan beberapa karakter awal nilai secret. Jangan sertakan bagian itu di screenshot.

Yang masih menunggu user: Docker, membuat tiga app, NoSQL (atau mode `memory` sementara), topic dan subscription, permission, `pnpm ags:setup --apply`. Setelah uji, ketiga app dan cluster NoSQL di-stop.

## Meet: pertanyaan untuk tim Extend

Hal yang tidak bisa diverifikasi dari docs, README, atau kode saat materi disusun:

1. Apa yang dilakukan AGS saat app Override mati atau lambat: timeout berapa, kembali ke logika bawaan, atau menggagalkan request?
2. Permission apa yang diberikan ke IAM client `extend-{appName}` yang dibuat otomatis oleh CSM?
3. Apakah VM dimatikan (dan berhenti ditagih) saat semua app di namespace hanya stopped?
4. Status HTTP dan kode error apa yang diterima client saat Cloud Save Validator menjawab `isSuccess: false`?
5. Apakah `deploy-app` langsung menyalakan app, atau tetap perlu `start-app`?
6. Apakah reward bawaan achievement (event `achievementRewardClaimed`) cukup untuk bonus koin, tanpa Event Handler?
7. Kenapa app Extend di `dzakwan-rpsarena` mendapat `connection reset by peer` saat ping ke cluster NoSQL Trial `extend-nosql-dzakwan-internal` (2026-11-27)? `DOCDB_*` dari CSM sudah terpasang, dan URI memakai TLS dengan CA bundle dari CSM. Apakah cluster baru butuh waktu atau langkah jaringan tambahan sebelum bisa dijangkau app?
8. Kenapa "Live app logs" di Admin Portal studio menjawab 404 ("No running pods available") sementara `ags extend logs stream` dengan parameter yang sama berhasil di menit yang sama (2026-11-29 dan 2026-11-30)? Laporan dikirim lewat workflow "Extend - Report an issue" di #help-ags-extend.

## Catatan

- Tidak ada app Extend yang dibuat, di-deploy, atau dinyalakan untuk materi Learn. Semua contoh perintah mutasi diambil dengan `--dry-run`.
- Jawaban untuk `VERIFY` di ADR 004:17: permission per endpoint Service Extension dideklarasikan di proto dengan `option (permission.action)` dan `option (permission.resource)`. Interceptor template mengecek token saja bila option itu tidak ada (`extend-tournament-system/pkg/common/authServerInterceptor.go:95-128`).
- Koreksi untuk ADR 004:15: `BASE_PATH` `/rps` hanya berlaku saat jalan lokal. Setelah deploy, CSM memaksa `/ext-{namespace}-{appName}`, misalnya `/ext-dzakwan-rpsarena-rps-resolver`.
- Kandidat PR dokumen dan skill (detail di artifact): skill `ags-extend` menyebut subscription Event Handler lewat Admin Portal (sebenarnya lewat gRPC reflection), harga "enterprise contract" (sebenarnya $0,198 per VM-hour), tidak ada `ags csm apps list`/`update-resource` (keduanya ada), "berlaku saat start" (start memakai manifest lama), nama template `extend-override-*`, method `GetPriority`, event `Achievement.Unlocked`/`Match.Completed`, dan URL docs yang 404. Di `extend-sdk-mcp-server`: contoh symbol ID di README dan deskripsi tool tidak ada di index, `return_type` hilang dari response `describe-symbols`, dan guide bawaan masih memakai `extend-helper-cli`.
- `extend-helper-cli` deprecated sejak commit `9eabce9` (2026-10-20); support berakhir 31 Desember 2026.
