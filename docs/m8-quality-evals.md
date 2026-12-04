# M8 · Quality: tests, QA automation and evals

Checklist untuk menyelesaikan M8 New Engineer Program. Tracker: Notion → database **Checklist**, item M8 di kolom `Dzakwan`.

**Goal M8:** write a test that would catch a real regression, then evaluate an AI feature the same way.

## Status

Materi Learn v2 (2026-12-03): satu pelajaran per sub-poin program, dua halaman. Versi 1 (satu cerita Cloud Save) diganti atas permintaan user.

| Kode | Sub-poin program | Pelajaran | Status |
| --- | --- | --- | --- |
| M8.1a | Unit tests | Cloud Save `MergeJSONValue`, testify, `make ci-unit` sebagai gate PR, satu mutasi yang membuat test merah | siap 2026-12-03 (run nyata) |
| M8.1b | Integration tests | Cloud Save + MongoDB, `docker-compose-test.yaml`, `make ci-test` nightly report-only | siap (run nyata: 4 PASS dengan MongoDB lokal, FAIL setelah 15 detik tanpa MongoDB) |
| M8.1c | testcontainers | Custom Service Manager, `//go:build integration`, `postgres.RunContainer`, `ryuk`; core service tidak memakainya | siap (run nyata: 5 PASS, 1 FAIL) |
| M8.1d | `extend-system-test` | Runner sendiri, `TestCaseAppDeployment`, concurrency 5, credential lokal vs SSM | siap (tidak dijalankan: butuh credential dan berbiaya) |
| M8.1e | Ginkgo over the Go SDK | Spec → wrapper `api/` → SDK, ABQA-TC-10315, konstruksi Ginkgo, sanity suite | siap (run nyata: `-ginkgo.dry-run`, 1 dari 43 spec) |
| M8.1f | `RUNNER_COUNT=1` | `--procs`, AFT-153, `RefuseIfParallel` (8 suite), tiga level paralelisme | siap |
| M8.1g | Fixtures | Interface `Fixture`, `statistics.go`, `was_existing`, state file, ledger test user | siap (tidak dijalankan: membuat resource di namespace) |
| M8.1h | `mutation-audit` skill | Generator, registry, matrix, `suite-conflicts.sh`, `PublishDraftStore` → `GStore` | siap (run nyata: `--check` FAILED, `--audit` 15 kandidat baru) |
| M8.1i | Playwright | Projects + storageState, page object `AdminGameRecordsPage`, JES-TC-3796 | siap (tidak dijalankan: akun dari Vault) |
| M8.1j | QMetry | TC/TR, master vs clone, `run-cycle` langkah 1-8, regex kunci TC, satu PUT per TC | siap (tidak dijalankan: `QMETRY_API_KEY`) |
| M8.2a | promptfoo | Anatomi config, `agent-provider.mjs`, tiga jenis assertion, ATRI-01, ambang A/B | siap (tidak dijalankan; contoh mini provider `echo` ditolak izin sesi) |
| M8.2b | Red-team setup in `ags-assistant` | `purpose`/plugins/strategies, generate → eval → summarize, serangan vs pertahanan di kode | siap (tidak dijalankan: butuh model, config rusak) |
| M8.2c | AI Plugin regression harness | `ab-external-marketplace/evals`, case AFT-206, container Codex read-only, evidence dan routing terpisah | siap (run nyata: 20 test evidence adapter PASS) |
| Do | Do | Sanity suite ke namespace QA baru di studio `dzakwan`; tiket AFT-535 (ABQA-TC-6972 admin logout); rusak test sampai merah | panduan siap 2026-12-03: [m8-do.md](m8-do.md). Sanity: suite chat saja (keputusan user 2026-12-04), lulus 2/2, 8 test user dibersihkan. AFT-535 tahap 1+2 lulus 2026-12-04 (401 ~2 detik setelah revoke); Langkah 6 merah terbukti 2026-12-04 (200 ≠ 401 saat revoke dimatikan); PR #453 dibuka 2026-12-04; build GitLab merah karena `test-bash` yang juga gagal di master; AI review 2 LOW (1 diperbaiki di `4dad23cd`, 1 dibalas); menunggu review manusia |
| Prove | Prove | PR test yang di-merge + catatan cara membuktikan test bisa gagal | selesai 2026-12-04: PR #453 (AFT-535) di-merge ke master `0d8183b3` (squash) setelah di-approve Faiz; bukti merah/hijau di [m8-do.md](m8-do.md) Catatan hasil. Bonus: TC baru ABQA-TC-32697, PR #454 menunggu review |
| Meet | Meet | QA engineer di product team | dilewati (keputusan user 2026-12-02: tanpa menghubungi karyawan lain) |

## Materi

| Artifact | Isi |
| --- | --- |
| [Hub M8](https://claude.ai/artifact/EoRyWBfPoidMXk1q9zG4SP) | **Mulai di sini.** Tabel teks program → pelajaran, tautan ke dua halaman |
| [M8.1 Testing levels](https://claude.ai/artifact/EoRyWBfPoidMXk1q9zG4SP) → `m8-1.html` | 10 pelajaran, M8.1a-M8.1j |
| [M8.2 Evals for AI features](https://claude.ai/artifact/EoRyWBfPoidMXk1q9zG4SP) → `m8-2.html` | 3 pelajaran, M8.2a-M8.2c |

## Contoh per level (dipakai di pelajaran)

Fungsi `MergeJSONValue` di `core/justice-cloudsave-service/pkg/utils/recordutils.go` (merge record lama dan baru untuk endpoint append).

| Level | File | Jalan kapan | Memblokir PR |
| --- | --- | --- | --- |
| Unit | `pkg/utils/recordutils_test.go` (9 test, testify) | PR, `make ci-unit` (laptop: `make test-unit`) | Ya |
| Integration | `pkg/storage/mongodb/game_record_test.go` (MongoDB dari `docker-compose-test.yaml`) | nightly, `make ci-test`, report-only | Tidak |
| testcontainers | `extend/custom-service-manager/modules/common/tests/suite.go` | `make test-integration` | Tidak |
| Extend system | `extend/extend-system-test/tests/scenario/overridablefeature/overridable.go:92-162` | runner sendiri, GitLab | Tidak |
| API end-to-end (QA) | `qa/integration-tests/tests/abqa/online/cloudsave/user_view_game_record_test.go` (ABQA-TC-10315) | `run-cycle`, hasil ke QMetry | Tidak |
| UI end-to-end | `web/justice-adminportal-website/e2e/tests/shared-cloud/shared/online/cloud-save-admin-game-record.spec.ts` (JES-TC-3796/3798/3799) | GitLab Admin Portal, hasil ke QMetry + Jira | Tidak |
| Eval AI | `extend/ags-assistant/tests/promptfoo/test-cases/alert-triage-trace-first.yaml` (`ATRI-01`) | manual | Tidak |

Mutation testing manual (salinan repo Cloud Save, 2026-12-02): 10 mutasi di `MergeJSONValue` (baris 29, 35, 37, 41, 46 ×2, 50, 55 ×2, 57), semuanya membuat test merah. Test sementara untuk record lama berupa string lalu di-append object (`{"settings":"default"}` + `{"settings":{"volume":7}}`) membuat fungsi panic: `assignment to entry in nil map`.

## Sumber terkunci

| Sumber | Versi |
| --- | --- |
| `ags-pseudo-monorepo` | `9495e22` |
| `core/justice-cloudsave-service` | `51dab14` |
| `qa/integration-tests` (`justice-play-automation-test`) | `e91a6bb` |
| `extend/extend-system-test` | `e1acf8f` |
| `extend/custom-service-manager` | `dd48e6b` |
| `web/justice-adminportal-website` | `cb8ee8b` |
| `extend/ags-assistant` | `de73097` |
| `accelbyte/ab-external-marketplace` (clone read-only) | `b0285af` |
| `github.com/emicklei/go-restful/v3` | `v3.12.0` (`container.go:28, 42`) |

Confluence (dibaca 2026-12-02): space AI: "Technical specification: Pi SDK provider for Promptfoo" (5159223305, v1). Space CQD: "QMetry Test Cycle Status Reporting for justice-adminportal-website (Design)" (5067374595), "Nightly Full Regression Schedule, Design Spec" (5105319953). Hanya judul dan ringkasan untuk CQD.

Cara menjalankan test Cloud Save tanpa mengubah monorepo: salin repo ke folder sementara (tanpa `.git` dan file env), pakai Go di `.tools/go` dengan `GOTOOLCHAIN=local`, `GOPRIVATE='bitbucket.org/accelbyte/*,github.com/AccelByte/*'`, dan `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0='url.git@ssh.bitbucket.org:.insteadOf' GIT_CONFIG_VALUE_0='https://bitbucket.org/'` supaya module privat diunduh lewat SSH. Tanpa ini, `go test` gagal di `bitbucket.org/accelbyte/observability-go-sdk`.

## Pertanyaan terbuka (tidak wajib, tidak ditanyakan)

1. (Cloud Save) `MergeJSONValue` baris 32 mengabaikan hasil type assertion, sehingga append object ke key yang berisi string membuat panic. Fungsi ini dipanggil langsung dengan body request di `player_record_handler.go:542` dan handler append lain. go-restful default `doNotRecover: true` dan Cloud Save tidak mengubahnya. Apa yang diterima client belum dicek (perlu memicu panic di environment bersama). Apakah ini sudah diketahui tim Cloud Save?
2. (Playwright) Spec `cloud-save-admin-game-record.spec.ts` menghapus TTL `RECORD_KEY_WITH_TTL` di step terakhir dan tidak punya langkah hapus, jadi setiap run meninggalkan satu record di namespace test. Disengaja?
3. (`ags-assistant`) Config `promptfooconfig-accelbyte-customer-support.yaml` dan red team-nya memakai `projectId: accelbyte-customer-support`, yang di-rename menjadi `accelbyte-basic-support` di commit `cae2d26` (2026-04-10). Apakah red team ini masih dijalankan dari tempat lain?
4. (Program) Teks M8 menyebut testcontainers untuk unit/integration. Core service memakai `docker-compose-test.yaml`; testcontainers-go hanya di `custom-service-manager` dan `observability-manager`. Apakah program perlu diperbarui?
5. (Do) "Run the sanity suite against your dev namespace": `tests/sanity/` hanya multiplayer dan butuh fixture namespace. Namespace mana yang dipakai untuk Do, dan apakah fixture-nya boleh dibuat di `dzakwan-rpsarena`?
6. (`qa/integration-tests`) `go run ./cmd/gen-mutation-matrix --check` gagal di master `e91a6bb` (2026-12-03, Go 1.27.4): 15 wrapper baru belum diklasifikasi (13 wrapper inventory `*Raw` dan `RevokeUserEntitlement` dari PR #424 migrasi AAX-4085..4112, plus `UpdateGoal` yang wrapper-nya sudah ada sejak 2025-10) dan `mutation-matrix.generated.json` basi. Artinya `make lint` gagal di commit ini. Apakah pipeline QA menjalankan lint?
7. (CSM) `TestDeleteClusterIntegrationTestSuite/TestDeleteCluster_Success_WithIntegrations` gagal konsisten di dua run lokal (`delete_cluster_integration_test.go:231-232`: resource dan integration masih ada setelah saga). Lima test lain di suite yang sama lulus. Tidak diselidiki lebih jauh.

## Catatan

- (AFT-535, 2026-12-04) Di Shared Cloud internal, ABQA-TC-6972 gagal sebelum logout: probe `GET /iam/v3/admin/roles` dengan token admin studio (`dzakwan`) ke host game (`dzakwan-m8qa`) dijawab 404 errorCode 20030 "subdomain mismatch" (`justice-iam-service/pkg/apicommon/authfilter.go:69-75, 513-539`; aktif hanya kalau `SUBDOMAIN_VALIDATION_ENABLED=true`, default false). Perbaikan tahap 1: login `LoginStudioAdminTestClient` + probe ke `StudioBaseUrl`. Terbukti 2026-12-04 (run `make-20261204T021725-6ffa87`): setelah tahap 1, test gagal di langkah akhir dengan 200 ≠ 401, gejala AFT-535 tereproduksi di Shared Cloud.

- (`qa/integration-tests`) `make test-by-directory` me-mount `state/` tapi tidak membuatnya (hanya `test` dan `compile-tests` yang memanggil `MKDIR_P,state`, `Makefile:256-258, 282-285`). Di clone baru, Docker gagal `bind source path does not exist` (Error 125) sampai `mkdir -p state`.

- (`qa/integration-tests`) Di Admin Portal Shared Cloud internal (dicek 2026-12-03), `APP_SECURITY_CLIENT_ID` ditulis di HTML `/admin/` sebagai `window.__ENV__`, tidak lagi di asset JS. `tools/purge-test-users/clientid.go` hanya memindai asset JS, jadi kemungkinan gagal menemukan client ID di build ini. `docs/m8-do.md` langkah 2 mengecek HTML dulu.

- Do (riset 2026-12-03): tiket AFT terbuka yang cocok hanya AFT-535. AFT-247 sudah tertangani PR #427, AFT-260 Done, semua item AFT-261 sudah berlabel di repo; tiket aktif lain dikerjakan Faiz. Akar masalah AFT-535: `TestClient.Logout()` memanggil `POST /iam/v3/logout`, yang hanya me-revoke token kalau `REVOKE_TOKEN_ON_LOGOUT_ENABLED=true` (default `false`, tidak di-override di `infra/deployments`). Logout UI Admin Portal juga hanya memanggil endpoint ini. Revoke eksplisit (`POST /iam/v3/oauth/revoke` dengan client penerbit) ditolak IAM dalam 1-2 detik (cache revocation 1 detik).

- `mutation-audit` di `qa/integration-tests` bukan mutation testing. Skill ini mengklasifikasi wrapper API yang mengubah singleton namespace (misalnya grup `GCloudsavePlugin`: `UpdatePluginConfig`, `DeletePluginConfig`) supaya `run-cycle` tidak menjadwalkan suite yang bentrok.
- 8 suite memanggil `util.RefuseIfParallel()` (device_ban, gdpr, login_allowlist, login_queue, steam_multi_app_ids, lobby di abqa, sanity, smoke). `docs/HOWTO-QA-AUTOMATION.md:1219` masih menulis "Start with 2-4 runners", bertentangan dengan penjelasan di atasnya.
- `extend-system-test`: `makefile:32` (`test_cicd`) memanggil binary tanpa subcommand `run` dan dengan flag yang tidak ada di `main.go`. README menautkan `tests/tests.go`, padahal `tests/test.go`.
- `ags-assistant`: repo tidak punya file pipeline CI; `make test` menjalankan Jest dengan `--network=none`. `CLAUDE.md:43-45` dan `tests/promptfoo/README.md` menyebut script yang tidak ada (`npm run eval`, `eval:watch`, `promptfooconfig.yaml`). `redteam:summarize` membaca `output/redteam-results.json`, sedangkan eval menulis ke `redteam-results-accelbyte-customer-support.json`.
- `qa/integration-tests/INTEGRATION-CHECK.md` adalah laporan verifikasi milestone v1 (2026-02-05), bukan panduan menjalankan integration check.
- Eval Jest offline `ags-assistant` tidak dijalankan karena `node_modules` belum terpasang di monorepo. Promptfoo tidak dijalankan (butuh API key dan biaya). Contoh mini promptfoo dengan provider `echo` (tanpa model) lewat `npx promptfoo@0.120.20` ditolak classifier izin sesi pada 2026-12-03.
- Integration test Cloud Save butuh env `REALM_NAME` dan `CACHE_REDIS_TTL` walaupun keduanya punya `envDefault`; tanpa itu suite berhenti dengan `required environment variable ... is not set`. Tanpa MongoDB, `mongo.Connect` tidak langsung gagal; operasi pertama gagal setelah 15 detik.
- Harness AI plugin: 22 case (`ags` 20, `ags-extend` 2), semuanya satu `llm-rubric`. `Jenkinsfile.ci` hanya menjalankan `uv run pytest`; model eval dan test Node di `evals/` tidak jalan di CI. Routing dengan provider Codex selalu `unsupported`; provider Pi masih opt-in (ADR proposed).
- Tidak ada repo, environment, tiket, atau halaman Confluence yang diubah.
