# M6 · How code ships here

Checklist untuk menyelesaikan M6 New Engineer Program. Tracker: Notion → database **Checklist**, item M6 di kolom `Dzakwan`.

**Goal M6:** follow one change from commit to customer environment, and name every gate it passes.

## Status

| Item | Tipe | Isi | Status |
| --- | --- | --- | --- |
| Persiapan | Setup | Pasang flux CLI (untuk Do); opsional `git -C ~/projects/ags-pseudo-monorepo pull` (lokal 12 commit di belakang `origin/main`) | flux 2.10.1 terpasang; perintah `flux build` diverifikasi 2026-11-30 |
| M6.1 | Learn | Git dan PR: Conventional Commits, branch dengan Jira key, PR review channel, triage temuan AI Code Reviewer | materi siap 2026-11-30 |
| M6.2 | Learn | AGS Definition of Done: tiga aturan dan alasan kenapa hanya tiga | materi siap 2026-11-30 |
| M6.3 | Learn | CI: build di GitLab/Jenkins, migrasi ke Bitbucket Pipelines, arti `success (other commit)` di `ci-status.ts` | materi siap 2026-11-30 |
| M6.4 | Learn | SDK codegen: OpenAPI → `justice-codegen-sdk-spec` (JSON patch) → modular SDK → `ags-cli` | materi siap 2026-11-30 |
| M6.5 | Learn | Deploy (GitOps): `infra/iac` (Terragrunt, Flux, tier, Atlantis) dan `infra/deployments` (overlay, image tag) | materi siap 2026-11-30 |
| M6.6 | Learn | Release setelah reorg: dipimpin tim, CR, maintenance window, Customer Portal, AAX, CalVer | materi siap 2026-11-30 |
| M6 Do | Do | `flux build` satu overlay; lacak satu perubahan lewat CI, image tag, event Customer Portal, release note | perintah terverifikasi 2026-11-30 (flux build perlu base Session lokal karena base remote SSH tidak bisa diunduh `flux build`). Contoh yang dilacak: session `8af9124a` |
| M6 Prove | Prove | One-pager "life of a change": setiap gate dan pemiliknya | draft Confluence [06. Life of a Change](https://accelbyte.atlassian.net/wiki/spaces/AI/pages/5273714705) (English, 2026-12-01); diagram `docs/m6-prove/life-of-a-change.png` + `.svg` belum dilampirkan (API menolak attachment ke page draft); lima bukti di luar Git ditandai "Not visible to me yet" |
| Meet | Meet | Release Management dan ReleaseOps | |

## Materi

| Artifact | Isi |
| --- | --- |
| [Jalan Satu Perubahan](https://claude.ai/artifact/HAnpiPwACtCR8kMR4i1FCt) | **Mulai di sini.** Satu cerita (sekitar 20 menit): tujuan belajar, enam bab dari menulis commit sampai produksi pelanggan untuk perbaikan Session `8af9124a`, tabel "siapa memutuskan apa" (jawaban Prove), dan tugas Do. Ditulis ulang 2026-11-30 setelah versi pertama terlalu padat |

Enam halaman di bawah ini adalah bacaan lanjutan, tidak wajib. Isinya bukti lengkap, kode, dan ketidakcocokan antar-dokumen per topik.

| Artifact | Isi |
| --- | --- |
| [M6.1 Commit, Branch, Review](https://claude.ai/artifact/J28F4Vi938KmSXYH5F5bTn) | Anatomi `8af9124a`, statistik 100 subject Session, aturan hari ini vs AGS Commit Convention (usulan, warn-only), gate PR target, AI Code Reviewer dan tabel triage |
| [M6.2 Tiga Aturan Selesai](https://claude.ai/artifact/PWCvJWV5qvR5k3J9m18MxL) | `tests-updated`, `public-docs`, `kb-context` dicoba pada `8af9124a`; kenapa hanya tiga (56/42/30% → 16-23%); cerita `.ags/dod.yaml`; ujian masuk aturan baru |
| [M6.3 Pipeline yang Membangun Mirror](https://claude.ai/artifact/SB7Da75LLuhDGBPKZrtPoe) | GitLab/Jenkins/Bitbucket, code map `classifySha` + `statusText`, arti `success (other commit)`, migrasi ke Bitbucket Pipelines, file dual-run Session |
| [M6.4 Dari OpenAPI ke ags](https://claude.ai/artifact/3FipccSyUpYMdXvQpxGFaP) | `getGameSession` dari scrape → patch → spec → Go/TS SDK → `session.ts:92` → cache `ags`; kenapa spec tidak boleh diedit tangan |
| [M6.5 Dua Repo Penyetir Cluster](https://claude.ai/artifact/NVCAGqWHNczYmLNANgMEiU) | iac vs deployments, tier, Atlantis, overlay `ref=` vs `newTag`, Flux (58 env) vs Jenkins dispatcher, perintah `flux build` |
| [M6.6 Rilis Dipimpin Tim](https://claude.ai/artifact/YbrZQLkonPU2fQcV5YUXTR) | Kalimat program vs kenyataan, runbook fase A-E pada 3.38.0, aturan CR/MW/email, tiga fakta pelanggan, rancangan pack/nightly, hotfix Path A/B (AAX-4030) |
| [Prove: Life of a Change](https://claude.ai/artifact/9b42CPoyBLq1LutQ9GF6U3) | Draft one-pager: 15 gate untuk `8af9124a` dengan pemilik dan bukti, lima isian `[isi: …]` yang butuh akses user |

## Contoh berjalan

Satu perbaikan Session (layanan yang dipanggil RPS Arena setiap match), dilacak dari commit sampai environment pelanggan:

| Tanggal (UTC) | Gate | Bukti |
| --- | --- | --- |
| 2026-10-27 08:05 | PR #1232 (`fix/ASP-13448-p2p-leader-session-ended`) di-merge ke `master` | `justice-session-service` `8af9124a` `fix(session): notify members when the P2P leader leaves or disconnects` |
| 2026-10-29 05:07 | Image `master-a1d70d27-1793250401` di-pin otomatis ke environment internal | `deployments` `7e4e1758b96` (AB Deploy Automation) |
| 2026-11-04 08:19 | Tag service `3.38.0` | `justice-session-service` `347ca978` (Jenkins) |
| 2026-11-18 07:00 | AGS `2026.6.1.3` diterapkan ke `dreamhaven/justice/prod` (session `3.36.1` → `3.38.0`) | `deployments` `aa67015ed24` (Build AccelByte) |

Contoh kedua (jalur hotfix): AAX-4030, perbaikan keamanan P0 di IAM (`f0f333c04`, tag `7.44.2`), masuk RC 2026.6 dan hotfix terpisah untuk environment 2026.5 lewat `hotfix/7.43.2`. Detail celahnya sengaja tidak ditulis di materi.

## Sumber terkunci

| Repo | Commit |
| --- | --- |
| `ags-pseudo-monorepo` | `9495e22` (`origin/main` `2537737`) |
| `justice-session-service` | `e4d7d3c5` |
| `justice-iam-service` | `1587f398` |
| `deployments` | `e3a07999704` |
| `iac` | `048987b302` |
| `justice-codegen-sdk-spec` | `641e1e67` |
| `justice-codegen-modular-sdk` | `c410ec4` |
| `justice-codegen-go-modular-sdk` | `bf8667ef9` |
| RPS Arena | `9b238f7` |

Confluence (dibaca 2026-11-30): "AGS Definition of Done" dan "AGS Commit Convention" (space Release Management), "AGS delivery tech spec: release end to end" (mirror `internal-ags-delivery`, status Draft), runbook "AGS Release, Change Request, and Maintenance Window" (2026-07-27), halaman AI Code Reviewer (space AI), Jira AAX-4030. `ags` 0.5.4.

## Persiapan

- [x] Pasang flux CLI (lihat https://fluxcd.io/flux/installation/). Cek dengan `flux --version`. Perintah `flux build` versi benar ada di hub, langkah Tugasmu 4.
- [ ] Opsional: `kustomize build` overlay session butuh akses SSH ke Bitbucket untuk remote base.

## Meet: pertanyaan untuk Release Management dan ReleaseOps

1. Di mana channel review PR yang dimaksud program? Tidak ditemukan di repo atau Confluence.
2. Apa "company release report", dan apakah AAX (release board di AGS Commit Convention) sumbernya?
3. Apakah `activityId` di commit rilis `deployments` adalah id event Customer Portal?
4. Dua image dari satu commit Session, 4 menit berselang (`master-e4d7d3c5-…` dan `master-e4d7d3c-…`): apakah ini dual-run Jenkins + Bitbucket?
5. Overlay Session internal dipindah ke `_mark-for-deletion/` (PR #40667) lalu dibuat ulang tanpa file pendukung oleh bot. Apakah Session internal sekarang berjalan sebagai modul `ags-multiplayer-go`?
6. Apakah daftar API path pusat DoD mencakup `pkg/session/api/`?
7. Deadline approval High Impact: 5×24 jam atau 3×24 jam? Siapa yang mengeset Released untuk hotfix hari ini?

## Catatan

- Rancangan release di `internal-ags-delivery` (pack `release-packs/vYYYY.MM.N`, nightly, CR sebagai PR) masih Draft. Menurut tabel §11-nya, pipeline PR Bitbucket baru berjalan di service pilot (dual-run dengan Jenkins), sedangkan pack nightly, Git BOM, dan CR lewat Jira belum dibangun. Materi menandai setiap langkah "berjalan hari ini" atau "rancangan target".
- Perintah Do memakai overlay `dreamhaven/justice/prod/services-overlay/justice-session-service` karena overlay internal hanya berisi `kustomization.yaml` (file yang dirujuknya hilang dari Git), jadi tidak bisa dirender.
- Drift penting (detail di setiap halaman): `ci-status.ts` mengembalikan `null` (bukan `unknown`) saat SHA pipeline kosong sehingga tercetak `success` polos; feed SDK `stage_extend-sdk` berhenti 2026-07-08; README `deployments` baris 3 vs 71 soal Flux; `ags-repos.yaml` masih mencatat Session di GitLab padahal pipeline Bitbucket aktif sejak 2026-10-19; hitungan CI berbeda di empat tempat.
- Tidak ada repo, pipeline, environment, atau halaman Confluence yang diubah untuk materi ini.
