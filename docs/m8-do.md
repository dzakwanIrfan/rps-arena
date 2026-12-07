# M8 Do · sanity suite + AFT-535

Tugas Do dari program: *Run the sanity suite against your dev namespace. Take one open AFT QA-automation ticket (a flaky or failing nightly case) or add one missing test case. Break the code on purpose and watch the test go red.*

Rencana yang dipilih (2026-12-03):

- **Sanity suite** dijalankan ke game namespace baru khusus QA di studio `dzakwan` (Shared Cloud internal), supaya `dzakwan-rpsarena` tetap bersih.
- **Tiket: AFT-535.** Test ABQA-TC-6972 (`admin_portal_logout_test.go`) gagal: setelah admin logout, token lama masih diterima. Tiket lain yang dicek sudah selesai di repo (AFT-247 lewat PR #427, AFT-260 Done, semua item AFT-261 sudah berlabel).
- Semua langkah bisa dikerjakan sendiri. Total sekitar 3 jam, sebagian besar menunggu test.

Repo kerja: `~/projects/ags-pseudo-monorepo/qa/integration-tests` (master `e91a6bb`). Semua path di bawah relatif ke folder itu, kecuali disebut lain.

## Aturan

- Password dan secret hanya kamu ketik sendiri di file `.env` repo QA. Jangan tempel ke chat Claude, tiket, atau PR. `.env` sudah di-gitignore (`.gitignore:55`).
- Jangan isi `FIXTURE_STATE_FILE`. Tanpa itu, test membaca `.env` saja. Kalau diisi, state milik environment lain bisa diam-diam mengganti namespace target (`model/config.go:341-361`).
- Satu suite per run, `RUNNER_COUNT=1`, `RETRY_COUNT=1`. Shared Cloud membatasi sekitar 30 user online per namespace dan 500 request per menit per user.

## Ke mana perubahanmu pergi

- **`ags-pseudo-monorepo` hanya wadah.** Isinya clone repo-repo AccelByte yang diletakkan berdampingan. Setiap folder adalah repo git sendiri, dengan branch dan riwayat sendiri (`ags-pseudo-monorepo/CLAUDE.md:3-6`). Monorepo meng-ignore folder-folder itu (`.gitignore:205` untuk `qa/integration-tests/`).
- **`qa/integration-tests` adalah repo QA sungguhan.** Remote-nya `git@ssh.bitbucket.org:accelbyte/justice-play-automation-test.git`. Branch dan PR dari folder ini masuk ke repo QA itu, bukan ke monorepo. Commit lokal tidak ke mana-mana sampai kamu push.
- **PR ini tidak bisa mengubah service.** Repo QA hanya berisi test dan tool, tanpa deploy apa pun. Kode IAM ada di repo terpisah (`justice-iam-service`).
- **Tapi master repo QA dijalankan setiap malam.** Pipeline QA terpisah (`test-qa-automation-pipeline` di GitLab) mengambil master dan menjalankan cycle dari `config/test-cycles.yaml`. Suite `foundation/iam` ada di 24 cycle, termasuk environment produksi pelanggan (`dh-prod`, `starbreeze-prod`, `shrapnel-prod`, `shared-cloud-prod`, dan lainnya). Hasilnya dilapor ke QMetry. Jadi PR yang salah tidak merusak service, tapi bisa membuat laporan nightly salah (merah palsu atau hijau palsu) dan menjalankan efek samping test di environment itu.
- **Efek samping perubahan yang direkomendasikan kecil.** Test login sebagai sesi baru, lalu me-revoke token sesi itu saja. `POST /iam/v3/oauth/revoke` hanya mencabut satu token yang dikirim (`justice-iam-service/pkg/oauth/api/v3handlers.go:622`), bukan semua sesi akun admin. Sesi admin yang dipakai suite lain punya token sendiri dan tidak terdampak.

---

## Langkah 0 · Persiapan (10 menit)

```bash
cd ~/projects/ags-pseudo-monorepo/qa/integration-tests
git checkout master && git pull
git checkout -b AFT-535-admin-logout-revocation
docker info >/dev/null && echo docker-ok
git remote -v    # harus justice-play-automation-test, bukan ags-pseudo-monorepo
```

Branch ini dibuat di repo QA (`justice-play-automation-test`), bukan di monorepo.

## Langkah 1 · Siapkan namespace QA di Admin Portal (15 menit, kamu yang klik)

Game namespace QA yang dipakai: `dzakwan-m8qa` (tampil sebagai **m8qa** di Admin Portal).

### 1.1 · Pastikan kamu di namespace yang benar

1. Buka `https://dzakwan.internal.gamingservices.accelbyte.io/admin/`.
2. Lihat kotak namespace di kiri atas sidebar. Harus tertulis **m8qa**. Kalau bukan, klik kotak itu dan pilih **m8qa**.
3. Cek address bar: harus berisi `/admin/namespaces/dzakwan-m8qa/`.

Semua langkah 1.2 dan 1.3 dilakukan di namespace ini, bukan di `dzakwan-rpsarena`.

### 1.2 · Aktifkan login Device ID

Suite `matchmaking_v2` membuat user yang login dengan device ID (`matchmaking_cross_platform_test.go:84`). Tanpa langkah ini, spec itu gagal.

1. Di sidebar, buka **FOUNDATIONS** > **3rd Party Integrations** > **Auth & Account Linking**.
2. Klik **+ Add New**. Halaman **Select login provider** terbuka.
3. Pilih tab **Device** (atau tetap di tab **All**), lalu klik kartu **Device** (label "In-game login", "AGS handled").
4. Dialog **Set Up Device login provider** muncul. Isi:

   | Field | Isi | Keterangan |
   | --- | --- | --- |
   | **Platform ID** | biarkan `device` | Diisi otomatis, tidak bisa diubah |
   | **Redirect URI** | `http://127.0.0.1` | Ketik persis. Ini nilai default yang dipakai dokumentasi AGS |

5. Klik **Add & Activate**, bukan **Add**. **Add** hanya membuat provider tanpa mengaktifkannya.
6. Hasil yang diharapkan: kamu kembali ke halaman **Auth & Account Linking**, dan ada baris **Device** dengan status aktif.

Kalau terlanjur klik **Add**: klik baris **Device**, nyalakan toggle **Status** di bagian atas dialog, lalu klik **Save**.

Kenapa `http://127.0.0.1` aman: login device tidak memakai redirect browser. Game hanya mengirim device ID ke IAM dan langsung menerima token. Field ini tetap wajib diisi di form, jadi dokumentasi memakai alamat lokal. Fixture QA bahkan mendaftarkan `device` dengan Redirect URI kosong lewat API (`fixture/fixtures/native_platforms.go:163`).

### 1.3 · Buat IAM client untuk test

Test user login lewat client ini (password dan device ID).

1. Di sidebar, buka **FOUNDATIONS** > **Identity & Access** > **IAM Clients**.
2. Klik **Create New**. Jendela **What is this client for?** muncul.
3. Pilih template **Player Sign-in**, lalu klik **Continue**. Template ini membuat client **Public** (tanpa secret) dan tanpa permission tambahan. Itu yang dibutuhkan: izin test user datang dari akun user itu sendiri.
4. Halaman **New IAM Client** terbuka. Di bagian **Basic Info**:

   | Field | Isi |
   | --- | --- |
   | **Client Name** | `m8qa-sanity` |
   | **Description** | `QA sanity suite M8` (opsional) |

5. Di bagian **Client Settings**:

   | Field | Isi |
   | --- | --- |
   | **Redirect URI** | pilih **Localhost** (menjadi `http://127.0.0.1`), tanpa port |
   | **Platform** | kosongkan |

6. Jangan buka **Advanced Configurations**. Biarkan scope dan masa berlaku token default.
7. Klik **Create**.
8. Kembali di daftar **IAM Clients**, klik **View** pada `m8qa-sanity`. Salin **Client ID** (32 karakter hex). Ini `GAME_CLIENT_ID` di `.env`. `GAME_CLIENT_SECRET` dibiarkan kosong karena client-nya Public.

Cek opsional lewat CLI (read-only):

```bash
ags iam clients list --namespace dzakwan-m8qa --format json --no-input
```

Hasil yang diharapkan: ada client dengan `clientName` `m8qa-sanity` dan `oauthClientType` `Public`.

### 1.4 · Catat dua URL

| Key `.env` | Nilai | Dari mana |
| --- | --- | --- |
| `BASE_URL` | `https://dzakwan.internal.gamingservices.accelbyte.io` | URL studio, sama dengan address bar Admin Portal |
| `SUBDOMAIN_URL` | `https://dzakwan-m8qa.internal.gamingservices.accelbyte.io` | URL game namespace QA |

Cek keduanya hidup (tanpa login):

```bash
for u in https://dzakwan.internal.gamingservices.accelbyte.io https://dzakwan-m8qa.internal.gamingservices.accelbyte.io; do
  printf "%s -> " $u; curl -s -o /dev/null -w "%{http_code}\n" $u/iam/version
done
```

Hasil yang diharapkan: dua baris `200` (sudah dicek 2026-12-03).

Kenapa dua URL: di Shared Cloud, client Admin Portal terdaftar di URL studio. Login admin lewat URL game ditolak dengan errorCode 20030 "subdomain mismatch" (komentar `adminPortalBaseURL` di `api/test_client.go:1311-1320`).

## Langkah 2 · Ambil `ADMIN_PORTAL_CLIENT_ID` (5 menit)

Ini client ID publik milik Admin Portal, bukan client yang kamu buat. Siapa pun yang membuka halaman login Admin Portal menerima nilai ini, jadi bukan secret.

Di build Admin Portal Shared Cloud sekarang (dicek 2026-12-03), nilainya ditulis langsung di HTML halaman `/admin/` sebagai `window.__ENV__`. Build lama menaruhnya di file JS, dan tool `tools/purge-test-users/clientid.go` di repo QA masih hanya memindai file JS. Perintah ini mengecek keduanya:

```bash
B=https://dzakwan.internal.gamingservices.accelbyte.io   # BASE_URL kamu
{ curl -s $B/admin/ | grep -oE 'APP_SECURITY_CLIENT_ID":"[0-9a-f]{32}"'
  for a in $(curl -s $B/admin/ | grep -oE '/admin/assets/[^"]+\.js'); do
    curl -s $B$a | grep -oE 'APP_SECURITY_CLIENT_ID:"[0-9a-f]{32}"'
  done; } | sort -u
```

Hasil yang diharapkan: satu baris `APP_SECURITY_CLIENT_ID":"<32 karakter hex>"`. Ambil 32 karakter di dalam tanda kutip terakhir.

Tanpa nilai ini, login admin jatuh ke game client. Akibatnya kamu masuk antrean login pemain (10244 "game max ccu reached") dan endpoint admin menolak token-nya (20013) (`api/test_client.go:1388-1400`).

## Langkah 3 · Tulis `.env` (5 menit)

Buat file `.env` di folder repo QA dan isi sendiri. Satu `KEY=value` per baris, tanpa tanda kutip, karena `docker --env-file` membaca tanda kutip apa adanya.

```
IS_SHARED_CLOUD_ENVIRONMENT=true
BASE_URL=https://dzakwan.internal.gamingservices.accelbyte.io
SUBDOMAIN_URL=https://dzakwan-m8qa.internal.gamingservices.accelbyte.io
GAME_NAMESPACE=dzakwan-m8qa
PUBLISHER_NAMESPACE=dzakwan
ADMIN_USERNAME=<email admin kamu>
ADMIN_PASSWORD=<password kamu>
ADMIN_PORTAL_CLIENT_ID=<hasil langkah 2>
GAME_CLIENT_ID=<client langkah 1.3>
GAME_CLIENT_SECRET=
```

## Langkah 4 · Jalankan sanity suite (sekitar 1,5 jam)

```bash
make build    # sekali: image Docker justice-play-automation-test:latest
mkdir -p state storage builds reports   # sekali: folder yang di-mount ke container
```

`mkdir -p state` wajib di clone baru. Target `test-by-directory` me-mount `state/` (tempat ledger test user) tapi tidak membuatnya. Hanya target `test` dan `compile-tests` yang membuatnya (`Makefile:256-258, 282-285`). Tanpa folder ini Docker berhenti dengan `bind source path does not exist: .../state/` dan `Error 125`. Isi `state/` sudah di-gitignore.

**Dipilih 2026-12-04: hanya suite `chat`** (2 spec), cukup untuk membuktikan setup benar. Teks program tidak mewajibkan semua suite. Lima suite lain di bawah tetap ada sebagai opsional.

Jalankan satu suite per perintah, dari yang paling kecil. Tempel **satu baris**, tunggu sampai selesai dan baca hasilnya, baru baris berikutnya:

```bash
TEST_DIRECTORY=sanity/chat  LABEL_FILTER='!AMS' RETRY_COUNT=1 RUNNER_COUNT=1 make test-by-directory
TEST_DIRECTORY=sanity/lobby LABEL_FILTER='!AMS' RETRY_COUNT=1 RUNNER_COUNT=1 make test-by-directory
TEST_DIRECTORY=sanity/party LABEL_FILTER='!AMS' RETRY_COUNT=1 RUNNER_COUNT=1 make test-by-directory
TEST_DIRECTORY=sanity/game_session LABEL_FILTER='!AMS' RETRY_COUNT=1 RUNNER_COUNT=1 make test-by-directory
TEST_DIRECTORY=sanity/matchmaking_v2 LABEL_FILTER='!AMS' RETRY_COUNT=1 RUNNER_COUNT=1 make test-by-directory
TEST_DIRECTORY=sanity/session_configuration LABEL_FILTER='!AMS' RETRY_COUNT=1 RUNNER_COUNT=1 make test-by-directory
```

Pakai tanda kutip **tunggal** `'!AMS'`. Di bash interaktif, `!` di dalam tanda kutip ganda dibaca sebagai history expansion ("ulangi perintah terakhir yang diawali AMS"), lalu bash menolak perintahnya dengan `bash: !AMS: event not found` sebelum `make` sempat jalan. Alternatifnya, matikan history expansion di terminal itu dengan `set +H`. Di dalam Makefile nilainya aman, karena Makefile menjalankan perintah lewat `/bin/sh` non-interaktif (`Makefile:20-21`).

Tanda filter terbaca: di awal output Ginkgo ada baris `Will run N of M specs`.

Hal yang perlu diperhatikan:

- Tulis nilai `!AMS` persis seperti itu. `session_configuration` hanya melewati pengecekan fleet kalau filternya sama persis dengan string ini. String lain, misalnya `"!AMS && !P2P"`, membuatnya mencari fleet AMS lalu gagal.
- Lewati `sanity/mpv2_with_ams` (butuh `FLEET_ID`; dengan `!AMS` jumlah spec-nya 0 dan target `make` gagal) dan `sanity/p2p` (butuh TURN server).
- Setiap suite membuat session template, ruleset, dan match pool sendiri dengan nama acak. Kamu tidak perlu menyiapkan apa pun.

Hasil yang diharapkan, dari baseline tim QA di Shared Cloud (`CHANGELOG.md:1729-1736`):

| Suite | Spec | Hasil yang diharapkan |
| --- | --- | --- |
| chat | 2 | lulus |
| lobby | 5 | lulus |
| party | 57 | lulus |
| game_session | 39 | lulus, mungkin 1 gagal karena timeout notifikasi WebSocket 60 detik |
| matchmaking_v2 | 47 | lulus, mungkin 2 gagal dan 1 flaky, sebab yang sama |
| session_configuration | 24 | lulus (spec AMS dilewati) |

Membaca kegagalan:

```bash
jq -r '.[]|.SpecReports[]|select(.State=="failed" or .State=="panicked")|"\(.ContainerHierarchyTexts|join(" > ")) > \(.LeafNodeText)\n  \(.Failure.Location.FileName):\(.Failure.Location.LineNumber)\n  \(.Failure.Message)"' reports/report-*.json
```

Kalau pesan kegagalan memuat `112112` (Lobby menolak koneksi karena batas CCU) atau `10244` (antrean login penuh), itu batas Shared Cloud, bukan bug. Tunggu sekitar 1 jam atau jalankan suite berikutnya dulu.

Setelah setiap run, Makefile menghapus test user yang dibuat lewat `make cleanup-test-users` (daftarnya dicatat di `state/test-users/<TEST_RUN_ID>/`).

## Langkah 5 · AFT-535 (sekitar 45 menit)

### 5a · Reproduksi

```bash
TEST_DIRECTORY=abqa/foundation/iam FOCUS_FILE=admin_portal_logout_test.go \
  LABEL_FILTER="ABQA-TC-6972" RETRY_COUNT=1 RUNNER_COUNT=1 make test-by-directory
```

Suite IAM bisa boot tanpa fixture. Tanpa `FIXTURE_STATE_FILE`, login fixture game-admin di `BeforeSuite` dilewati (`iam_suite_test.go:222-226`).

Catat di langkah mana test gagal.

**Hasil nyata di Shared Cloud internal (2026-12-04, run `make-20261204T015651-f07d00`):** login berhasil, tapi test gagal **sebelum logout**:

```
[FAILED] token should be valid before logout
Expected
    <int>: 404
to be <
    <int>: 300
In [It] at: .../admin_portal_logout_test.go:50
```

Ini belum gejala tiket. Penyebabnya validasi subdomain di Shared Cloud:

- Token admin dibuat dengan client Admin Portal, jadi namespace di dalam token adalah studio `dzakwan`.
- Probe dikirim ke `testConfig.BaseUrl` (baris 48 dan 63), yang di Shared Cloud adalah URL game `dzakwan-m8qa...` (`model/config.go:245-251`).
- IAM menolak token yang namespace-nya tidak sama dengan bagian pertama hostname. Jawabannya 404 dengan errorCode **20030 "subdomain mismatch"** (`core/justice-iam-service/pkg/apicommon/authfilter.go:69-75, 513-539`, kode di `pkg/event/constant.go:2341`).
- Pengecekan ini hanya jalan kalau `SUBDOMAIN_VALIDATION_ENABLED=true` (default `false`, `main.go:601`). Di Shared Cloud aktif, di ab-dev (tempat tiket ditulis) tidak. Itu sebabnya di ab-dev probe dapat 200 dan test baru gagal di langkah terakhir.
- Bukti tambahan: tanpa token, `GET /iam/v3/admin/roles` di kedua host menjawab 401 (route-nya ada). Dengan token pemain `dzakwan-rpsarena` ke host `dzakwan-rpsarena`, jawabannya 403 `ADMIN:ROLE`, karena subdomain cocok.

**Perbaikan tahap 1 (Shared Cloud).** Arahkan login dan probe ke URL studio. Di environment lain `StudioBaseUrl` kosong, jadi perilakunya tidak berubah (`model/config.go:36, 249`).

Buka `tests/abqa/foundation/iam/admin_portal_logout_test.go`. Ada tiga edit. Teks "cari" di bawah sama persis dengan file asli di master `e91a6bb`. Indentasi di file Go memakai **tab**, jadi kalau editor-mu mengubah tab jadi spasi, jalankan `gofmt` di akhir.

**Edit 1 · baris 34-35.** Cari:

```go
			By("Step 1 - Logging in a dedicated admin client (separate from the shared adminUser)")
			logoutClient, err := api.LoginAdminTestClient(testConfig)
```

Ganti dengan:

```go
			By("Step 1 - Logging in a dedicated admin client (separate from the shared adminUser)")
			// Shared Cloud: log in on the studio URL, where the admin-portal client and its token belong.
			logoutClient, err := api.LoginStudioAdminTestClient(testConfig)
```

**Edit 2 · baris 47-48.** Cari:

```go
			By("Verifying the token works before logout (sanity check)")
			statusBefore, err := probeAuthenticatedEndpoint(testConfig.BaseUrl, capturedAccessToken)
```

Ganti dengan (ada 7 baris baru di atas `By`):

```go
			// Shared Cloud: the token belongs to the studio namespace, so IAM rejects it on the game
			// subdomain with 404 errorCode 20030 "subdomain mismatch". StudioBaseUrl is empty elsewhere.
			probeBaseURL := testConfig.BaseUrl
			if testConfig.StudioBaseUrl != "" {
				probeBaseURL = testConfig.StudioBaseUrl
			}

			By("Verifying the token works before logout (sanity check)")
			statusBefore, err := probeAuthenticatedEndpoint(probeBaseURL, capturedAccessToken)
```

**Edit 3 · baris 63** (di dalam `Eventually`). Cari:

```go
				return probeAuthenticatedEndpoint(testConfig.BaseUrl, capturedAccessToken)
```

Ganti dengan:

```go
				return probeAuthenticatedEndpoint(probeBaseURL, capturedAccessToken)
```

Fungsi `probeAuthenticatedEndpoint` di bawah file (baris 79 dan seterusnya) **tidak** diubah, karena base URL sudah dikirim sebagai parameter.

**Cek hasil editmu** (dari folder `qa/integration-tests`):

```bash
git diff --stat
# harus: 1 file changed, 11 insertions(+), 3 deletions(-)
~/projects/rps-arena/.tools/go/bin/gofmt -l tests/abqa/foundation/iam/admin_portal_logout_test.go
# harus kosong. Kalau nama file muncul, rapikan dengan: gofmt -w <file yang sama>
git diff
```

`git diff` harus sama dengan ini (sudah dicek di salinan, `gofmt` dan `go vet` bersih):

```diff
@@ -32,7 +32,8 @@ var _ = Describe("Admin Portal Logout",
 		// ABQA-TC-6972
 		It("should revoke the access token when an admin logs out of the Admin Portal", Label("ABQA-TC-6972"), func() {
 			By("Step 1 - Logging in a dedicated admin client (separate from the shared adminUser)")
-			logoutClient, err := api.LoginAdminTestClient(testConfig)
+			// Shared Cloud: log in on the studio URL, where the admin-portal client and its token belong.
+			logoutClient, err := api.LoginStudioAdminTestClient(testConfig)
 			Expect(err).ShouldNot(HaveOccurred())
 			Expect(logoutClient).ShouldNot(BeNil())
 
@@ -44,8 +45,15 @@ var _ = Describe("Admin Portal Logout",
 			capturedAccessToken := *tokenBeforeLogout.AccessToken
 			Expect(capturedAccessToken).ShouldNot(BeEmpty())
 
+			// Shared Cloud: the token belongs to the studio namespace, so IAM rejects it on the game
+			// subdomain with 404 errorCode 20030 "subdomain mismatch". StudioBaseUrl is empty elsewhere.
+			probeBaseURL := testConfig.BaseUrl
+			if testConfig.StudioBaseUrl != "" {
+				probeBaseURL = testConfig.StudioBaseUrl
+			}
+
 			By("Verifying the token works before logout (sanity check)")
-			statusBefore, err := probeAuthenticatedEndpoint(testConfig.BaseUrl, capturedAccessToken)
+			statusBefore, err := probeAuthenticatedEndpoint(probeBaseURL, capturedAccessToken)
 			Expect(err).ShouldNot(HaveOccurred())
 			Expect(statusBefore).Should(BeNumerically("<", 300),
 				"token should be valid before logout")
@@ -60,7 +68,7 @@ var _ = Describe("Admin Portal Logout",
 
 			By("Verifying: the previously-issued access token is rejected (redirected to login / unauthorized)")
 			Eventually(func() (int, error) {
-				return probeAuthenticatedEndpoint(testConfig.BaseUrl, capturedAccessToken)
+				return probeAuthenticatedEndpoint(probeBaseURL, capturedAccessToken)
 			}, "10s", "1s").Should(Equal(http.StatusUnauthorized),
 				"the token used before logout should be revoked and rejected after logout")
 		})
```

Login juga dipindah ke URL studio karena `POST /iam/v3/logout` memakai filter user yang sama (`v3api.go:1100`). Kalau dipanggil ke host game, logout juga akan ditolak 20030.

Jalankan ulang perintah di atas. Hasil yang diharapkan: lolos "Verifying the token works before logout", logout berhasil, lalu **gagal setelah 10 detik** di langkah terakhir dengan `200` padahal yang diharapkan `401`. Ini gejala AFT-535, sekarang tereproduksi di Shared Cloud. Lanjut ke 5b dan 5c.

### 5b · Penyebabnya (sudah dicek di kode)

Test memanggil `logoutClient.Logout()`. Fungsi itu memanggil `POST /iam/v3/logout` (`api/test_client.go:1252-1255`).

Di IAM, endpoint itu hanya menghapus cookie `access_token` dan `refresh_token`. Ia baru memasukkan token ke revocation list kalau `REVOKE_TOKEN_ON_LOGOUT_ENABLED=true` (`core/justice-iam-service/pkg/oauth/api/v3handlers.go:10050`). Default flag itu `false` (`main.go:126`, `deployment/k8s/kustomize-manifest/configmap.service.yaml:281`). Tidak ada overlay di `infra/deployments` yang mengubahnya.

Jadi access token lama tetap valid sampai kedaluwarsa (default 3600 detik). Test menunggu 10 detik, mendapat 200 terus, lalu gagal.

Tiga hipotesis di tiket dan jawabannya:

| Hipotesis tiket | Jawaban dari kode |
| --- | --- |
| 1. Revocation butuh lebih dari 10 detik | Salah. IAM memuat ulang revocation list dari Redis setiap 1 detik (`server/server.go:453-456`). Token yang benar-benar di-revoke ditolak dalam 1-2 detik. |
| 2. Token divalidasi lokal sebagai JWT sampai kedaluwarsa | Sebagian benar. IAM mengecek tanda tangan JWT secara lokal, tapi juga mengecek revocation list di setiap request (`pkg/apicommon/apicommon.go:416-447`). Masalahnya, token ini tidak pernah masuk ke list itu. |
| 3. Perlu revoke eksplisit | Benar. `POST /iam/v3/oauth/revoke` dengan Basic auth dari client yang menerbitkan token memasukkan token ke revocation list (`v3handlers.go:506-622`). Kalau client-nya beda, IAM menjawab 400 `invalid_grant` dan tidak me-revoke apa pun. |

Test ini meniru UI dengan benar. Menu My Account > Logout di Admin Portal memanggil `LogoutPage` → `clearCurrentSessionAndRedirectToLogin` → `doLogout`, yang juga hanya `POST /iam/v3/logout` (`web/justice-adminportal-website/modules/ap-global-shared/src/session-premium/sessionUtilsPremium.ts:48-66`). Yang salah adalah ekspektasinya: dengan konfigurasi default, logout produk memang tidak me-revoke access token.

Ini sama dengan yang kamu kenal dari RPS Arena. [revocationList.ts](../apps/server/src/ags/revocationList.ts) hanya menolak token yang sudah masuk revocation list. Token yang tidak pernah di-revoke tetap lolos.

### 5c · Perbaikan test tahap 2: revoke eksplisit

Tahap 1 terbukti: run `make-20261204T021725-6ffa87` lolos sanity check dan logout, lalu gagal di baris 72 setelah 10 detik dengan `Expected <int>: 200 to equal <int>: 401`. Gejala AFT-535 tereproduksi di Shared Cloud.

Tahap 2 menambah revoke eksplisit. Ada tiga edit lagi di file yang sama. Teks "cari" di bawah sama persis dengan file-mu setelah tahap 1.

`RevokeUsersToken` (`api/iam.go:280-286`) memanggil `POST /iam/v3/oauth/revoke` dengan Basic auth client Admin Portal (client yang menerbitkan token, secret kosong). Ia tidak memakai token dari token repository, jadi tetap jalan walaupun dipanggil setelah logout (`accelbyte-go-sdk` `oAuth20.go`, `TokenRevocationV3Short`, security `basic`). Endpoint revoke juga tidak memakai filter user, jadi tidak kena validasi subdomain. Admin Portal sendiri me-revoke dengan cara yang sama (`modules-sdk/ap-sdk-iam/src/custom/clients/IamOAuthClient.ts:52-66`).

**Edit 4 · komentar di atas `Describe`, baris 23-25.** Cari:

```go
// user to be logged out and redirected to the login page. BE equivalent: logging out
// revokes the access token server-side (POST to the IAM revoke/logout endpoint), so a
// subsequent authenticated request using the SAME (now revoked) token must fail with 401.
```

Ganti dengan:

```go
// user to be logged out and redirected to the login page. The UI logout calls
// POST /iam/v3/logout, which only clears the session cookies unless IAM runs with
// REVOKE_TOKEN_ON_LOGOUT_ENABLED=true (default false). So the test logs out the same way,
// then revokes the captured access token with the client that issued it
// (POST /iam/v3/oauth/revoke), and the SAME token must then fail with 401 (AFT-535).
```

**Edit 5 · baris 61.** Cari:

```go
			By("Step 2 - Navigating to My Account dropdown > Logout (revokes the token)")
```

Ganti dengan:

```go
			By("Step 2 - Navigating to My Account dropdown > Logout (clears the session cookies)")
```

**Edit 6 · sisipkan setelah baris 67.** Cari dua baris ini (cek token repository kosong):

```go
			_, err = logoutClient.TokenRepository.GetToken()
			Expect(err).Should(HaveOccurred(), "token repository should have no token after logout")
```

Biarkan keduanya, lalu tambahkan **di bawahnya** (setelah satu baris kosong, sebelum `By("Verifying: the previously-issued access token ...")`):

```go
			// POST /iam/v3/logout only clears cookies unless IAM runs with
			// REVOKE_TOKEN_ON_LOGOUT_ENABLED=true (default false), so revoke the token with the
			// client that issued it (POST /iam/v3/oauth/revoke). See AFT-535.
			By("Step 3 - Revoking the captured access token explicitly")
			Expect(logoutClient.RevokeUsersToken(capturedAccessToken)).To(Succeed(), "token revocation should succeed")

```

**Cek hasil editmu:**

```bash
git diff --stat
# harus: 1 file changed, 23 insertions(+), 7 deletions(-)   (total tahap 1 + tahap 2 terhadap master)
~/projects/rps-arena/.tools/go/bin/gofmt -l tests/abqa/foundation/iam/admin_portal_logout_test.go
# harus kosong
```

Bagian tahap 2 dari diff harus sama dengan ini (sudah dicek di salinan, `gofmt` dan `go vet` bersih):

```diff
@@ -20,9 +20,11 @@ import (
 // Covers: ABQA-TC-6972 - Logout to admin portal
 //
 // The original QMetry case is a UI flow: "My Account dropdown > Logout", expecting the
-// user to be logged out and redirected to the login page. BE equivalent: logging out
-// revokes the access token server-side (POST to the IAM revoke/logout endpoint), so a
-// subsequent authenticated request using the SAME (now revoked) token must fail with 401.
+// user to be logged out and redirected to the login page. The UI logout calls
+// POST /iam/v3/logout, which only clears the session cookies unless IAM runs with
+// REVOKE_TOKEN_ON_LOGOUT_ENABLED=true (default false). So the test logs out the same way,
+// then revokes the captured access token with the client that issued it
+// (POST /iam/v3/oauth/revoke), and the SAME token must then fail with 401 (AFT-535).
 //
 // This uses a dedicated admin test client (not the shared adminUser used by every other
 // suite) so logging it out cannot invalidate the shared admin session other specs depend on.
@@ -58,7 +60,7 @@ var _ = Describe("Admin Portal Logout",
 			Expect(statusBefore).Should(BeNumerically("<", 300),
 				"token should be valid before logout")
 
-			By("Step 2 - Navigating to My Account dropdown > Logout (revokes the token)")
+			By("Step 2 - Navigating to My Account dropdown > Logout (clears the session cookies)")
 			err = logoutClient.Logout()
 			Expect(err).ShouldNot(HaveOccurred(), "logout should succeed")
 
@@ -66,6 +68,12 @@ var _ = Describe("Admin Portal Logout",
 			_, err = logoutClient.TokenRepository.GetToken()
 			Expect(err).Should(HaveOccurred(), "token repository should have no token after logout")
 
+			// POST /iam/v3/logout only clears cookies unless IAM runs with
+			// REVOKE_TOKEN_ON_LOGOUT_ENABLED=true (default false), so revoke the token with the
+			// client that issued it (POST /iam/v3/oauth/revoke). See AFT-535.
+			By("Step 3 - Revoking the captured access token explicitly")
+			Expect(logoutClient.RevokeUsersToken(capturedAccessToken)).To(Succeed(), "token revocation should succeed")
+
 			By("Verifying: the previously-issued access token is rejected (redirected to login / unauthorized)")
 			Eventually(func() (int, error) {
 				return probeAuthenticatedEndpoint(probeBaseURL, capturedAccessToken)
```

Jalankan ulang perintah 5a. Hasil yang diharapkan: lulus, `Ran 1 of 25 Specs ... 1 Passed`. Langkah terakhir lulus dalam sekitar 1-2 detik, bukan menunggu 10 detik.

Perubahan ini tidak menambah wrapper baru, jadi `mutation-audit` tidak terpengaruh. `RevokeUsersToken` hanya me-revoke satu token sesi test, bukan singleton namespace.

Kalau kamu memilih tidak mengubah semantik test, alternatifnya adalah menulis temuan 5b sebagai komentar di AFT-535 dan membiarkan keputusan ke pemilik tiket. Komentar tiket tidak memerlukan rapat atau pesan langsung ke siapa pun.

## Langkah 6 · Rusak dengan sengaja (15 menit)

Tujuannya membuktikan bahwa assertion 401 benar-benar bisa menangkap token yang tidak di-revoke.

1. Di baris 75, tambahkan `// ` di depan baris revoke. Cari:

   ```go
   			Expect(logoutClient.RevokeUsersToken(capturedAccessToken)).To(Succeed(), "token revocation should succeed")
   ```

   Ganti dengan:

   ```go
   			// Expect(logoutClient.RevokeUsersToken(capturedAccessToken)).To(Succeed(), "token revocation should succeed")
   ```

   Versi ini tetap ter-compile (sudah dicek dengan `go vet`), karena tidak ada variabel yang jadi tak terpakai.
2. Jalankan ulang perintah 5a.
3. Hasil yang diharapkan: gagal setelah 10 detik di blok `Eventually` (sekitar baris 80), dengan pesan "the token used before logout should be revoked and rejected after logout" dan `Expected <int>: 200 to equal <int>: 401`. Sama dengan run tahap 1.
4. Hapus lagi `// ` yang tadi, jalankan ulang, pastikan lulus.

Perubahan perusak hanya untuk percobaan lokal. Jangan di-commit. Sebelum lanjut, `git diff --stat` harus kembali `23 insertions(+), 7 deletions(-)`.

Catat ketiga hasil (lulus → merah → lulus) beserta waktunya. Itu bahan Prove.

Satu percobaan tambahan yang berguna untuk tiket: ganti revoke dengan client yang berbeda, misalnya buat `TestClient` dengan game client lalu panggil `RevokeUsersToken` dari situ. Hasil yang diharapkan: error 400 `invalid_grant` "the token is not issued by the client", dan probe tetap 200.

## Langkah 7 · PR (20 menit)

Checklist sebelum push, supaya tidak merusak apa pun:

- [ ] `git remote -v` menunjuk `justice-play-automation-test`, dan branch aktif bukan `master`. Jangan pernah push ke `master`.
- [ ] `git fetch && git diff origin/master --stat` hanya menampilkan `tests/abqa/foundation/iam/admin_portal_logout_test.go`.
- [ ] `go vet ./tests/abqa/foundation/iam/...` bersih (atau `make lint`, lihat catatan di bawah).
- [ ] Test lulus di namespace QA pribadimu. Jangan menjalankan test ini ke environment lain, terutama yang berakhiran `-prod`.
- [ ] Deskripsi PR menyebut efeknya di nightly: ABQA-TC-6972 berubah dari merah ke hijau di cycle yang memuat `foundation/iam`, dan satu-satunya efek samping baru adalah revoke satu token sesi test.

Push branch hanya membuat branch terlihat di Bitbucket. Tidak ada yang berubah di nightly sampai maintainer repo QA me-merge PR-nya.

```bash
make lint   # catatan: check-mutation-matrix sudah gagal di master e91a6bb
            # (15 wrapper dari PR #424 belum diklasifikasi), bukan karena perubahanmu
git add tests/abqa/foundation/iam/admin_portal_logout_test.go
git commit -m "fix(iam): revoke the captured token in the admin logout test (AFT-535)"
git push -u origin AFT-535-admin-logout-revocation
```

Deskripsi PR (teks lengkap siap tempel ada di bagian "Teks untuk Jira dan PR" di bawah):

- **Problem**: ABQA-TC-6972 gagal karena `POST /iam/v3/logout` tidak me-revoke access token kecuali `REVOKE_TOKEN_ON_LOGOUT_ENABLED=true` (default `false`). Sertakan path:baris dari 5b.
- **Change**: (1) Shared Cloud: login lewat `LoginStudioAdminTestClient` dan probe ke `StudioBaseUrl`, karena tanpa itu probe ditolak 404/20030 "subdomain mismatch" sebelum logout. Di environment non-Shared Cloud `StudioBaseUrl` kosong, jadi tidak ada perubahan perilaku. (2) AFT-535: revoke eksplisit token yang ditangkap. (3) Komentar yang diperbarui.
- **How I proved the test can fail**: tanpa revoke eksplisit, test merah setelah 10 detik dengan 200 ≠ 401. Dengan revoke, lulus dalam sekitar 2 detik. Sebutkan environment-nya (Shared Cloud internal, namespace QA pribadi).

PR ke repo QA direview lewat alur PR biasa. PR yang di-merge adalah jawaban Prove M8.

## Langkah 8 · Bersihkan (10 menit)

- `make cleanup-test-users` tanpa argumen menampilkan run yang belum dibersihkan. Jalankan dengan `TEST_RUN_ID=<id>` untuk run yang tersisa.
- Sisa di namespace QA setelah sanity: 3 session template `testPartySanity-FRIENDS_OF_*`, stat `play-auto-mmr`, dan extra platform `accelbyte` di konfigurasi matchmaking. Hapus lewat Admin Portal, atau hapus namespace `dzakwan-m8qa` sekalian kalau tidak dipakai lagi.
- Jangan commit `.env` dan folder `reports/`.

## Langkah 9 · Bonus: tambah satu test case baru (sedang dikerjakan)

Tujuannya merasakan alur lengkap "add one missing test case": TC dibuat di QMetry, lalu spec Ginkgo memakai key-nya. Ini terpisah dari PR #453.

**Test case:** revoke access token dengan client yang tidak menerbitkannya harus ditolak, dan token tetap valid.

- **Belum ada di repo.** Tidak ada spec dengan `invalid_grant` atau revoke lintas client. Aturannya hanya ada sebagai komentar di `api/test_client.go:1764-1767`.
- **Bahan yang sudah tersedia, tanpa wrapper baru:**
  - `api.SpawnUserTestClients(adminUser, testConfig, 1)` (`api/test_client.go:2386`) untuk membuat player di game client.
  - `adminUser.RevokeUsersToken(tok)` (`api/iam.go:285-291`) untuk revoke dengan client admin portal.
  - `errors.As` dengan `*o_auth2_0.TokenRevocationV3BadRequest` (pola di `tests/abqa/online/challenge/challenge_tied_retired_edit_test.go:314-317`).
  - `player.PublicGetMyUser()` (`api/iam.go:264`) untuk mengecek token.
  - `api.CleanupTestUsers` (`:2546`) untuk membersihkan user.
- **Mutation matrix aman.** `RevokeUsersToken` diklasifikasikan PlayerWrite (`cmd/audit-e2e-validation/classify/overrides.go:87`).
- **Perilaku resmi (dicek 2026-12-04 dengan tool AccelByte):**
  - MCP `ags-api-studio`, spec `justice-iam-service` 7.40.1, untuk `POST /iam/v3/oauth/revoke` (`TokenRevocationV3`): "Requires authorized requests header with Basic Authentication from the client that established the token". Responsnya 200 "Token revoked or does not exist", 400 "Invalid input", dan 401 "Invalid basic auth header".
  - MCP `extend-sdk-go`: `TokenRevocationV3Short` dengan `TokenRevocationV3Params{Token}`, deskripsinya sama.
  - Kode IAM `ea6a1248e` (`pkg/oauth/api/v3handlers.go:604-612`): kalau client berbeda, server membalas 400 `{"error":"invalid_grant","error_description":"unable to revoke token: the token is not issued by the client"}`. Token yang sudah tidak aktif atau tidak dikenal dibalas 200 (baris 592-601).
- **Tidak ada risiko 404/20030 di Shared Cloud.** Route revoke (`v3api.go:156-169`) hanya punya filter log, tanpa auth filter Bearer, jadi pengecekan subdomain di `authfilter.go:69-75` tidak berlaku.
- **Catatan untuk plugin.** `references/debug/auth-failures.md:27` di skill `ags` menyebut "Logout revokes the refresh token AGS-side". Kode IAM yang dibaca untuk AFT-535 menunjukkan `/iam/v3/logout` hanya me-revoke kalau `REVOKE_TOKEN_ON_LOGOUT_ENABLED=true`.

**Alur QMetry yang ditemukan:**

- Repo tidak punya panduan untuk membuat TC baru dari nol. `/migrate-qmetry` selalu mulai dari TC yang sudah ada.
- Praktiknya, TC dibuat dulu di QMetry, lalu key-nya dipakai di `Label("ABQA-TC-NNNN")`.
- Buat TC lewat UI QMetry (Test Case > **New**, project ABQA). Script `bin/qmetry/create-tc` butuh `QMETRY_API_KEY`.
- Field penting (`.claude/skills/migrate-qmetry/SKILL.md:664-702`): Automation Status (None/In Progress/Automated), label Automated, dan folder yang sama dengan ABQA-TC-6972.
- `bin/test-cycle/match-tests:104-107` mencocokkan label dengan TC di cycle. TC baru hanya ikut nightly kalau maintainer menambahkannya ke master cycle. Kita tidak menambahkannya.

**Urutan pengerjaan:**

1. Buat branch `nojira_iam-cross-client-revoke` dari `origin/master` terbaru, bukan dari branch AFT-535.
2. Tulis spec lengkap dengan assertion dari sumber resmi: 400, `invalid_grant`, teks `error_description` di atas, lalu `PublicGetMyUser` tetap 200 selama 3 detik dengan `Consistently`.
3. Jalankan ke `dzakwan-m8qa` sebagai konfirmasi. Kalau respons nyata berbeda dari dokumentasi, catat perbedaannya, lalu sesuaikan assertion.
4. Buat TC di QMetry. Isi Automation Status dengan Automated hanya setelah test lulus.
5. Pasang key di `Label` dan di komentar `// QMetry:`. Pastikan test lulus. Lalu lakukan break: revoke dengan client player sendiri, test harus merah. Kembalikan kodenya.
6. Jalankan `gofmt`, `go vet`, dan `make check-mutation-matrix`. Commit dengan pesan `test(iam): cross-client token revocation is rejected (ABQA-TC-NNNN)`, lalu buat PR. Deskripsi PR menyebut bahwa TC belum masuk cycle mana pun.

**Status 2026-12-04:**

- Branch `nojira_iam-cross-client-revoke` dibuat dari `origin/master` `6748bdc1`. Upstream ke master sudah dilepas, jadi push pertama harus `git push -u origin nojira_iam-cross-client-revoke`.
- Spec `tests/abqa/foundation/iam/cross_client_token_revocation_test.go` belum di-commit.
- `gofmt`, `go vet`, dan `check-mutation-matrix` bersih. Dry-run memilih 1 dari 26 spec.

**Run konfirmasi:** lulus 2026-12-04 (`make-20261204T033947-932939`): 1 dari 26 spec dalam 9,7 detik; 400 `invalid_grant` dengan teks yang sama persis dengan dokumentasi, token player tetap 200; 1 test user dihapus. QMetry: TC dibuat lewat `bin/qmetry/create-tc` setelah kamu menambahkan `QMETRY_API_KEY` ke `.env` repo QA (keputusan 2026-12-04).

Perintahnya:

```bash
cd ~/projects/ags-pseudo-monorepo/qa/integration-tests
TEST_DIRECTORY=abqa/foundation/iam FOCUS_FILE=cross_client_token_revocation_test.go RETRY_COUNT=1 RUNNER_COUNT=1 make test-by-directory
```

**Teks TC untuk QMetry** (Test Case > New, project ABQA). Buat setelah run konfirmasi lulus.

- Folder: sama dengan ABQA-TC-6972. Buka TC itu dan lihat folder-nya.
- Summary: `Revoking a player token with a client that did not issue it is rejected`
- Description: `POST /iam/v3/oauth/revoke requires Basic auth from the client that established the token. A revocation sent by any other client must be rejected, and the token must stay valid.`
- Precondition: `A game namespace with a game client for player login, and the Admin Portal client. One test player account.`
- Priority: sama dengan ABQA-TC-6972.
- Automation Status: `In Progress` saat dibuat. Ubah ke `Automated`, dan tambah label Automated, setelah PR berisi key-nya lulus.

| Step | Details | Expected Result |
| --- | --- | --- |
| 1 | Log the test player in on the game client (password grant). | Login succeeds and returns an access token. |
| 2 | Call `POST /iam/v3/oauth/revoke` with the player's access token, using Basic auth of the Admin Portal client. | 400 with `error` = `invalid_grant` and `error_description` = `unable to revoke token: the token is not issued by the client`. |
| 3 | Call `GET /iam/v3/public/users/me` with the player's access token, repeatedly for 3 seconds. | Every call returns 200. The token was not revoked. |

Kirim key `ABQA-TC-NNNN` yang didapat dari QMetry. Key itu akan dipasang di `Label` dan di komentar `// QMetry:`.

**QMetry (2026-12-04, alur plugin `ab-qa` v1.13.0 lewat `bin/qmetry/qmetry`):**

- Folder ditentukan oleh `resolve_qmetry_folder.py` dari peta `iam/auth`: `Foundation/Authentication and Authorization/[04122026] Cross-client token revocation` (id 2870402, folder baru).
- Cek duplikat di folder 2169877 beserta semua subfolder-nya: `revoke` 0, `revocation` 0, `invalid_grant` 0. Kata kunci `token` menemukan 47 TC, tapi tidak ada yang tentang revoke.
- TC dibuat: **ABQA-TC-32697** (id `o8QMFADafyV1AK`, versi 1) dengan 3 step.
- Read-back setelah dibuat: Owner Foundation, Severity P1, Test Group Sanity, Regression, dan Smoke (diturunkan dari P1).
- Tidak di-link ke requirement, karena tidak ada tiket Jira. Tidak dimasukkan ke cycle mana pun.
- Step 1 menyebut flow login yang dipakai SDK Go (authorization code + PKCE), bukan password grant.
- Automation Status diubah ke `Automated` setelah PR merge, dengan perintah `bin/qmetry/qmetry update-tc --id ABQA-TC-32697 --version 1 --status "Automated"`.

| Requirement | Test case | QMetry |
| --- | --- | --- |
| Revoke harus memakai Basic auth dari client yang menerbitkan token (spec IAM 7.40.1, `TokenRevocationV3`) | `cross_client_token_revocation_test.go` | ABQA-TC-32697 |

**Run dengan label (2026-12-04):**

| Run | Kondisi | Hasil |
| --- | --- | --- |
| `make-20261204T035124-b7d136` | spec final | lulus, 9,2 detik, 1 test user dihapus |
| `make-20261204T035226-70fb05` | break: `player.RevokeUsersToken` | gagal di baris 53: `a revocation by another client should return 400, got <nil>` |

Baris revoke sudah kembali ke `adminUser.RevokeUsersToken`.

**Teks PR** (judul `test(iam): cross-client token revocation is rejected (ABQA-TC-32697)`). Tempel tanpa code block, pakai Ctrl+Shift+V.

````markdown
### What
New spec `tests/abqa/foundation/iam/cross_client_token_revocation_test.go` for QMetry ABQA-TC-32697 (Foundation/Authentication and Authorization/[04122026] Cross-client token revocation; Severity P1, Owner Foundation).

A player logs in on the game client, then the Admin Portal client tries to revoke that player's access token:
- `POST /iam/v3/oauth/revoke` returns 400 with `error=invalid_grant` and `error_description="unable to revoke token: the token is not issued by the client"`
- the player's token still reads `GET /iam/v3/public/users/me` for 3s afterwards (IAM refreshes its revocation cache every 1s).

Until now this rule only lived in a comment (`api/test_client.go` `revokeSpawnedUserToken`).

### Sources
- IAM spec 7.40.1 `TokenRevocationV3`: "Requires authorized requests header with Basic Authentication from the client that established the token."
- `justice-iam-service` `pkg/oauth/api/v3handlers.go` `TokenRevocationRequestHandlerV3`: the `tokenData.ClientID != clientID` branch.
- The revoke route has no Bearer auth filter, so the Shared Cloud subdomain check does not apply.

### Scope
- One new file. No new `api/` wrapper, no namespace config touched; one throwaway player, cleaned up in `AfterEach`.
- `check-mutation-matrix` passes (`RevokeUsersToken` is PlayerWrite).
- Not added to any QMetry cycle, so nightly is unchanged until a maintainer adds it.

### How I proved the test can fail
Shared Cloud internal, personal namespace:
`TEST_DIRECTORY=abqa/foundation/iam FOCUS_FILE=cross_client_token_revocation_test.go LABEL_FILTER=ABQA-TC-32697 RETRY_COUNT=1 RUNNER_COUNT=1 make test-by-directory`

| Run | State | Result |
| --- | --- | --- |
| make-20261204T035124-b7d136 | this PR | PASS (9.2s) |
| make-20261204T035226-70fb05 | revoke sent by the player's own client (`player.RevokeUsersToken`) | FAIL at line 53: `a revocation by another client should return 400, got <nil>` |

### Not verified
Not run on ab-dev. `make lint` fails on master at `test-bash` (`test-auth-victim-coverage.sh`, `foundation/studio_registration`), unrelated to this file.
````

**PR #453 di-merge** 2026-12-04 ke master `0d8183b3` (squash, source branch ditutup). Prove M8 selesai.

**PR:** [#454](https://bitbucket.org/accelbyte/justice-play-automation-test/pull-requests/454) dibuka 2026-12-04 (commit `5ee3e6f6`). Di-merge 2026-12-07 ke master `21287a2d` (squash, approved by Faiz). Automation Status ABQA-TC-32697 di QMetry diset Automated pada 2026-12-07. TC ini belum masuk cycle mana pun.

**Catatan PR #453 (2026-12-04):** Faiz approve dan minta sync dengan master. Setelah sync, ketiga build lulus, termasuk GitLab CI. Jadi dugaan sebelumnya keliru: kegagalan GitLab tadi bukan karena `test-bash` (`make lint`) yang memang gagal di master.

**Sebelumnya:** run dengan `LABEL_FILTER=ABQA-TC-32697` sampai lulus. Lalu break: ganti `adminUser.RevokeUsersToken` menjadi `player.RevokeUsersToken`, test harus merah. Kembalikan kodenya, lalu commit `test(iam): cross-client token revocation is rejected (ABQA-TC-32697)`, `git push -u origin nojira_iam-cross-client-revoke`, dan buat PR.

## Catatan hasil

| Item | Hasil |
| --- | --- |
| chat | Lulus 2026-12-04 (run `make-20261204T014419-222652`): 2 of 2 specs dalam 58,7 detik; cleanup 8 test user dihapus, 0 gagal |
| lobby | dilewati (keputusan 2026-12-04) |
| party | dilewati (keputusan 2026-12-04) |
| game_session | dilewati (keputusan 2026-12-04) |
| matchmaking_v2 | dilewati (keputusan 2026-12-04) |
| session_configuration | dilewati (keputusan 2026-12-04) |
| ABQA-TC-6972 sebelum perbaikan (langkah gagal, pesan) | 2026-12-04 `make-20261204T015651-f07d00`: gagal di baris 50 (sebelum logout), 404 ≠ <300, sebab 20030 subdomain mismatch |
| ABQA-TC-6972 setelah tahap 1 (harus 200 ≠ 401) | 2026-12-04 `make-20261204T021725-6ffa87`: lolos sanity check dan logout, gagal baris 72 setelah 10 detik, 200 ≠ 401 (gejala AFT-535) |
| ABQA-TC-6972 setelah tahap 2 (waktu sampai 401) | 2026-12-04 `make-20261204T022630-95704e`: lulus, 1 of 25 specs dalam 6,4 detik; 401 sekitar 2 detik setelah revoke |
| Revoke dimatikan (merah) | 2026-12-04 `make-20261204T023230-ac3519`: baris revoke dikomentari, gagal di baris 80 setelah 10 detik, 200 ≠ 401; Step 3 dan Verifying di timestamp yang sama (tidak ada panggilan revoke) |
| PR | 2026-12-04 [PR #453](https://bitbucket.org/accelbyte/justice-play-automation-test/pull-requests/453), commit `95dd60da` (23+/7-), lalu `4dad23cd` untuk temuan 1 AI review (probe memakai `logoutClient.ConfigRepository.GetJusticeBaseUrl()`), total PR 20+/7-; run `make-20261204T031059-1a2948` lulus, 401 sekitar 0,3 detik setelah revoke. Build GitLab CI gagal; log tidak bisa dibuka (belum ada akses GitLab). Reproduksi lokal: gofmt, go vet, dan check-mutation-matrix lulus; `make lint` berhenti di langkah pertama `test-bash` karena `test-auth-victim-coverage.sh` gagal (`foundation/studio_registration` belum ada di `authenticating_suites`), sama persis di `origin/master` `6748bdc1`; `lint-outdated-dependencies` juga akan gagal karena SDK v0.89.1 tersedia (go.mod identik dengan master). Menunggu review |

## Teks untuk Jira dan PR

Dua draf siap tempel, dalam English untuk Faiz dan maintainer repo QA. Kamu yang memposting. Ganti `<link>` dengan URL PR setelah PR dibuat. Urutan: kembalikan baris revoke, jalankan test sampai hijau, commit, push, buat PR, lalu posting komentar Jira.

### Komentar Jira AFT-535

````markdown
I looked into this while doing a new-engineer exercise and have a proposed fix in a PR (link below). I left the assignee and status as they are; the decision is yours.

**Root cause (from the IAM code, `justice-iam-service` @ `ea6a1248e`)**
- `TestClient.Logout()` calls `POST /iam/v3/logout` (`api/test_client.go:1252-1255`). That handler only clears the `access_token`/`refresh_token` cookies. It adds the token to the revocation list only when `REVOKE_TOKEN_ON_LOGOUT_ENABLED=true` (`pkg/oauth/api/v3handlers.go:10050`), and the default is `false` (`main.go:126`, `deployment/k8s/kustomize-manifest/configmap.service.yaml:281`). No overlay in `infra/deployments` sets it.
- The Admin Portal UI logout (`LogoutPage` → `doLogout`) also only calls `POST /iam/v3/logout`, so the old access token staying valid until expiry (default 3600s) is the product's default behaviour, not a bug in the probe.

**Hypotheses in the ticket**
1. Propagation lag over 10s: no. IAM reloads its revocation cache every 1s (`server/server.go:453-456`). An explicitly revoked token returned 401 about 2s after revoke in my run.
2. Local JWT validation only: partly. IAM also checks the revocation list on every request (`pkg/apicommon/apicommon.go:416-447`); the token is just never put on it.
3. Explicit revoke needed: yes. `POST /iam/v3/oauth/revoke` with Basic auth of the issuing client (the Admin Portal client, empty secret) revokes it. `TestClient.RevokeUsersToken` already does this (`api/iam.go:280-286`).

**Extra finding on Shared Cloud** (the ticket's "check another environment")
On Shared Cloud internal (personal namespace `dzakwan-m8qa`) the spec fails earlier, before logout: the probe gets 404 errorCode 20030 "subdomain mismatch". The admin-portal token belongs to the studio namespace, the probe goes to the game subdomain (`testConfig.BaseUrl`), and IAM rejects that when `SUBDOMAIN_VALIDATION_ENABLED` is on (`pkg/apicommon/authfilter.go:69-75, 513-539`). Logging in with `LoginStudioAdminTestClient` and probing `StudioBaseUrl` fixes it; both fall back to `BaseUrl` off Shared Cloud.

**Runs (Shared Cloud internal, 2026-12-04, `RETRY_COUNT=1`)**

| Run | Test state | Result |
| --- | --- | --- |
| make-20261204T015651-f07d00 | master | fail before logout, 404 (20030) |
| make-20261204T021725-6ffa87 | studio URL fix only | fail after 10s, 200 ≠ 401 (this ticket's symptom) |
| make-20261204T022630-95704e | + explicit revoke | pass, 401 ~2s after revoke |
| make-20261204T023230-ac3519 | revoke line commented out | fail after 10s, 200 ≠ 401 |

Not run on ab-dev. There `StudioBaseUrl` is empty, so the Shared Cloud part is a no-op; the revoke part should make it pass, but I have not verified it.

PR: <link>
````

### Komentar Jira, versi tempel

Editor Jira tidak mengubah `**tebal**` dan backtick saat di-paste, jadi versi ini tanpa penanda inline dan tanpa tabel. Tebalkan judul bagian dengan Ctrl+B bila mau.

```text
I looked into this while doing a new-engineer exercise and have a proposed fix in PR #453: https://bitbucket.org/accelbyte/justice-play-automation-test/pull-requests/453
I left the assignee and status as they are; the decision is yours.

Root cause (from the IAM code, justice-iam-service @ ea6a1248e)
- TestClient.Logout() calls POST /iam/v3/logout (api/test_client.go:1252-1255). That handler only clears the access_token/refresh_token cookies. It adds the token to the revocation list only when REVOKE_TOKEN_ON_LOGOUT_ENABLED=true (pkg/oauth/api/v3handlers.go:10050), and the default is false (main.go:126, deployment/k8s/kustomize-manifest/configmap.service.yaml:281). No overlay in infra/deployments sets it.
- The Admin Portal UI logout (LogoutPage → doLogout) also only calls POST /iam/v3/logout, so the old access token staying valid until expiry (default 3600s) is the product's default behaviour, not a bug in the probe.

Hypotheses in the ticket
1. Propagation lag over 10s: no. IAM reloads its revocation cache every 1s (server/server.go:453-456). An explicitly revoked token returned 401 about 2s after revoke in my run.
2. Local JWT validation only: partly. IAM also checks the revocation list on every request (pkg/apicommon/apicommon.go:416-447); the token is just never put on it.
3. Explicit revoke needed: yes. POST /iam/v3/oauth/revoke with Basic auth of the issuing client (the Admin Portal client, empty secret) revokes it. TestClient.RevokeUsersToken already does this (api/iam.go:280-286).

Extra finding on Shared Cloud (the ticket's "check another environment")
On Shared Cloud internal (personal namespace dzakwan-m8qa) the spec fails earlier, before logout: the probe gets 404 errorCode 20030 "subdomain mismatch". The admin-portal token belongs to the studio namespace, the probe goes to the game subdomain (testConfig.BaseUrl), and IAM rejects that when SUBDOMAIN_VALIDATION_ENABLED is on (pkg/apicommon/authfilter.go:69-75, 513-539). Logging in with LoginStudioAdminTestClient and probing StudioBaseUrl fixes it; both fall back to BaseUrl off Shared Cloud.

Runs (Shared Cloud internal, 2026-12-04, RETRY_COUNT=1)
- make-20261204T015651-f07d00, master: fail before logout, 404 (20030)
- make-20261204T021725-6ffa87, studio URL fix only: fail after 10s, 200 ≠ 401 (this ticket's symptom)
- make-20261204T022630-95704e, + explicit revoke: pass, 401 ~2s after revoke
- make-20261204T023230-ac3519, revoke line commented out: fail after 10s, 200 ≠ 401

Not run on ab-dev. There StudioBaseUrl is empty, so the Shared Cloud part is a no-op; the revoke part should make it pass, but I have not verified it.
```

### Komentar PR #453 tentang build merah

```text
About the failed build: I can't open the GitLab log yet, so I reproduced the lint steps locally. gofmt, go vet ./tests/abqa/foundation/iam/ and check-mutation-matrix pass on this branch. make lint stops at its first step, test-bash: bin/test-cycle/tests/test-auth-victim-coverage.sh reports foundation/studio_registration missing from authenticating_suites. The same script fails the same way on origin/master (6748bdc1), and this PR doesn't touch bin/ or config/. lint-outdated-dependencies would also flag accelbyte-go-sdk v0.89.1, but go.mod is unchanged from master. If the CI failure is something else, a pointer to the failing job would help.
```

### Deskripsi PR

Judul: `fix(iam): revoke the captured token in the admin logout test (AFT-535)`

````markdown
### Problem
ABQA-TC-6972 (`tests/abqa/foundation/iam/admin_portal_logout_test.go`) fails on every run.

1. `POST /iam/v3/logout`, which both the Admin Portal UI and `TestClient.Logout()` call, only clears the session cookies. IAM adds the access token to the revocation list only when `REVOKE_TOKEN_ON_LOGOUT_ENABLED=true` (default `false`; `justice-iam-service` `pkg/oauth/api/v3handlers.go:10050`, `main.go:126`). So the old token keeps returning 200 and the 401 expectation never holds. Details in AFT-535.
2. On Shared Cloud the spec fails even earlier: the probe uses `testConfig.BaseUrl` (the game subdomain) with an admin-portal token issued for the studio namespace, and IAM answers 404 errorCode 20030 "subdomain mismatch" (`pkg/apicommon/authfilter.go:69-75, 513-539`).

### Change
One file, 23 insertions / 7 deletions:
- Log the dedicated admin client in with `api.LoginStudioAdminTestClient` and probe `testConfig.StudioBaseUrl` when it is set. Off Shared Cloud both fall back to `BaseUrl`, so nothing changes there.
- After the UI-equivalent logout, revoke the captured access token explicitly with `logoutClient.RevokeUsersToken` (`POST /iam/v3/oauth/revoke`, Basic auth of the issuing Admin Portal client). The existing `Eventually(..., "10s", "1s")` 401 check stays.
- Update the spec comment and the Step 2 label to say logout clears cookies, and add a Step 3 for the revoke.

No new API wrapper, so the mutation matrix is unaffected. The revoke targets only the token of the spec's own login session, not the shared `adminUser` session.

### How I proved the test can fail
Shared Cloud internal, personal namespace:
`TEST_DIRECTORY=abqa/foundation/iam FOCUS_FILE=admin_portal_logout_test.go LABEL_FILTER=ABQA-TC-6972 RETRY_COUNT=1 RUNNER_COUNT=1 make test-by-directory`

| Run | Test state | Result |
| --- | --- | --- |
| make-20261204T021725-6ffa87 | studio URL fix, no revoke | FAIL after 10s: `Expected <int>: 200 to equal <int>: 401` |
| make-20261204T022630-95704e | this PR | PASS, 401 ~2s after revoke |
| make-20261204T023230-ac3519 | this PR with the revoke line commented out | FAIL after 10s: 200 vs 401 |

So the 401 assertion catches a token that was not revoked.

### Not verified
- Not run on ab-dev or other nightly environments. The Shared Cloud change is a no-op where `StudioBaseUrl` is empty; the revoke change is expected to make the spec pass there too.
- `go vet ./tests/abqa/foundation/iam/` is clean. `make lint` currently fails on master in `check-mutation-matrix` because of 15 unclassified wrappers from PR #424; this PR adds none.

### Effect on nightly
`foundation/iam` is in 24 cycles in `config/test-cycles.yaml`. ABQA-TC-6972 should go from fail to pass there. The only new side effect is one extra `POST /iam/v3/oauth/revoke` per run for the spec's own session token.

Refs: AFT-535
````

### Tanggapan AI Code Review (2026-12-04)

AI review: tidak ada defect, dua catatan LOW. Temuan 1 diperbaiki di file yang sama tanpa helper baru. Temuan 2 hanya dibalas.

Edit temuan 1 di `tests/abqa/foundation/iam/admin_portal_logout_test.go`. Ganti:

```go
			// Shared Cloud: the token belongs to the studio namespace, so IAM rejects it on the game
			// subdomain with 404 errorCode 20030 "subdomain mismatch". StudioBaseUrl is empty elsewhere.
			probeBaseURL := testConfig.BaseUrl
			if testConfig.StudioBaseUrl != "" {
				probeBaseURL = testConfig.StudioBaseUrl
			}
```

dengan:

```go
			// Probe the host the client logged in to. On Shared Cloud the admin-portal token is
			// rejected on the game subdomain with 404 errorCode 20030 "subdomain mismatch".
			probeBaseURL := logoutClient.ConfigRepository.GetJusticeBaseUrl()
```

Diff yang diharapkan: commit ini 3+/6-, total PR menjadi 20+/7-. Dicek di salinan scratch: gofmt bersih, `go vet ./tests/abqa/foundation/iam/` bersih.

Balasan thread temuan 1 (setelah push):

```text
Fixed in the follow-up commit without exporting a new helper: adminPortalLogin already stores adminPortalBaseURL(testConfig) in the client's ConfigRepository, so the probe now uses logoutClient.ConfigRepository.GetJusticeBaseUrl(). Login and probe can no longer drift apart, and the fallback rule lives only in api/test_client.go. Same pattern as mock_platform_login_test.go:209. Re-ran ABQA-TC-6972 on Shared Cloud: pass.
```

Balasan thread temuan 2:

```text
Leaving this one as is in this PR. The 5s per-call cap and the 10s Eventually window are pre-existing, and the 10s bound is the claim the spec tests (AFT-535: token still valid >10s after logout), so widening it would change what the spec proves. In my runs the 401 arrived ~2s after revoke, and IAM refreshes its revocation cache every 1s. If it flakes in nightly, shortening probeAuthenticatedEndpointTimeout is the safer knob; happy to do that as a separate change.
```

## Sumber

- `qa/integration-tests` `e91a6bb`: `tests/abqa/foundation/iam/admin_portal_logout_test.go`, `tests/abqa/foundation/iam/iam_suite_test.go:222-226`, `api/test_client.go:1244-1261, 1279-1366, 1374-1400`, `api/iam.go:280-286`, `model/config.go:245-255, 341-361`, `Makefile` (target `test-by-directory`, `cleanup-test-users`), `CHANGELOG.md:1729-1736`.
- `core/justice-iam-service` `ea6a1248e`: `pkg/oauth/api/v3api.go:156, 1100`, `pkg/oauth/api/v3handlers.go:506-622, 10018-10060`, `pkg/apicommon/apicommon.go:416-447`, `server/server.go:453-456`, `main.go:126, 1952-1957`.
- `accelbyte-go-sdk` v0.89.0: `services-api/pkg/service/iam/auth.go:784-806` (`OAuth20Service.Logout` me-revoke lewat `/iam/v3/oauth/revoke`; `TestClient.Logout` tidak memakainya).
- `web/justice-adminportal-website` `cb8ee8b`: `modules/ap-global-ui/src/LogoutPage.tsx`, `modules/ap-global-shared/src/session-premium/sessionUtilsPremium.ts:48-116`, `modules-sdk/ap-sdk-iam/src/custom/clients/IamOAuthClient.ts:34-66`.
- Jira AFT-535 (dibaca 2026-12-03).
- Docs publik AGS (`ags-docs/accelbyte-documentation`): `docs/docs-ags/modules/01-foundations/identity-access/03-authentication/14-setup-device-id-as-an-identity-provider.md` (Device ID provider) dan `docs/docs-ags/modules/01-foundations/identity-access/04-authorization/03-manage-access-control-for-applications.md:74-213` (membuat IAM client).
