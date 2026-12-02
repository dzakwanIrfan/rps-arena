# M8 · Quality: tests, QA automation and evals

Checklist untuk menyelesaikan M8 New Engineer Program. Tracker: Notion → database **Checklist**, item M8 di kolom `Dzakwan`.

**Goal M8:** write a test that would catch a real regression, then evaluate an AI feature the same way.

## Status

| Item | Tipe | Isi | Status |
| --- | --- | --- | --- |
| M8.1 | Learn | Level test: unit + integration (testify, `docker-compose-test.yaml`, testcontainers di CSM), `extend-system-test`, `qa/integration-tests` (Ginkgo + Gomega di atas Go SDK, fixture, label, `RUNNER_COUNT=1`, skill `mutation-audit`), Playwright + QMetry, mutation testing | materi siap 2026-12-02 (bab 1-7) |
| M8.2 | Learn | Eval fitur AI: tiga gaya eval di `ags-assistant` (Jest offline, promptfoo, playbook), `ATRI-01`, grader, ambang A/B, red team; harness AI plugin `ab-external-marketplace` | materi siap 2026-12-02 (bab 8-9) |
| M8 Do | Do | Jalankan suite QA ke namespace dev, ambil atau tambah satu test, rusak kode dan lihat test merah | belum |
| M8 Prove | Prove | PR test yang di-merge, dengan catatan cara membuktikan test bisa gagal | belum |
| Meet | Meet | QA engineer di product team | dilewati (keputusan user 2026-12-02: tanpa menghubungi karyawan lain) |

## Materi

| Artifact | Isi |
| --- | --- |
| [Satu Fitur, Enam Test](https://claude.ai/artifact/EoRyWBfPoidMXk1q9zG4SP) | **Mulai di sini.** Satu cerita (sekitar 25 menit): fitur merge Cloud Save diikuti dari unit test sampai Playwright, mutation testing yang dijalankan sungguhan, lalu eval promptfoo untuk agent alert triage. Tabel rangkuman di akhir memetakan level test ke apa yang ditangkap dan apa yang lolos |

## Contoh berjalan

Fungsi `MergeJSONValue` di `core/justice-cloudsave-service/pkg/utils/recordutils.go` (merge record lama dan baru untuk endpoint append).

| Level | File | Jalan kapan | Memblokir PR |
| --- | --- | --- | --- |
| Unit | `pkg/utils/recordutils_test.go` (9 test, testify) | PR, `make test-unit` | Ya |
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
| `github.com/emicklei/go-restful/v3` | `v3.12.0` (`container.go:28, 42`) |

Confluence (dibaca 2026-12-02): space AI: "Technical specification: Pi SDK provider for Promptfoo" (5159223305, v1). Space CQD: "QMetry Test Cycle Status Reporting for justice-adminportal-website (Design)" (5067374595), "Nightly Full Regression Schedule, Design Spec" (5105319953). Hanya judul dan ringkasan untuk CQD.

Cara menjalankan test Cloud Save tanpa mengubah monorepo: salin repo ke folder sementara (tanpa `.git` dan file env), pakai Go di `.tools/go` dengan `GOTOOLCHAIN=local`, `GOPRIVATE='bitbucket.org/accelbyte/*,github.com/AccelByte/*'`, dan `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0='url.git@ssh.bitbucket.org:.insteadOf' GIT_CONFIG_VALUE_0='https://bitbucket.org/'` supaya module privat diunduh lewat SSH. Tanpa ini, `go test` gagal di `bitbucket.org/accelbyte/observability-go-sdk`.

## Pertanyaan terbuka (tidak wajib, tidak ditanyakan)

1. (Cloud Save) `MergeJSONValue` baris 32 mengabaikan hasil type assertion, sehingga append object ke key yang berisi string membuat panic. Fungsi ini dipanggil langsung dengan body request di `player_record_handler.go:542` dan handler append lain. go-restful default `doNotRecover: true` dan Cloud Save tidak mengubahnya. Apa yang diterima client belum dicek (perlu memicu panic di environment bersama). Apakah ini sudah diketahui tim Cloud Save?
2. (Playwright) Spec `cloud-save-admin-game-record.spec.ts` menghapus TTL `RECORD_KEY_WITH_TTL` di step terakhir dan tidak punya langkah hapus, jadi setiap run meninggalkan satu record di namespace test. Disengaja?
3. (`ags-assistant`) Config `promptfooconfig-accelbyte-customer-support.yaml` dan red team-nya memakai `projectId: accelbyte-customer-support`, yang di-rename menjadi `accelbyte-basic-support` di commit `cae2d26` (2026-04-10). Apakah red team ini masih dijalankan dari tempat lain?
4. (Program) Teks M8 menyebut testcontainers untuk unit/integration. Core service memakai `docker-compose-test.yaml`; testcontainers-go hanya di `custom-service-manager` dan `observability-manager`. Apakah program perlu diperbarui?
5. (Do) "Run the sanity suite against your dev namespace": `tests/sanity/` hanya multiplayer dan butuh fixture namespace. Namespace mana yang dipakai untuk Do, dan apakah fixture-nya boleh dibuat di `dzakwan-rpsarena`?

## Catatan

- `mutation-audit` di `qa/integration-tests` bukan mutation testing. Skill ini mengklasifikasi wrapper API yang mengubah singleton namespace (misalnya grup `GCloudsavePlugin`: `UpdatePluginConfig`, `DeletePluginConfig`) supaya `run-cycle` tidak menjadwalkan suite yang bentrok.
- 8 suite memanggil `util.RefuseIfParallel()` (device_ban, gdpr, login_allowlist, login_queue, steam_multi_app_ids, lobby di abqa, sanity, smoke). `docs/HOWTO-QA-AUTOMATION.md:1219` masih menulis "Start with 2-4 runners", bertentangan dengan penjelasan di atasnya.
- `extend-system-test`: `makefile:32` (`test_cicd`) memanggil binary tanpa subcommand `run` dan dengan flag yang tidak ada di `main.go`. README menautkan `tests/tests.go`, padahal `tests/test.go`.
- `ags-assistant`: repo tidak punya file pipeline CI; `make test` menjalankan Jest dengan `--network=none`. `CLAUDE.md:43-45` dan `tests/promptfoo/README.md` menyebut script yang tidak ada (`npm run eval`, `eval:watch`, `promptfooconfig.yaml`). `redteam:summarize` membaca `output/redteam-results.json`, sedangkan eval menulis ke `redteam-results-accelbyte-customer-support.json`.
- `qa/integration-tests/INTEGRATION-CHECK.md` adalah laporan verifikasi milestone v1 (2026-02-05), bukan panduan menjalankan integration check.
- Eval Jest offline `ags-assistant` tidak dijalankan karena `node_modules` belum terpasang di monorepo. Promptfoo tidak dijalankan (butuh API key dan biaya).
- Tidak ada repo, environment, tiket, atau halaman Confluence yang diubah.
