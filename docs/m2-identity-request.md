# M2 · Identity and the life of a request

Checklist untuk menyelesaikan M2 New Engineer Program. Tracker: Notion → database **Checklist**, item M2 dan M2.1–M2.5 di kolom `Dzakwan`.

**Goal M2:** trace one API call from the game client to the database and back.

## Status

| Item | Tipe | Isi | Status |
| --- | --- | --- | --- |
| Persiapan | — | sync 7 repo M2, login `ags` | selesai 2026-11-20 |
| M2.1 | Learn | IAM: namespace, linking, OAuth2, token user vs client, permission | |
| M2.2 | Learn | jalur request SDK → … → OTel | |
| M2.3 | Learn | `justice-iam-service/CLAUDE.md`, `docs/groups/core.md` (tier, modulith) | |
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

## M2.2 · Learn: jalur request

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

- [ ] `ags-pseudo-monorepo/docs/groups/core.md`: bagian `justice-rate-limit-service` dan `justice-api-specification`. Bagian IAM dan moduliths dibahas di M2.3.
- [ ] `ags-pseudo-monorepo/CLAUDE.md` bagian `infra/deployments`.
- [ ] `docs/groups/common.md`: `eventstream-go-sdk`, `observability-go-sdk`, `iam-go-sdk`.
- [ ] Confluence:
  - [Tech Spec: AGS Rate Limit using Emissary Ingress MVP](https://accelbyte.atlassian.net/wiki/spaces/au/pages/3731292254);
  - [Rate Limit: State of the service](https://accelbyte.atlassian.net/wiki/spaces/JC/pages/3927539809);
  - [Tech Spec: Emissary Upgrade from 3.5.2](https://accelbyte.atlassian.net/wiki/spaces/EEL/pages/4090331166), bagian Overview.
- [ ] Docs publik: [Rate limit policy](https://docs.accelbyte.io/policies/rate-limit/), [Technical overview](https://docs.accelbyte.io/gaming-services/getting-started/technical-overview/), [API events IAM account](https://docs.accelbyte.io/gaming-services/knowledge-base/api-events/iam-account/).
- [ ] Untuk setiap komponen di jalur request, catat repo dan pemiliknya. Daftar ini dipakai lagi di Prove.
- [ ] Centang M2.2 di Notion.

## M2.3 · Learn: peta `core/` (IAM, tier, modulith)

> "`core/justice-iam-service/CLAUDE.md` and `docs/groups/core.md`, which covers the tiers and the three moduliths."

**Tujuan M2.3:** peta, bukan detail implementasi. M2.2 menjawab lewat mana request berjalan. M2.3 menjawab di mana service tujuannya berada di `core/` dan dalam bentuk apa service itu di-deploy.

Materi: [Peta core/ AGS](https://claude.ai/artifact/TxvuBZzurgEX7FhPNeLc8z). Link file di dalamnya terkunci ke commit: monorepo `9495e22`, IAM `1587f39`, `ags-foundations-go` `b7514d1`, `ags-online-go` `a7565e4`, `ags-multiplayer-go` `a4b1f72`.

M2.3 selesai kalau kamu bisa:

1. menjelaskan susunan repo IAM: layer API, service, dan DAO, serta paket utamanya (`pkg/oauth`, `pkg/account`, `pkg/client`);
2. menyebut tiga level autentikasi API IAM (Bearer, Basic, public) dengan satu contoh masing-masing;
3. mengelompokkan service di `core/` ke tier Foundations, Online, dan Multiplayer, lalu mencocokkannya dengan paket produk di docs.accelbyte.io;
4. menjelaskan modulith: apa itu, kenapa dibuat, bagaimana cara kerjanya, dan akibatnya bagi engineer;
5. membedakan arti kata "tier" di `core.md`, `infra/iac`, dan `infra/deployments`.

**Di luar cakupan:**

| Topik | Dipelajari di |
| --- | --- |
| Isi dan fitur tiap service | M3 (Online), M4 (Multiplayer) |
| Release, hotfix, dan pipeline modulith | M6 |
| Observability per module | M7 |
| Isi `core/roles-seeding` dan permission module | opsional |
| Internal service Java (Gradle, Jersey, Spring) | saat mengerjakan service itu |

Batas waktu sekitar 75 menit.

### Langkah

- [ ] Baca `core/justice-iam-service/CLAUDE.md` dan `.claude/rules/`, dengan Bagian A artifact sebagai pemandu. Fokus: Architecture Overview, Data flow, Authentication flow, Technical Invariants.
- [ ] Baca tier di `docs/groups/core.md`: baris 1–45, lalu baris 110 (Foundations), 274 (Online), dan 370 (Multiplayer). Cocokkan dengan Bagian B.
- [ ] Baca `core.md` baris 46–106 (moduliths), lalu Confluence [Modulith One-Pager](https://accelbyte.atlassian.net/wiki/spaces/JC/pages/4920639547) bagian What it is, Repo strategy, dan Automation.
- [ ] Bandingkan isi modulith dengan tulisan di `core.md`:
  ```bash
  cd ~/projects/ags-pseudo-monorepo
  ls core/ags-foundations-go/modules core/ags-online-go/modules core/ags-multiplayer-go/modules
  git -C core/ags-online-go config -f .gitmodules --get-regexp 'submodule\..*\.url'
  git -C core/ags-online-go submodule status   # awalan "-" = submodule belum di-init
  ```
- [ ] Tulis ringkasan M2.3 memakai template di langkah 6 artifact, dengan kata-katamu sendiri.
- [ ] Centang M2.3 di Notion.

### Catatan: `core.md` tertinggal dari repo

Dicek 2026-11-23: `.gitmodules` di HEAD tiap modulith dibandingkan dengan `core.md` (terakhir diubah 2026-11-18).

| Modulith | `core.md` | `.gitmodules` | Belum tercatat di `core.md` |
| --- | --- | --- | --- |
| `ags-foundations-go` | 9 | 10 | `basic` → `justice-basic-go-service` (`fd56704`, 2026-11-10) |
| `ags-online-go` | 6 | 8 | `seasonpass` → `justice-seasonpass-go-service` (`eb34a9a`, 2026-09-21); `social` → `justice-social-go-service` (`4732979`, 2026-11-19) |
| `ags-multiplayer-go` | 7 | 7 | cocok |

`justice-basic-go-service` dan `justice-social-go-service` juga belum terdaftar di `ags-repos.yaml`, jadi `sync-repos.ts` tidak meng-clone keduanya. `core.md` sendiri memberi saran yang sama untuk README `ags-online-go`: percayai `modules/` dan `.gitmodules`, bukan prosa. Ini kandidat PR perbaikan dokumen; bicarakan dulu dengan mentor.

## M2.4 · Do: satu endpoint admin, tiga cara

Hasil yang harus ada: tiga respons 200, satu 403 terdokumentasi, dan tabel perbandingan.

Materi langkah demi langkah: [Satu Endpoint, Tiga Cara](https://claude.ai/artifact/8ddDW8kr9eRCKcLx82gCZk) (14 langkah dengan checkbox, label Admin Portal sesuai docs "Manage access control for applications").

### 1. curl + token client_credentials

Jalankan di terminalmu sendiri. Jangan tempel secret atau token ke Claude, PR, atau Notion.

- [ ] Admin Portal → buat confidential IAM client `m2-explorer` **tanpa** permission. Jangan memakai `rps-backend`.
- [ ] Ambil token dan panggil endpoint:
  ```bash
  BASE=https://dzakwan-rpsarena.internal.gamingservices.accelbyte.io
  # read dibungkus function: kalau ikut di-paste bersama baris lain, read memakan baris paste berikutnya
  get_token() {
    read -r  -p "Client ID (32 hex): " CID
    read -rs -p "Client secret: " CSECRET; echo
    RESP=$(curl -s -u "$CID:$CSECRET" -d grant_type=client_credentials "$BASE/iam/v3/oauth/token")
    echo "$RESP" | jq 'del(.access_token, .refresh_token)'
    TOKEN=$(echo "$RESP" | jq -r .access_token)
  }
  # paste semua di atas, lalu ketik terpisah:
  get_token
  curl -s -w '\nHTTP %{http_code}\n' -H "Authorization: Bearer $TOKEN" \
    "$BASE/iam/v3/admin/namespaces/dzakwan-rpsarena/users/1dba9fa312fc4e448733b846b2904af3"
  ```
- [ ] Catat hasil **403** beserta `errorCode`-nya. Yang diharapkan `20013` (`InsufficientPermissions`, `core/justice-iam-service/pkg/event/constant.go:2327`), dibalas oleh `RequireAuthFilter` (`pkg/apicommon/authfilter.go:112`).
- [ ] Tambahkan permission module IAM user read ke `m2-explorer`, ambil token baru, ulangi panggilan, dan pastikan hasilnya **200**.
- [ ] Lihat claim token (payload saja; tokennya tidak dicetak):
  ```bash
  echo "$TOKEN" | jq -R 'split(".")[1] | gsub("-";"+") | gsub("_";"/") | @base64d | fromjson | {client_id, namespace, sub, permissions, exp}'
  ```
  Diuji dengan JWT dummy; `jq` 1.8 menerima base64 tanpa padding.

### 2. AGS CLI

- [x] Jalankan:
  ```bash
  ags iam users get --namespace dzakwan-rpsarena --user-id 1dba9fa312fc4e448733b846b2904af3 --format json --no-input
  ```
  Hasil 2026-11-20: data user1 kembali (`displayName` "RPS Tester 1", `testAccount: true`, `authType` `EMAILPASSWD`).
  - Identitas yang dipakai adalah token user admin dari `ags auth login`. Login itu sendiri berupa Authorization Code + PKCE (`code_challenge_method=S256`) lewat public client `3d0c0bde…` dengan redirect loopback `http://127.0.0.1:8080`, pola yang sama dengan `rps-web`.
  - Di data user1 (user yang dicari, bukan pemanggil), `permissions` dan `roles` kosong. Aksesnya datang dari `namespaceRoles` (satu role, namespace `*`). Akun manusia mendapat permission lewat role; untuk akun admin pemanggil, lihat claim `namespace_roles` di token-nya.

### 3. AGS API MCP dari Claude Code

Server sudah terpasang lewat plugin `accelbyte-ai-plugins` sebagai `ags_api`, dengan URL `https://dzakwan-rpsarena.internal.gamingservices.accelbyte.io/mcp/dzakwan-rpsarena`. Statusnya belum login (cek 2026-11-23: request tanpa token dibalas 401 + `www-authenticate`, metadata menunjuk IAM `https://internal.gamingservices.accelbyte.io/dzakwan-rpsarena`).

- [ ] `/mcp` di Claude Code → `plugin:accelbyte-ai-plugins:ags_api` → **Authenticate** → login dengan akun admin di browser. Claude Code mendaftarkan client lewat DCR lalu memakai Authorization Code + PKCE; token disimpan Claude Code, bukan server MCP.
- [ ] Minta Claude: "pakai AGS API MCP untuk menjalankan `get_token_info` (tanpa menampilkan token), lalu `run-apis` untuk AdminGetUserByUserIdV3 di dzakwan-rpsarena untuk user1."
- [ ] Bandingkan `sub` dan client ID dengan hasil CLI.
- Kalau login gagal dengan "Invalid Request" atau "invalid client ID": `/mcp` → Clear authentication → login ulang.

**Temuan 2026-11-23: MCP membalas 404, curl dan CLI 200.** `run-apis` dengan input benar (`namespace` = `dzakwan-rpsarena`, `userId` = user1) membalas 404 `errorCode 20008`. Auth lolos (bukan 401 atau 403). Penyebabnya satu claim token:

| Token | `parent_namespace` | Namespace studio menurut IAM | Hasil |
| --- | --- | --- | --- |
| curl (`m2-explorer`) | `dzakwan` | `dzakwan` → game user ID diterjemahkan ke publisher user ID | 200 |
| MCP (`iss` …`/dzakwan-rpsarena`) | `foundations` | = `JUSTICE_PUBLISHER_NAMESPACE`, jadi IAM memakai `dzakwan-rpsarena` sendiri → tidak diterjemahkan → user dicari langsung di game namespace | 404 |

- Kode: `GetMultiTenantPublisherNamespace` (`core/justice-iam-service/pkg/apicommon/apicommon.go:1311`), `GetPublisherUser` (`:1626`), respons 404 (`pkg/account/api/v3userhandlers.go:8563`). Publisher namespace internal: `infra/deployments/foundations/justice/internal/services-overlay/justice-iam-service/configmap.service.yaml:23`.
- ID di pesan 404 (`37b644…`) adalah `userIDSender`, ID pemanggil, bukan user yang dicari.
- `dzakwan-` di `namespace_roles` bukan typo. Itu notasi role studio untuk semua game namespace-nya (`apicommon.go:590`: "the possible assign namespace is: {studio} & {studio}- & {game}").

#### Root cause: client MCP adalah surrogate CIMD dengan parent `foundations`

Diteliti 2026-11-23 (IAM `1587f39`, read-only):

1. Discovery IAM per namespace mengiklankan dua cara registrasi: DCR dan CIMD (`client_id_metadata_document_supported: true`):
   ```bash
   curl -s https://internal.gamingservices.accelbyte.io/.well-known/oauth-authorization-server/dzakwan-rpsarena | jq '{registration_endpoint, client_id_metadata_document_supported}'
   ```
2. Client MCP `cc9d0503…` **tidak ada** di `dzakwan-rpsarena`. `ags iam clients get` membalas 10365 "Client not found", sementara kontrol `13ea7a17…` (rps-web) ditemukan dengan `parentNamespace: dzakwan`. Client DCR yang terdaftar lewat endpoint namespaced pasti ada di sana dengan parent studio (`pkg/oauth/api/v3handlers.go`, sekitar baris 11060-11080). Jadi client MCP bukan DCR; ia surrogate CIMD.
3. Surrogate CIMD selalu disimpan di publisher namespace, dengan `Namespace` dan `ParentNamespace` sama-sama `foundations` (`pkg/oauth/cimd/resolver.go:315-324`, `pkg/oauth/api/api.go:379-393`).
4. Saat token diterbitkan, `namespace` diambil dari grant (`dzakwan-rpsarena`), tapi `parent_namespace` diambil dari client row:
   - `pkg/oauth/api/v3consenthandlers.go:303` (consent, satu-satunya jalur yang dilewati CIMD);
   - `pkg/oauth/model/jwtstore.go:284` (code exchange);
   - `pkg/oauth/model/jwtstore.go:500` (refresh).
5. PR #4441 (`11a01f86c`, 2026-07-29, "fix: resolve the tenant account namespace for CIMD logins") sudah menyamakan `namespace`, `sub`, `namespace_roles`, dan studio namespace dengan client biasa, lewat `studioNamespaceForGrant` (`jwtstore.go:715`). `parent_namespace` belum. Client biasa di game namespace punya parent studio (token `m2-explorer`: `dzakwan`).
6. Akibatnya, `GetMultiTenantPublisherNamespace("dzakwan-rpsarena", "foundations")` menghasilkan `dzakwan-rpsarena`. Path tidak dianggap game namespace, ID tidak diterjemahkan, dan hasilnya 404.

Bukti tambahan: client ID MCP **sama**, `cc9d0503…`, di server game (`/mcp/dzakwan-rpsarena`) dan di server studio (`/mcp/dzakwan`). DCR mendaftarkan client per namespace, sehingga satu client untuk dua namespace hanya cocok dengan surrogate CIMD global.

**Workaround terkonfirmasi 2026-11-23:** server MCP tingkat studio `https://dzakwan.internal.gamingservices.accelbyte.io/mcp/dzakwan` (ditambahkan sementara dengan `claude mcp add --transport http --scope user ags-api-studio <URL>`). Token-nya berisi `namespace: dzakwan` + `parent: foundations`, sub studio `9fd18fd8…`. `run-apis` dengan `namespace = dzakwan-rpsarena` dan `userId = 1dba9fa3…` membalas **200** (`displayName` "RPS Tester 1", trace `49c7a05d701f41cf930d6d757f9dad2c`). Hapus setelah selesai: `claude mcp remove --scope user ags-api-studio`.

#### Layak di-raise? (analisis 2026-11-24)

Ya, sebagai **pertanyaan berprioritas rendah** lewat workflow "AGS - Ask a Question" di #help-ags. Bukan "Report an issue" dengan severity.

Kenapa layak:
- bisa direproduksi, root cause sampai baris kode, dan tidak ada tiket duplikat (JQL CIMD + namespace);
- ada preseden yang tim akui sebagai bug IAM: kasus Dreamhaven, Januari 2026, client game namespace dengan `parent_namespace = foundations` (thread #help-ags `1769482004.600509`, AAX-1641);
- dokumen resmi [IAM Token Claims and Namespace Documentation](https://accelbyte.atlassian.net/wiki/spaces/au/pages/4122345480) menyatakan `parent_namespace` **deprecated** ("persistence layer structure, having no logical meaning") dan menganjurkan `union_namespace`, tapi handler IAM sendiri masih memakai `parent_namespace`;
- satu keluarga dengan pekerjaan CIMD-tenant yang sedang aktif. AAX-3994 (selesai 2026-11-13) membuat login CIMD bekerja di tenant namespace (password, consent, third-party, 2FA), tapi tidak mencakup admin lookup ini.

Kenapa jangan dibingkai sebagai P1:
- environment internal, tidak ada customer terdampak, dan ada workaround;
- panduan audiens dari Angelo (#initiative-leveraging-ai, 2026-08-07): studio admin sebaiknya memakai `/mcp/{studio}`, sedangkan `/mcp/{studio}-{game}` untuk end-user game. Workaround-mu justru setup yang dianjurkan untuk admin. Yang perlu ditanyakan: apakah URL game memang didukung untuk operasi admin.

Etika pelaporan:
1. Diskusikan dulu dengan mentor.
2. Opsional: cek dengan bot `/ags-internal` di #help-ags-assistant.
3. Kirim lewat workflow "AGS - Ask a Question" di #help-ags. Detail panjang taruh di thread.
4. Orang yang relevan: Angelo Chan (pemilik CIMD), Ward Miao (AAX-3994), Marsel Sampe Asang dan Allen Li (IAM / AGS core). Cukup cc, jangan DM satu per satu.
5. Hindari: menyebutnya "bug" sebelum ada konfirmasi, tidak menyebut workaround dan panduan audiens, dan mengusulkan perbaikan `parent_namespace` padahal arah tim adalah `union_namespace`.

#### Draft "AGS - Ask a Question" (belum dikirim, bahasa Inggris seperti #help-ags)

- **Product Area:** IAM (CIMD / AGS API MCP)
- **Existing Ticket URL:** none. Related: AAX-3994, AAX-1641
- **Customer:** none (internal environment)
- **Question:**

> Hi team, a question on CIMD logins into a game namespace via the AGS API MCP server.
>
> **What I see (internal env, IAM 7.44.2):** the same admin account, the same CIMD client (`cc9d0503…`, Claude Code) and the same request `GET /iam/v3/admin/namespaces/dzakwan-rpsarena/users/1dba9fa312fc4e448733b846b2904af3` give:
> - **404 `20008`** via `https://dzakwan-rpsarena.internal.gamingservices.accelbyte.io/mcp/dzakwan-rpsarena`. Token: `namespace: dzakwan-rpsarena`, `union_namespace: dzakwan`, `parent_namespace: foundations`. Traces `5b7d30d18ef1433bb1949e9a1a29247d`, `59de2235dc6d4da597e56c6349c0f093`, `0ec4ce5e2e4f401c9f97af3080908592`.
> - **200** via `https://dzakwan.internal.gamingservices.accelbyte.io/mcp/dzakwan`. Token: `namespace: dzakwan`, `parent_namespace: foundations`. Trace `49c7a05d701f41cf930d6d757f9dad2c`.
> - **200** via `ags` CLI, and via a confidential client in `dzakwan-rpsarena` (`parent_namespace: dzakwan`).
>
> **What I think happens (code at `1587f39`; the relevant lines are unchanged since tag 7.44.2):**
> 1. A CIMD surrogate client lives in the publisher namespace with `ParentNamespace = foundations` (`pkg/oauth/cimd/resolver.go:315`, `pkg/oauth/api/api.go:379-393`).
> 2. The token takes `namespace` from the grant (`issuerNamespace`) but `parent_namespace` from the client row (`pkg/oauth/api/v3consenthandlers.go:303`, `pkg/oauth/model/jwtstore.go:284` and `:500`).
> 3. `GetPublisherNamespace` → `GetMultiTenantPublisherNamespace(namespace, parent_namespace)` (`pkg/apicommon/apicommon.go:1240`, `:1311`) then returns `dzakwan-rpsarena` as the studio, so `GetPublisherUser` (`:1626`) skips the game → publisher user mapping and the lookup returns 404.
>
> Confidence: the token claims, the 404/200 results and the code path are confirmed. That the MCP client is a CIMD surrogate is inferred: it is not found in `dzakwan-rpsarena` (10365), and the same client ID is used on both MCP URLs. I cannot read the `foundations` namespace to check it directly.
>
> **Questions:**
> 1. Is the game-namespace MCP URL (`/mcp/{studio}-{game}`) meant to support admin operations, or should studio admins always use `/mcp/{studio}` (as discussed in #initiative-leveraging-ai on 7 Aug)? The plugin config hint suggests the `{studio}-{game}` URL for Public Cloud.
> 2. If it is supported, should this path read the studio from `union_namespace`, which is already correct in the token (`GetUnionNamespaceFromToken`, `apicommon.go:1287`), instead of the deprecated `parent_namespace`, in line with the IAM Token Claims doc and the Dreamhaven follow-up?
>
> Workaround for now: use `/mcp/{studio}`. Happy to share more details in the thread.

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

Materi: [Satu Endpoint, Empat Tempat](https://claude.ai/artifact/H8bcZnqz1ok3uLVMLjps1z). Inti temuannya: **kontrak endpoint lahir di kode handler.** Route IAM disajikan sebagai `/iam/apidocs/api.json`, lalu di-scrape oleh `justice-codegen-sdk-spec` dan di-download sendiri oleh Admin Portal untuk `ap-sdk-iam`.

Semua path relatif terhadap `~/projects/ags-pseudo-monorepo`. Dicek 2026-11-24 pada commit spec `641e1e67`, IAM `1587f398`, deployments `e3a07999`, Admin Portal `13c7ee43`.

| # | Tempat | File dan baris | Yang dicatat |
| --- | --- | --- | --- |
| 1 | Spec | `extend/justice-codegen-sdk-spec/spec/development_main/iam.json:15280` (7.44.2, sama dengan IAM internal); `stage_main` `:14489` (7.44.0); `demo_main` `:12610` (7.18.1); orig mentah `spec/development_main/orig/iam.json:24847` | `operationId`, `x-operationId iam/admin/users/v3/get`, `x-security` READ, `x-errorCodes` (20008, 20013). File hasil generate tidak boleh diedit; perubahan lewat `template/iam/` |
| 2 | Handler | base path `core/justice-iam-service/pkg/apicommon/route.go:51`; route `pkg/account/api/v3api.go:1556-1589`; handler `pkg/account/api/v3userhandlers.go:2554` → `:8514`; DAO `pkg/account/dao/postgres/user.go:273` (query `:278`); spec disajikan `server/server.go:986` | filter: `ValidatePathParams`, `IncludeUserType`, `PermissionDocs` (→ `x-security`), `log.Attribute`, `RequireAuthFilter` READ; query `id = ? AND namespace = ?` |
| 3 | Overlay + path mapping | `infra/deployments/foundations/justice/internal/services-overlay/justice-iam-service/kustomization.yaml:9-16`; `…/infrastructure/ingress/path-mapping.yaml:9-10`; Service dasar `core/justice-iam-service/deployment/k8s/kustomize-manifest/service.yaml:26-30` | base dari repo IAM, image `master-1587f3986-…`; `prefix: /iam` → `justice-iam-service:80` → pod `:8080`; label rate limit `x-ab-rl-*`; `prod` masih `getambassador.io/v2`. Jangan buka `secret.*.yaml` |
| 4 | Admin Portal | `web/justice-adminportal-website/modules-domain/ap-access-user-management/src/pages/UsersPage/Routes/UserTab.tsx:224` → `modules/ap-global-shared/src/hooks/userDetail.ts:64` → `modules-sdk/ap-sdk-iam/src/generated-admin/endpoints/UsersAdmin$.ts:281` | `fetchUserByUserId` → `getUser_ByUserId_v3` → axios GET; SDK dari `swaggers/iam.json` (7.44.1) hasil download `development.accelbyte.io/iam/apidocs/api.json`; DevTools: status + `x-ab-traceid` |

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
- [ ] Bonus: pilih satu event IAM di `core/justice-api-specification/IAM/AsyncAPI/` (`account.yaml`, `client.yaml`, `oauth.yaml`, `rbac.yaml`), lalu cari publisher-nya di `core/justice-iam-service`. Contoh: `oauthTokenGenerated` → konstanta `EventOauthTokenGenerated` di `pkg/event/constant.go:2795`.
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

- [x] Buat diagram (draw.io): `docs/m2-prove/login-and-call.drawio` + `login-and-call.png`. Panggilan terautentikasinya `GET /iam/v3/public/users/me` (`RequireValidUserFilter` → `getMyUserHandlerV3`, `pkg/account/api/v3api.go:4936`). Halaman `/auth/` ternyata `web/justice-adminportal-website` `apps/foundations-login-app`, di-deploy sebagai `justice-login-website`. Lokasi Redis tetap belum dicek, karena host-nya hanya ada di secret IAM.
- [x] Simpan di space AI Confluence: [02. A Sequence Diagram of Login Plus One Authenticated Call](https://accelbyte.atlassian.net/wiki/spaces/AI/pages/5262737416) (PNG + `.drawio` ter-attach, 2026-11-24).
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
