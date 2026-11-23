# M2 · Identity and the life of a request

Checklist untuk menyelesaikan M2 New Engineer Program. Tracker: Notion → database **Checklist**, item M2 dan M2.1–M2.5 di kolom `Dzakwan`.

**Goal M2:** trace one API call from the game client to the database and back.

## Status

| Item | Tipe | Isi | Status |
| --- | --- | --- | --- |
| Persiapan | — | sync 7 repo M2, login `ags` | selesai 2026-11-20 |
| M2.1 | Learn | IAM: namespace, linking, OAuth2, token user vs client, permission | |
| M2.2 | Learn | jalur request SDK → … → OTel | |
| M2.3 | Learn | `justice-iam-service/CLAUDE.md`, `docs/groups/core.md` | |
| M2.4 | Do | satu endpoint admin, tiga cara | |
| M2.5 | Do | telusuri satu endpoint IAM ke empat tempat | |
| M2 | Prove | sequence diagram login + satu panggilan, menyebut semua repo | |
| Meet | Meet | Developer Support | |

## Endpoint yang dipakai di semua task

```text
GET /iam/v3/admin/namespaces/{namespace}/users/{userId}
operationId : AdminGetUserByUserIdV3        (x-operationId iam/admin/users/v3/get)
CLI         : ags iam users get
Permission  : ADMIN:NAMESPACE:{namespace}:USER:{userId} [READ]
Target      : namespace dzakwan-rpsarena, user1 = 1dba9fa312fc4e448733b846b2904af3
```

---

## Persiapan

- [x] Sync repo M2 di `~/projects/ags-pseudo-monorepo` (pakai Node dari nvm; Node distro tidak mendukung TypeScript):
  ```bash
  node sync-repos.ts --only justice-iam-service,justice-rate-limit-service,justice-api-specification,eventstream-go-sdk,justice-codegen-sdk-spec,deployments,justice-adminportal-website
  ```
- [x] `ags auth login` ke rpsarena. Config global CLI sebelumnya menunjuk ke `dzakwan-rpstest`, jadi login harus eksplisit:
  ```bash
  ags auth login --base-url https://dzakwan-rpsarena.internal.gamingservices.accelbyte.io --client-id 3d0c0bdeba024d178d2193892b1c7235
  ```
  Default CLI sekarang `base-url`, `client-id`, dan `namespace` rpsarena (`ags config set`). Untuk bekerja di rpstest, tambahkan `--base-url` sendiri.

## M2.1 · Learn: IAM

Selesai bila bisa menjelaskan setiap topik di bawah tanpa melihat catatan.

| Topik | Sumber resmi | Sudah ada di RPS Arena |
| --- | --- | --- |
| Namespace publisher, studio, game | [Namespaces](https://docs.accelbyte.io/gaming-services/modules/foundations/identity-access/namespaces/), [Shared Cloud](https://docs.accelbyte.io/gaming-services/getting-started/shared-cloud/) | studio `dzakwan`, game `dzakwan-rpsarena` |
| Akun headless/full, publisher vs game user ID, account linking | [How account works](https://docs.accelbyte.io/gaming-services/modules/foundations/identity-access/accounts/how-account-works/), [Account integration](https://docs.accelbyte.io/gaming-services/modules/foundations/identity-access/authentication/account-integration/) | ADR 008 (guest, Discord, upgrade) |
| IAM client public vs confidential, alur OAuth2 | [Create IAM client](https://docs.accelbyte.io/gaming-services/modules/foundations/identity-access/how-to/permissions/create-iam-client/), [API events IAM OAuth](https://docs.accelbyte.io/gaming-services/knowledge-base/api-events/iam-oauth/) | PKCE `apps/client/src/ags/pkce.ts` + `auth.ts`; client credentials `apps/server/src/ags/serverToken.ts`; ADR 001 |
| Token user vs token client, verifikasi, revocation | [Authorization](https://docs.accelbyte.io/gaming-services/modules/foundations/identity-access/authorization/) | `apps/server/src/plugins/auth.ts`, ADR 005 |
| Permission string dan role | [Master permissions](https://docs.accelbyte.io/gaming-services/modules/foundations/identity-access/authorization/master-permissions/), [Custom permissions](https://docs.accelbyte.io/gaming-services/modules/foundations/identity-access/authorization/master-permissions/custom-permissions/), [Add IAM client permissions](https://docs.accelbyte.io/gaming-services/modules/foundations/identity-access/how-to/permissions/add-iam-client-permissions/) | tabel permission `rps-backend` di `docs/progress.md` |

Internal: [Technical Assessment: custom permission in Roles and IAM Client for Shared Cloud](https://accelbyte.atlassian.net/wiki/spaces/JC/pages/4444684291) menjelaskan kenapa namespace Shared Cloud memakai permission module. Permission module dikelola di repo `core/roles-seeding`.

Ringkasan PKCE: [halaman PKCE di RPS Arena](https://claude.ai/artifact/Bmi6pxd1m21Q2iXzm4NoYs).

- [x] Baca sumber di tabel.
- [x] Jalankan perintah read-only untuk user1, lalu bandingkan game user ID dengan publisher user ID dan lihat platform yang ter-link:
  ```bash
  ags iam users get-publisher          --namespace dzakwan-rpsarena --user-id 1dba9fa312fc4e448733b846b2904af3 --format json --no-input
  ags iam users list-platform-accounts --namespace dzakwan-rpsarena --user-id 1dba9fa312fc4e448733b846b2904af3 --format json --no-input
  ```
  Hasil 2026-11-20:
  - `get-publisher`: publisher namespace `dzakwan` (namespace studio, yang di Shared Cloud berperan sebagai publisher), publisher user ID `16eb88ab…`. Game user ID di `dzakwan-rpsarena` adalah `1dba9fa3…`. Satu akun, dua ID.
  - `list-platform-accounts` (endpoint admin): satu link, `platformId: justice`, `originNamespace: dzakwan`. Belum ada platform pihak ketiga yang ter-link.
  - `get-information` ditolak **403, errorCode 20013**. Itu endpoint *public* untuk data milik sendiri. `RequireValidUserFilter` di `core/justice-iam-service/pkg/apicommon/authfilter.go:219` menolak bila `userId` di path tidak sama dengan user ID di token. Token admin bukan milik user1, jadi ditolak meskipun tidak ada permission string yang diminta. Versi adminnya adalah `list-platform-accounts` (`/iam/v3/admin/.../users/{userId}/platforms`).
- [x] Centang M2.1 di Notion.

## M2.2 + M2.3 · Learn: jalur request

```text
SDK → ALB → Emissary (Envoy) → authservice + rlsservice → justice-iam-service → Postgres/Redis → Kafka → OTel
```

**Tujuan M2.2:** peta jalur request, bukan detail implementasi. Hasilnya menjadi bahan sequence diagram Prove M2.

M2.2 selesai kalau kamu bisa:

1. menyebut urutan komponen dari SDK sampai database, lalu jalur baliknya, tanpa melihat catatan;
2. menyebut repo pemilik setiap komponen dan tugasnya dalam satu kalimat;
3. menjelaskan siapa yang bisa menolak request: `rlsservice` (429) dan IAM (401, 403), sedangkan `authservice` tidak pernah menolak;
4. menyebut ke mana data disimpan (Postgres, Redis, MongoDB), ke mana event dikirim (Kafka), dan bagaimana trace request dicatat (OpenTelemetry);
5. mengisi tabel ringkasan 9 hop × 2 skenario.

**Di luar cakupan** (catat pertanyaannya, jangan dikejar sekarang):

| Topik | Dipelajari di |
| --- | --- |
| Isi handler baris per baris, query SQL, format key Redis | M2.5 (satu endpoint sampai handler) |
| Detail PKCE dan isi token | M2.1 |
| Konfigurasi load balancer, Flux, overlay, dan deploy | M6 |
| Rule dan algoritma rate limit | opsional |
| Siapa yang membaca event Kafka | M5, M9 |
| Membaca trace dan log di Grafana | M7 |
| Moduliths dan struktur internal `core/` | M2.3, M3 |

Batas waktu sekitar 75 menit. Tanya di kanal tim kalau tersangkut lebih dari 30 menit.

Cara belajar: ikuti dua request nyata di `ags-pseudo-monorepo` hop demi hop, masing-masing dengan bukti dari kode atau uji langsung:

- **Login:** `POST /iam/v3/oauth/token`, operationId `TokenGrantV3`, grant `authorization_code` + PKCE.
- **Panggilan admin:** `GET /iam/v3/admin/namespaces/{namespace}/users/{userId}`, operationId `AdminGetUserByUserIdV3`, dipanggil Admin Portal. Endpoint ini sama dengan yang dipakai di M2.4 dan M2.5.

### 1. Lihat alurnya

- [ ] Buka [Perjalanan satu request IAM](https://claude.ai/artifact/2hNZoMgLdbZDH8UZjdDVPM) (gaya AccelByte Marketing Design System). Ikuti kesembilan hop di kedua tab.

| Hop | Komponen | Repo | Login | Panggilan admin |
| --- | --- | --- | --- | --- |
| 1 | Client SDK | `extend/justice-codegen-sdk-spec` → `extend/justice-codegen-modular-sdk`; Admin Portal di `web/justice-adminportal-website` | `TokenGrantV3` (`spec/development_main/iam.json:23191`) | `getUser_ByUserId_v3` (`UserAdapter.ts:65`; spec `iam.json:15280`) |
| 2 | ALB AWS, dibuat AWS Load Balancer Controller dari Ingress `emissary-ingress-wildcard` (`*.internal.gamingservices.accelbyte.io` → `emissary-ingress:443`) | `infra/deployments` (Ingress `foundations/justice/internal/services-overlay/emissary-ingress/ingress-wildcard.yaml`); `infra/iac` (security group ALB, us-west-2) | sama | sama |
| 3 | Emissary (Envoy): `Mapping` `prefix: /iam` → `justice-iam-service:80` | `infra/deployments` | sama | sama |
| 4 | `authservice`: kenali caller, isi header `x-ab-rl-*`, **selalu OK** | `core/justice-rate-limit-service` | dari client (Basic auth → tanya IAM) | dari claim Bearer JWT |
| 5 | `rlsservice`: fixed window, 429 bila quota habis | `core/justice-rate-limit-service` | sama | sama |
| 6 | IAM handler | `core/justice-iam-service` | `tokenRequestV3Handler` (`pkg/oauth/api/v3api.go:475`), PKCE dicek di sini | filter `RequireAuthFilter` → `getUserByUserIDHandlerV3` (`pkg/account/api/v3api.go:1556-1589`) |
| 7 | Database | `core/justice-iam-service` DAO | Redis: authorize request (berisi `CodeChallenge`, TTL) dan code; Postgres: user, client | Postgres saja: `Users().GetUser` (`pkg/account/dao/postgres/user.go:273`) + `Bans().GetUserBans` |
| 8 | Kafka | `common/go/eventstream-go-sdk`, contract di `core/justice-api-specification` | `oauthTokenGenerated` ke topic `oauthToken` | tidak ada event (hanya membaca) |
| 9 | Tracing dan log | `common/go/observability-go-sdk` | `x-ab-traceid`, `traceID` ikut di event | `x-ab-traceid`; `log.Attribute` menyamarkan field PII |

Siapa yang menolak request:

- **Emissary `authservice` tidak pernah menolak.** `Check()` di `pkg/authservice/grpc/envoyauthservice.go` selalu membalas OK. Gunanya hanya mengenali caller demi rate limit.
- **`rlsservice` menolak hanya karena quota** (429).
- **IAM yang memutuskan** 401 (token tidak sah) dan 403 (permission atau kepemilikan kurang).

Kata "authorization" di program merujuk ke nama mekanisme Envoy (*external authorization*), bukan tempat permission diperiksa.

Koreksi untuk catatan PKCE: challenge "dititipkan" IAM di **Redis** (`pkg/oauth/dao/redis/authorizationrequest.go`, key berisi `request_id`, TTL default 1800 detik). Authorization code-nya sendiri berupa JWT yang membawa `request_id`, juga disimpan di Redis, dan dianggap "sudah dipakai" bila tidak ditemukan lagi.

**Hop 6 hanya untuk path `/iam/...`.** Request ke service lain tidak lewat IAM. Emissary meneruskannya langsung, misalnya `/leaderboard` ke `justice-leaderboard-service:80`. Service itu memeriksa token sendiri memakai `iam-go-sdk`:

- `StartLocalValidation()` mengunduh JWKS dan revocation list secara berkala;
- detail role diambil dari IAM memakai token service (`ClientTokenGrant()`) lalu di-cache;
- setiap route memasang `AuthFilter.Auth(auth.WithPermission(...))`.

Bukti: `core/justice-leaderboard-service/cmd/justice-leaderboard-service/main.go:182-191` dan `pkg/leaderboard/api/v1/configuration.go:30`.

### 2. Buktikan sendiri (read-only, tanpa token)

- [ ] Header gateway dan trace ID:
  ```bash
  curl -s -o /dev/null -D - https://dzakwan-rpsarena.internal.gamingservices.accelbyte.io/iam/v3/oauth/jwks | grep -i -E "server|envoy|traceid"
  ```
  Harus muncul `server: envoy`, `x-envoy-upstream-service-time`, dan `x-ab-traceid`.
- [ ] Siapa yang menolak token palsu:
  ```bash
  curl -s -D - -H "Authorization: Bearer not-a-real-token" https://dzakwan-rpsarena.internal.gamingservices.accelbyte.io/iam/v3/public/users/me | grep -i -E "^HTTP|envoy|errorCode"
  ```
  Hasilnya `401` dengan `errorCode 20001` (format IAM) plus `x-envoy-upstream-service-time`, artinya request sampai di IAM dan IAM yang menolak.
- [ ] Baca `infra/deployments/foundations/justice/internal/services-overlay/justice-iam-service/infrastructure/ingress/path-mapping.yaml` (bagian `Mapping` pertama). Jangan buka `secret.*.yaml` di folder yang sama.

### 3. Referensi untuk pendalaman

- [ ] `ags-pseudo-monorepo/docs/groups/core.md`: bagian `justice-iam-service`, **The three moduliths**, `justice-rate-limit-service`, `justice-api-specification`.
- [ ] `core/justice-iam-service/CLAUDE.md` dan `.claude/rules/`.
- [ ] `ags-pseudo-monorepo/CLAUDE.md` bagian `infra/deployments`.
- [ ] `docs/groups/common.md`: `eventstream-go-sdk`, `observability-go-sdk`, `iam-go-sdk`.
- [ ] Confluence:
  - [Tech Spec: AGS Rate Limit using Emissary Ingress MVP](https://accelbyte.atlassian.net/wiki/spaces/au/pages/3731292254);
  - [Rate Limit: State of the service](https://accelbyte.atlassian.net/wiki/spaces/JC/pages/3927539809);
  - [Tech Spec: Emissary Upgrade from 3.5.2](https://accelbyte.atlassian.net/wiki/spaces/EEL/pages/4090331166), bagian Overview.
- [ ] Docs publik: [Rate limit policy](https://docs.accelbyte.io/policies/rate-limit/), [Technical overview](https://docs.accelbyte.io/gaming-services/getting-started/technical-overview/), [API events IAM account](https://docs.accelbyte.io/gaming-services/knowledge-base/api-events/iam-account/).
- [ ] Untuk setiap komponen di jalur request, catat repo dan pemiliknya. Daftar ini dipakai lagi di Prove.
- [ ] Centang M2.2 dan M2.3 di Notion.

## M2.4 · Do: satu endpoint admin, tiga cara

Hasil yang harus ada: tiga respons 200, satu 403 terdokumentasi, dan tabel perbandingan.

### 1. curl + token client_credentials

Jalankan di terminalmu sendiri. Jangan tempel secret atau token ke Claude, PR, atau Notion.

- [ ] Admin Portal → buat confidential IAM client `m2-explorer` **tanpa** permission. Jangan memakai `rps-backend`.
- [ ] Ambil token dan panggil endpoint:
  ```bash
  BASE=https://dzakwan-rpsarena.internal.gamingservices.accelbyte.io
  read -r  CID           # client ID m2-explorer
  read -rs CSECRET       # secret, tidak tampil di layar dan tidak masuk history
  TOKEN=$(curl -s -u "$CID:$CSECRET" -d grant_type=client_credentials "$BASE/iam/v3/oauth/token" | jq -r .access_token)
  curl -s -w '\nHTTP %{http_code}\n' -H "Authorization: Bearer $TOKEN" \
    "$BASE/iam/v3/admin/namespaces/dzakwan-rpsarena/users/1dba9fa312fc4e448733b846b2904af3"
  ```
- [ ] Catat hasil **403** beserta `errorCode`-nya.
- [ ] Tambahkan permission module IAM user read ke `m2-explorer`, ambil token baru, ulangi panggilan, dan pastikan hasilnya **200**.
- [ ] Lihat claim token (payload saja; tokennya tidak dicetak):
  ```bash
  echo "$TOKEN" | cut -d. -f2 | tr '_-' '/+' | base64 -d 2>/dev/null | jq '{client_id, namespace, sub, permissions}'
  ```
  Jika `base64` mengeluh soal padding, tambahkan `=` di akhir string.

### 2. AGS CLI

- [x] Jalankan:
  ```bash
  ags iam users get --namespace dzakwan-rpsarena --user-id 1dba9fa312fc4e448733b846b2904af3 --format json --no-input
  ```
  Hasil 2026-11-20: data user1 kembali (`displayName` "RPS Tester 1", `testAccount: true`, `authType` `EMAILPASSWD`).
  - Identitas yang dipakai adalah token user admin dari `ags auth login`. Login itu sendiri berupa Authorization Code + PKCE (`code_challenge_method=S256`) lewat public client `3d0c0bde…` dengan redirect loopback `http://127.0.0.1:8080`, pola yang sama dengan `rps-web`.
  - Di data user1, `permissions` dan `roles` kosong. Aksesnya datang dari `namespaceRoles` (satu role, namespace `*`), jadi permission user didapat lewat role, bukan ditempel langsung ke akun.

### 3. AGS API MCP dari Claude Code

- [ ] Minta Claude: "pakai AGS API MCP untuk menjalankan AdminGetUserByUserIdV3 di dzakwan-rpsarena untuk user1, lalu tunjukkan identitas token yang dipakai (`get_token_info`)."

### Tabel perbandingan

- [ ] Isi tabel ini:

  | Cara | Grant / token | Asal permission | Ada `sub`? | Status | Catatan |
  | --- | --- | --- | --- | --- | --- |
  | curl | client_credentials (`m2-explorer`) | IAM client | | 403 → 200 | |
  | `ags` CLI | user token (authorization code + PKCE, client `3d0c0bde…`) | role akun admin | ya (akun admin) | 200 | redirect loopback `127.0.0.1:8080` |
  | MCP | | | | | |

### Penutup

- [ ] Hapus `m2-explorer` di Admin Portal.
- [ ] Centang M2.4 di Notion.

Sumber: [AGS CLI](https://docs.accelbyte.io/gaming-services/modules/developer-tools/ags-cli/), [CLI commands](https://docs.accelbyte.io/gaming-services/modules/developer-tools/ags-cli/commands/), [AGS API MCP Server](https://docs.accelbyte.io/gaming-services/modules/developer-tools/ags-api-mcp-server/), [API Explorer](https://docs.accelbyte.io/api-explorer/), internal [Emissary Mapping For AGS MCP Server](https://accelbyte.atlassian.net/wiki/spaces/EEL/pages/4488036356).

## M2.5 · Do: telusuri endpoint ke empat tempat

Semua path relatif terhadap `~/projects/ags-pseudo-monorepo`. Titik awal di bawah sudah dicek pada commit sync 2026-11-20.

| # | Tempat | Titik awal | Yang dicatat |
| --- | --- | --- | --- |
| 1 | Spec | `extend/justice-codegen-sdk-spec/spec/development_main/iam.json:15280` (juga ada `stage_main`, `demo_main`) | `operationId` `AdminGetUserByUserIdV3`, permission di spec, beda antar-environment |
| 2 | Handler | `core/justice-iam-service/pkg/account/api/v3api.go:1560-1589` | `RequireAuthFilter` dengan `ADMIN:NAMESPACE:{namespace}:USER:{userId}` + `ActionRead`, handler yang dipanggil, lalu ikuti ke service dan data layer |
| 3 | Overlay + path mapping | `infra/deployments/foundations/justice/internal/services-overlay/justice-iam-service/infrastructure/ingress/path-mapping.yaml` (ada juga `stage` dan `prod`) | `prefix: /iam` di baris 9, service tujuan, file overlay lain di folder itu |
| 4 | Admin Portal | DevTools → Network di halaman Users → detail user1; kode SDK di `web/justice-adminportal-website/modules-sdk/ap-sdk-iam` (`getUser_ByUserId_v3`) | request yang sama di Network, modul halaman yang memanggilnya |

Perintah pencarian:

```bash
git -C extend/justice-codegen-sdk-spec grep -n -F '/iam/v3/admin/namespaces/{namespace}/users/{userId}"'
git -C core/justice-iam-service grep -n '"AdminGetUserByUserIdV3"'
git -C infra/deployments ls-files | grep 'justice-iam-service/.*path-mapping'
git -C web/justice-adminportal-website grep -l 'getUser_ByUserId_v3('
```

Permission `[READ]` diperiksa **di dalam IAM** oleh `RequireAuthFilter` (`v3api.go`). `authservice` di Emissary hanya membaca JWT untuk kunci rate limit dan tidak pernah menolak (lihat M2.2).

- [ ] Isi keempat baris tabel dengan path file dan nomor baris dari penelusuranmu sendiri.
- [x] Pertanyaan `authservice` terjawab di M2.2: tidak pernah menolak.
- [ ] Bonus: pilih satu event IAM di `core/justice-api-specification/Iam/AsyncAPI/`, lalu cari publisher-nya di `core/justice-iam-service`.
- [ ] Centang M2.5 di Notion.

## M2 · Prove: sequence diagram

Isi diagram:

1. Login PKCE `rps-web`.
2. Satu panggilan terautentikasi: endpoint admin di atas, atau `GET /iam/v3/public/users/me`.

Gunakan Mermaid `sequenceDiagram`. Setiap participant menyebut repo-nya.

| Participant | Repo |
| --- | --- |
| Browser + SDK `@accelbyte/sdk-iam` | `extend/justice-codegen-sdk-spec` → `extend/justice-codegen-modular-sdk` |
| ALB | `infra/deployments` (Ingress) + `infra/iac` (security group) |
| Emissary + `path-mapping.yaml` | `infra/deployments` |
| `authservice` + `rlsservice` | `core/justice-rate-limit-service` |
| IAM | `core/justice-iam-service` (cek apakah dibundel modulith) |
| Postgres / Redis | Postgres: AWS RDS `justice-shared` di `infra/iac`; lokasi Redis belum dicek |
| Kafka event | `common/go/eventstream-go-sdk`, contract di `core/justice-api-specification`; cluster AWS MSK di `infra/iac` |
| OTel | `common/go/observability-go-sdk` |
| Permission module | `core/roles-seeding` |
| Login website | halaman `internal.gamingservices.accelbyte.io/auth/` |

Fakta login yang sudah terbukti dan bisa langsung dipakai di diagram:

1. `GET /iam/v3/oauth/authorize?...&state&code_challenge&code_challenge_method=S256` dibalas **302** ke `https://internal.gamingservices.accelbyte.io/auth/?...&request_id=…`. Challenge dan state disimpan IAM di server; URL login hanya membawa `request_id`.
2. GET `/authorize` belum menghasilkan code. Code baru dibuat setelah password cocok di `POST /iam/v3/authenticate` (`authenticateV3Handler`). Code asli (JWT) disimpan di Redis di bawah UUID acak dengan TTL 600 detik, dan browser hanya menerima UUID itu (`core/justice-iam-service/pkg/oauth/api/v3handlers.go:5221-5254`). IAM lalu mengarahkan browser ke `http://localhost:5173/callback?code=<UUID>&state=…`.
3. `POST /iam/v3/oauth/token` dengan body form: `grant_type=authorization_code`, `code`, `code_verifier`, `client_id`, `redirect_uri` (`@accelbyte/sdk-iam` 6.3.7). Di dev request ini lewat proxy Vite `/iam`.
4. IAM mencocokkan `base64url(SHA-256(code_verifier))` dengan challenge, memastikan code belum dipakai serta `client_id` dan `redirect_uri` sama, lalu mengembalikan access token dan refresh token. Code hangus karena entri Redis-nya dihapus (`v3handlers.go:4011`). Pencocokan PKCE dan `redirect_uri` ada di `common/go/osin/access.go:269-292`; error-nya `invalid_grant` "code_verifier invalid (rfc7636)".
5. Token disimpan di memori tab, jadi reload berarti logout (`apps/client/src/ags/auth.ts:15`).

- [ ] Buat diagram.
- [ ] Simpan di KBOF (`ags-knowledgebase`) atau space AI Confluence.
- [ ] Tautkan di halaman Notion M2, lalu centang M2.

## Meet · Developer Support

- [ ] Kirim permintaan jadwal lewat mentor atau `#help-ags`.
- [ ] Siapkan dari bacaan: [Developer Support space](https://accelbyte.atlassian.net/wiki/spaces/DEVSUP) dan [Setting up Support Bot (AGS Investigate) with AGS Assistant Mapping](https://accelbyte.atlassian.net/wiki/spaces/AI/pages/4837113857).
- [ ] Pertanyaan yang dibawa:
  1. Bagaimana pertanyaan studio sampai ke tim kalian (kanal, ticket, SLA)?
  2. Seberapa banyak pertanyaan soal IAM: 403/permission, redirect URI, token?
  3. Apa yang dikerjakan Support Coordinator dan AGS Assistant hari ini, dan di mana mereka salah atau lambat?
  4. Informasi apa yang paling sering kurang dari laporan studio?
- [ ] Contoh friksi customer dari RPS Arena untuk dibawa:
  - namespace Shared Cloud menolak permission kustom;
  - redirect URI harus sama persis;
  - login namespace game diarahkan ke login akun AccelByte;
  - permission baru tidak berlaku sampai token server di-refresh.
- [ ] Setelah bertemu, tulis setengah halaman user thread: apa yang mereka kerjakan, tool apa yang dipakai, dan apa yang memperlambat mereka.

## Aturan

- Token dan secret tidak ditempel ke Claude, PR, atau Notion.
- `ags-docs/private-documentation` hanya untuk dibaca; jangan disalin atau dikutip.
- Mutasi hanya di `dzakwan-rpsarena`. Client sementara dihapus setelah dipakai.

## Exit check M2

- [ ] M2.1–M2.3 dicentang di Notion.
- [ ] M2.4: tiga respons 200, satu 403 terdokumentasi, tabel perbandingan terisi, `m2-explorer` sudah dihapus.
- [ ] M2.5: empat lokasi dengan path dan nomor baris.
- [ ] Prove: diagram tersimpan di KBOF atau Confluence dan tertaut di Notion.
- [ ] Meet: jadwal terkirim dan pertanyaan siap.
- [ ] Mentor menandatangani exit check.
