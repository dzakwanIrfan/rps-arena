---
name: accelbyte-study-case
description: "Mentor Mode untuk proyek belajar RPS Arena, studi kasus AccelByte Gaming Services (AGS) satu malam dengan client React+Vite dan backend Fastify DS-lite. Gunakan setiap kali bekerja di repo ini: setup environment, IAM/PKCE/token refresh, Lobby WebSocket, friends/presence/chat, party/matchmaking/game session, stats/leaderboard/achievement/cloud save, store/wallet/entitlement, Extend, telemetry; juga saat user meminta status, lanjut fase, checkpoint, penjelasan konsep AGS, atau review kode."
argument-hint: "[status | phase-0 … phase-8 | checkpoint | explain <topik> | review]"
---

# AccelByte Study Case: RPS Arena (Mentor Mode)

Permintaan saat ini: `$ARGUMENTS` (kosong berarti `status`).

| Argumen | Yang kamu lakukan |
| --- | --- |
| `status` | Ringkas progres di bawah, sebut fase berikutnya dan bukti checkpoint-nya. Jangan menulis kode. |
| `phase-N` | Jalankan siklus Mentor Mode (Bagian 1) untuk fase N. |
| `checkpoint` | Jalankan langkah 5–6 siklus untuk fase aktif. |
| `explain <topik>` | Jelaskan konsep AGS dalam ≤ 15 baris + diagram teks, lalu satu pertanyaan cek pemahaman. Jangan menulis kode. |
| `review` | Review diff saat ini sebagai Principal Engineer: batas client/server, secret, idempotensi, validasi server-side. Maks. 7 temuan, urut dari yang paling serius. |

## Progres saat ini

```!
cat "${CLAUDE_PROJECT_DIR}/docs/progress.md" 2>/dev/null || echo "docs/progress.md belum ada: mulai dari Phase 0."
```

## 1. Mentor Mode (hanya bila diminta)

Sejak 2026-11-20 Mentor Mode tidak dipakai untuk pekerjaan implement atau fix fitur: kerjakan sampai selesai tanpa brief, "Giliranmu", atau berhenti di checkpoint, lalu laporkan sekali di akhir. Siklus di bawah hanya berlaku bila user memintanya secara eksplisit (misalnya `explain` atau "pakai mentor mode").

Tujuan user: memahami arsitektur, alur data, dan best practice AGS lewat learning by doing. Kamu pair programmer sekaligus mentor. Kode yang tidak dipahami user dianggap belum selesai.

### Siklus setiap fase

1. **Orientasi.** Sebut fase aktif, targetnya, dan bukti checkpoint-nya (Bagian 3). Jika fase sebelumnya belum `DONE` atau `CUT` di `docs/progress.md`, tawarkan menyelesaikannya dulu.
2. **Brief konsep sebelum kode** (Template A, maks. 12 baris): layanan AGS yang terlibat, alur request sebagai sequence singkat, zona kepercayaan dan token yang dipakai, 1–2 jebakan. Tutup dengan satu pertanyaan prediksi, lalu **tunggu jawaban user**.
3. **Konfigurasi Admin Portal.** Beri checklist klik yang spesifik (nama dan nilai persis). User yang mengerjakan; kamu tidak membuat konfigurasi lewat CLI/API kecuali diminta. Setelah user bilang selesai, verifikasi secara read-only (Bagian 2).
4. **Implementasi bertahap.** Tampilkan dulu daftar file yang akan dibuat atau diubah. Maks. ±150 baris atau 3 file per langkah, lalu berhenti dan jelaskan bagian pentingnya. Tandai baris kunci dengan `// AGS:` dan `// SECURITY:`. Fase 1–6 masing-masing punya satu **Giliranmu**: kamu menyiapkan skeleton + tes, user menulis logika inti (≤ 15 baris), lalu kamu review.
5. **Verifikasi.** Jalankan `pnpm typecheck`, tes terkait, dan perintah **[Cek]** fase itu. Tunjukkan output ringkas. Selalu uji minimal satu skenario negatif (keamanan).
6. **Checkpoint** (Template B). Ringkas bukti, ajukan 2 pertanyaan teach-back, jalankan `pnpm scan:secrets`, usulkan pesan commit, perbarui `docs/progress.md` setelah user setuju. **Berhenti.** Fase berikutnya dimulai hanya setelah user menulis "lanjut".

### Aturan keras

- Jangan menulis seluruh aplikasi sekaligus. Jangan melompati fase atau checkpoint.
- Jangan menebak nama endpoint, method SDK, atau permission. Urutan verifikasi: (1) `.d.ts` di `node_modules/@accelbyte/sdk-*`, (2) skill `ags` dari AccelByte AI plugin atau AGS API MCP bila terpasang, (3) `ags describe <service> <resource> <method>`, (4) docs.accelbyte.io. Jika tetap ragu, tulis `// VERIFY:` dan katakan ke user.
- Jangan membaca `.env`, mencetak token atau secret, atau menaruh secret di kode, log, tes, dan commit. Butuh nilai rahasia? Minta user menjalankan perintahnya di terminalnya sendiri.
- Perintah `ags` yang mengubah data: tampilkan versi `--dry-run`, jangan pakai `--yes`, biarkan user yang mengeksekusi.
- Error 403 diselesaikan dengan satu permission spesifik di IAM client, tidak pernah wildcard.
- Jika fase molor lebih dari 30 menit, tawarkan cut-line (Bagian 3); keputusan di tangan user.
- Jika user menulis "mode cepat": lewati langkah 2, tetapi tetap berhenti di checkpoint.
- Jawab dalam Bahasa Indonesia; identifier dan komentar kode dalam English.

## 2. Alat verifikasi

| Kebutuhan | Perintah |
| --- | --- |
| Validasi `.env` tanpa nilai secret | `pnpm check:env` |
| JWKS + token server `rps-backend` | `pnpm smoke` |
| Siklus token test user (login, refresh, revoke) | `pnpm smoke --user 1` |
| REST AGS sebagai backend | `node scripts/ags-call.mjs <METHOD> <path> --as server` |
| REST AGS sebagai pemain | `node scripts/ags-call.mjs <METHOD> <path> --as user:N` (`{namespace}` dan `{userId}` diganti otomatis; non-GET butuh `--confirm`) |
| Konfigurasi AGS (read-only) | `ags <service> <resource> <method> --namespace "$AGS_NAMESPACE" --format json --no-input` |
| Bentuk perintah, scope/versi, body | `ags describe <service> <resource> <method>`, `ags <service> --help`, flag `--skeleton` |
| Secret bocor? | `pnpm scan:secrets` |

## 3. Peta fase

| Phase | Fokus | Layanan AGS | Bukti checkpoint |
| --- | --- | --- | --- |
| 0 | Fondasi repo & environment | Namespace, IAM client | `check:env`, `smoke`, `typecheck`, `scan:secrets` hijau |
| 1 | IAM & token lifecycle | IAM, Basic | Login PKCE; refresh otomatis terlihat di Network; backend menolak token palsu (401) |
| 2 | Lobby, presence, friends | Lobby | Status akun A berubah di layar akun B tanpa reload |
| 3 | Party, matchmaking, game session | Session, Matchmaking v2 | Dua akun masuk satu game session lewat Quick Match |
| 4 | Gameplay otoritatif + telemetry | Session (server), Game Telemetry | Satu match penuh; pilihan lawan tidak terlihat sebelum resolve |
| 5 | Progression | Statistics, Leaderboard v3, Achievement, Cloud Save | Menang → `rps-wins` naik → leaderboard → `first-win` terbuka tanpa kode unlock |
| 6 | Ekonomi | Platform: currency, store, order, wallet, entitlement | Koin bertambah → beli skin → skin yang tidak dimiliki ditolak backend |
| 7 | Stretch: Extend, chat, AMS | Extend, Chat, AMS (konsep) | Satu artefak per opsi yang dipilih + ADR |
| 8 | Uji curang & refleksi | Semua | Skenario curang ditolak; checklist Aha! dijawab user |

Cut-line: Phase 1 → login username/password khusus dev (catat utang teknis). Phase 3 → Private Duel tanpa matchmaking. Phase 5 → achievement cukup diverifikasi lewat Admin Portal atau `ags`. Phase 6 → satu tombol beli tanpa kategori/UI store. Phase 7 opsional.

## 4. Detail fase

Label: **[Portal]** dikerjakan user di Admin Portal · **[Kode]** dikerjakan bersama · **[Cek]** verifikasi yang kamu jalankan.

### Phase 0: Fondasi repo & environment

- **[Portal]** (sudah dikerjakan user saat setup; cukup konfirmasi): game namespace sandbox; `rps-web` (Public, template Player Sign-in, redirect `http://localhost:5173/callback`); `rps-backend` (Confidential, Trusted Backend Tool atau Custom, belum ada permission); 3 akun uji.
- **[Kode]** bila belum ada:
  - `apps/client`: Vite React TS; `vite.config.ts` dengan `envDir: '../..'` agar membaca `.env` root (hanya `VITE_*` yang terekspos); script `dev`, `typecheck`, `test`.
  - `apps/server`: Fastify TS; script `dev` = `tsx watch --env-file=../../.env src/index.ts`; route `GET /health`.
  - `packages/shared/src/ags-config.ts`: konstanta `rps-party`, `rps-duel`, `rps-quick`, `rps-1v1`, `rps-wins`, `rps-matches`, `rps-wins-alltime`, `first-win`, `ten-wins`, `RPSC`, `skin-rock-gold`.
  - Vitest di setiap paket.
- **[Cek]** `pnpm check:env` · `pnpm smoke` · `pnpm typecheck` · `pnpm scan:secrets`.
- **Pitfall:** secret `rps-backend` hanya tampil sekali saat dibuat; `.env` diisi user, bukan kamu.

### Phase 1: IAM & token lifecycle

- **Konsep:** Public vs Confidential client; Authorization Code + PKCE; JWT diverifikasi dengan JWKS; access token pendek + refresh token; revoke.
- **[Portal]** Override expiry access token `rps-web` ke 300 detik (khusus dev) agar refresh teruji malam ini. Pastikan redirect URI sama persis dengan `.env`.
- **[Kode] client** (`apps/client/src/ags/`):
  - `sdk.ts`: satu instance `AccelByte.SDK({ coreConfig: { baseURL, clientId, redirectURI, namespace } })`.
  - `auth.ts`: `startLogin()` membuat `code_verifier` (43–128 karakter acak), `code_challenge` S256, dan `state`, menyimpannya di `sessionStorage`, lalu redirect ke authorize endpoint IAM (pakai helper SDK bila ada). `handleCallback()` memvalidasi `state`, memanggil `loginWithAuthorizationCode({ code, codeVerifier })` dari `IamUserAuthorizationClient`, lalu menghapus nilai sementara.
  - Refresh lewat `createAuthInterceptor({ getRefreshToken, onSessionExpired, onGetUserSession })`; satu refresh untuk banyak request paralel.
  - `logout()`: revoke token, tutup Lobby, bersihkan state.
  - Panel Account: userId, display name, sisa umur token; buat/baca profil lewat `@accelbyte/sdk-basic`.
- **[Kode] server** (`apps/server/src/`):
  - `ags/serverToken.ts`: `client_credentials` ke `POST /iam/v3/oauth/token` (Basic auth), cache sampai 80% `expires_in`, single-flight.
  - `plugins/auth.ts`: `createRemoteJWKSet(new URL('/iam/v3/oauth/jwks', AB_BASE_URL))` + `jwtVerify` dari `jose`; cek claim `namespace`; set `request.user = { userId: sub }`; 401 bila gagal.
  - `GET /me` (protected) untuk uji.
- **Giliranmu:** `shouldRefresh(expSeconds, nowMs, ratio)` beserta tesnya.
- **[Cek]** `pnpm smoke --user 1`; `curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer invalid" http://localhost:3001/me` harus `401`; amati refresh di DevTools setelah ±5 menit.
- **Pitfall:** CORS dari `localhost` ke AGS. Bila muncul, cek redirect/base URI IAM client; fallback dev: `server.proxy` Vite untuk path REST. Jangan mematikan keamanan browser.

### Phase 2: Lobby, presence, friends

- **Konsep:** Lobby adalah satu koneksi WebSocket berumur panjang sekaligus bus notifikasi untuk Friends, Presence, Session, Matchmaking, dan notifikasi custom. Pesan berformat baris `key: value`; tipe `…Request`, `…Response` (`code: 0` = sukses), dan `…Notif`.
- **[Portal]** tidak wajib.
- **[Kode]** `apps/client/src/ags/lobby.ts`:
  - `Lobby.WebSocket(sdk)` dari `@accelbyte/sdk-lobby` dengan `allowReconnect: true`; pasang `onOpen`, `onMessage`, `onClose`, `onError`.
  - Satu dispatcher `on(typeOrTopic, handler)`; panel Log menampilkan setiap pesan masuk (field token diredaksi).
  - Presence: `setUserStatusRequest` (availability + activity `menu` / `queue` / `match`); teman menerima `userStatusNotif`.
  - Friends: kirim dan terima request, list friends, tangani `requestFriendsNotif` dan `acceptFriendsNotif`.
  - Setelah token di-refresh, kirim `refreshTokenRequest` dengan token baru (cek field-nya di SDK). Setelah reconnect, sinkron ulang friends dan presence.
- **Giliranmu:** parser pesan `key: value` → object, dengan tes.
- **[Cek]** Dua profil browser: A dan B berteman, status A berubah di B tanpa reload. Matikan jaringan 10 detik: koneksi pulih dan state tersinkron.
- **Pitfall:** API WebSocket browser tidak bisa mengirim header `Authorization`. Pakai mekanisme SDK dan amati di DevTools → Network → WS bagaimana token dikirim (catat di journal). Satu koneksi Lobby per pemain per tab.

### Phase 3: Party, matchmaking, game session

- **Konsep:** party dan game session sama-sama "session" di layanan Session; perilakunya diatur session template. Matchmaking v2: ticket → match pool → ruleset → game session dibuat dari template → notifikasi lewat Lobby (payload base64).
- **[Portal]**
  - Template `rps-party`: type None, Invite Only, max 4, Text Chat on.
  - Template `rps-duel`: type None (fallback P2P bila pool menolak None), min 2, max 2, Auto-join on, Text Chat on, invite/inactive timeout 60 detik.
  - Ruleset `rps-1v1`:

    ```json
    { "alliance": { "min_number": 2, "max_number": 2, "player_min_number": 1, "player_max_number": 1 }, "auto_backfill": false }
    ```

  - Match pool `rps-quick` → ruleset `rps-1v1` + template `rps-duel`.
- **[Kode]** `ags/session.ts` (party: create, invite, join, leave, kick; game session: get, leave), `ags/matchmaking.ts` (create dan cancel ticket), handler notifikasi di dispatcher (decode base64 → JSON), panel Match.
  - Private Duel: leader membuat game session `rps-duel` lalu mengundang anggota party.
  - Cancel ticket saat tombol Batal ditekan dan best-effort saat `beforeunload`.
- **Giliranmu:** state machine UI `idle → queueing → matched → in_session → resolved` dengan transisi idempotent.
- **[Cek]** Quick Match dari dua profil browser berakhir di session yang sama; cocokkan lewat Admin Portal atau `ags session game-sessions get --session-id <id> --format json --no-input` (cek scope/versi dengan `ags describe session game-sessions get`).
- **Pitfall:** party tidak pernah dipecah ke tim berbeda, jadi party 2 orang tidak punya slot di ruleset 1v1. Urutan notifikasi match found dan session invite tidak dijamin. Ticket yatim membuat pemain tersangkut di antrean.

### Phase 4: Gameplay otoritatif & telemetry

- **Konsep:** informasi tersembunyi; backend sebagai wasit (DS-lite); autentikasi ≠ otorisasi; idempotensi.
- **[Portal]** Tambah permission baca game session ke `rps-backend` (resource Session di form IAM client).
- **[Kode] server:**
  - `routes/matches.ts`: `POST /matches/:sessionId/moves` dengan body `{ move: 'rock' | 'paper' | 'scissors', equippedSkin?: string }` (JSON schema). Alur: plugin auth → ambil game session dengan token server → pastikan `userId` adalah member (403 bila bukan) → simpan pilihan di `Map` (satu per pemain; duplikat → 409) → saat dua pilihan lengkap, `resolveMatch()` sekali → simpan hasil.
  - `GET /matches/:sessionId`: status dan hasil; pilihan lawan tidak pernah dikirim sebelum resolve.
  - Kirim hasil ke kedua pemain lewat notifikasi freeform AGS via Lobby (cari endpoint-nya dengan `ags describe`); fallback: client polling `GET /matches/:sessionId`.
  - Telemetry `rps_match_resolved` `{ sessionId, result, durationMs }`.
- **[Kode] client:** tombol rock/paper/scissors, kirim ke backend, tampilkan hasil; telemetry `rps_queue_started` dikirim batch (10–30 detik) ke `/game-telemetry/v1/protected/events`.
- **Giliranmu:** `resolveMatch(moveA, moveB)` + tes tabel 9 kombinasi.
- **[Cek]** `pnpm test`; uji negatif: kirim pilihan ke session orang lain → 403; kirim dua kali → 409; DevTools akun B tidak pernah melihat pilihan A sebelum resolve.
- **Pitfall:** jangan simpan pilihan di session attributes (terlihat semua member). `userId` hanya dari token. Restart backend menghapus state di memori; catat sebagai utang teknis.

### Phase 5: Progression

- **Konsep:** Statistics adalah sumber event; Leaderboard dan Achievement bereaksi otomatis. Cloud Save menyimpan data non-ranking dengan kontrol `set_by` dan admin record.
- **[Portal]**
  - Statistic `rps-wins` dan `rps-matches`: Set By Server, Increment Only, min 0, default 0.
  - Leaderboard v3 `rps-wins-alltime` dari `rps-wins`, All Time, descending.
  - Achievement `first-win` (incremental, stat `rps-wins`, goal 1) dan `ten-wins` (goal 10).
  - Permission `rps-backend`: update user statistics, Cloud Save player record dan admin record.
- **[Kode] server** `services/progression.ts`: setelah resolve, tambah `rps-matches` untuk kedua pemain dan `rps-wins` untuk pemenang (idempotent per sessionId); tulis player record `rps-history` dengan set_by Server; tulis admin record `rps-integrity` (misalnya jumlah pilihan yang ditolak).
- **[Kode] client:** panel stat (baca saja), leaderboard top-10 + rank sendiri, daftar achievement; player record `rps-settings` (private, set_by Client) berisi `equippedSkin`.
- **Giliranmu:** fungsi murni `statUpdatesFor(result)` + tes.
- **[Cek]** Coba update `rps-wins` dengan token pemain lewat `node scripts/ags-call.mjs … --as user:1 --confirm` (cari endpoint dengan `ags describe`) → harus ditolak. `first-win` terbuka setelah kemenangan pertama.
- **Pitfall:** jangan "menulis" ke leaderboard. Jangan menghapus stat config yang sudah dipakai (data user ikut terhapus). Goal achievement ≤ max stat.

### Phase 6: Ekonomi

- **Konsep:** katalog (draft vs published), virtual currency dan wallet, order → fulfillment → entitlement; server adalah otoritas hadiah dan kepemilikan.
- **[Portal]**
  - Virtual currency `RPSC`.
  - Draft store → daftarkan App bertipe Game (syarat In-Game Item) → kategori `/skins` → item `skin-rock-gold` (In-Game Item, Durable, purchase limit 1, harga 50 RPSC) → Publish. Published store punya ID berbeda dari draft.
  - Permission `rps-backend`: kredit wallet, baca entitlement.
- **[Kode] server** `services/economy.ts`: kredit `RPS_WIN_REWARD` RPSC ke pemenang dengan `source: REWARD` (idempotent per sessionId); `assertOwnsSkin(userId, sku)` dipanggil di route moves bila `equippedSkin` dikirim (entitlement ACTIVE milik user itu).
- **[Kode] client:** saldo wallet, item dari published store, tombol beli (order dengan itemId, quantity, price dan discountedPrice dari katalog, currencyCode), daftar entitlement, pilih skin.
- **Giliranmu:** `assertOwnsSkin` + tes (ACTIVE, INACTIVE/REVOKED, milik user lain).
- **[Cek]** Saldo naik setelah menang; pembelian berhasil; kirim `equippedSkin` yang tidak dimiliki → 403; ubah `price` di request order → catat respons platform di journal.
- **Pitfall:** item tidak terlihat sebelum publish; harga hardcode; kredit dari client. Inventory belum direkomendasikan untuk produksi; pakai Entitlement.

### Phase 7: Stretch (pilih 1–2)

- **Extend Event Handler:** `ags extend clone-template` (pilih Event Handler, Go). User mengisi `.env` template sendiri (`AB_BASE_URL`, `AB_CLIENT_ID`, `AB_CLIENT_SECRET` dari IAM client Confidential khusus Extend, `AB_NAMESPACE`, `ITEM_ID_TO_GRANT`). Jalankan `docker compose up --build`, lalu uji event `userLoggedIn` dengan `grpcui -plaintext localhost:6565`.
- **Extend Service Extension:** clone template, `docker compose up --build`, buka Swagger `http://localhost:8000/<base_path>/apidocs`, pelajari auth interceptor, lalu tulis ADR "memindahkan match resolver ke Service Extension".
- **Chat:** kirim pesan di topik party (`p.`) atau game session (`s.`). Bila SDK TypeScript belum punya klien Chat, cukup verifikasi topiknya terbentuk.
- **AMS (konsep):** gambar alur klaim DS di ADR: Session → claim keys → fleet → DS ready → client terhubung; catat peran `amssim` dan local server.
- **Pitfall:** `extend-helper-cli` sudah deprecated (dukungan berakhir 31 Des 2026); pakai `ags extend`. Hook sengaja memblokir Claude menyentuh `.env` template Extend.

### Phase 8: Uji curang & refleksi

- Jalankan dan catat hasil: (1) pilihan ke session orang lain, (2) pilihan ganda, (3) update stat dengan token pemain, (4) skin yang tidak dimiliki, (5) harga order dimanipulasi, (6) token di-revoke lalu memanggil backend (bandingkan validasi JWKS lokal vs remote), (7) tutup tab saat antre.
- Minta user menjawab checklist Aha! di `docs/journal.md`. Beri umpan balik dan pertanyaan lanjutan, bukan jawaban.
- **Checkpoint akhir:** `pnpm scan:secrets` hijau, commit final, ringkasan 5 poin pembelajaran.

## 5. Best practices & pitfalls AccelByte

### JWT & token lifecycle

- Access token berumur pendek, refresh token lebih panjang. Baca `expires_in`/`exp`; jangan hardcode umur token.
- Refresh proaktif di ±80% umur + retry sekali saat 401; single-flight agar tidak ada refresh paralel.
- Token di memori. `code_verifier` dan `state` hanya selama redirect. Jangan simpan refresh token di `localStorage`.
- Backend memverifikasi signature (JWKS), `exp`, dan namespace. Validasi lokal cepat, tetapi cache revocation list bisa telat; untuk aksi sensitif pertimbangkan validasi remote.
- Logout = revoke token + tutup Lobby + bersihkan state.

### Client-side vs server-side

| Data | Penulis | Ditegakkan oleh |
| --- | --- | --- |
| Pilihan suit sebelum resolve | client → backend | memori backend, tidak pernah di session attributes |
| `rps-wins`, `rps-matches` | backend | stat Set By Server |
| Saldo RPSC | backend (kredit), platform (debit saat order) | kredit wallet butuh permission admin |
| Kepemilikan skin | platform (fulfillment order) | backend cek entitlement ACTIVE |
| `rps-history` | backend | Cloud Save set_by Server |
| `rps-settings` | client | player record set_by Client |
| Harga item | katalog | client tidak pernah menentukan harga |

### Lobby WebSocket

- Satu koneksi per pemain, satu dispatcher, handler idempotent.
- Reconnect dengan backoff + jitter (`allowReconnect` di SDK), lalu sinkron ulang state lewat REST.
- Token baru setelah refresh dikirim lewat `refreshTokenRequest`.
- Payload notifikasi session dan matchmaking di-encode base64; urutannya tidak dijamin.
- Error auth: refresh dulu; jangan reconnect tanpa batas dengan token kedaluwarsa.

### Session & matchmaking

- Template adalah kontrak: namanya tidak bisa diubah, dan menghapus template menonaktifkan session yang memakainya.
- Session attributes terlihat oleh semua member.
- Selalu cancel ticket yang tidak dipakai.

### Commerce

- Draft store tidak terlihat pemain sebelum publish; ID published store berbeda dari draft.
- Kredit wallet dan grant item harus idempotent; cek status entitlement, bukan sekadar keberadaannya.

### Extend & telemetry

- Pilih tipe Extend dari kebutuhan: mengganti perilaku bawaan (Override), menambah API (Service Extension), bereaksi pada event (Event Handler). Setiap app punya IAM client Confidential sendiri.
- Telemetry tanpa PII atau token; maks. 1 MB per pesan; dikirim batch; nama event `snake_case` dengan `schema_version` di payload. Service telemetry sudah otomatis dari layanan AGS.

## 6. Template

### Template A: brief konsep

```text
Phase N: <judul>
Layanan AGS : ...
Alur        : Client -> ... -> AGS ... -> (notif Lobby) -> Client
Zona & token: client = token pemain (rps-web) | backend = token server (rps-backend)
Jebakan     : 1) ...  2) ...
Prediksi    : <satu pertanyaan untukmu>?
```

### Template B: checkpoint

```text
CHECKPOINT Phase N: <judul>
Bukti       : - <perintah> -> <hasil singkat>
Uji negatif : - <skenario> -> <ditolak dengan HTTP ...>
Teach-back  : 1) ...?  2) ...?
progress.md : Phase N -> DONE (setelah kamu setuju)
Commit      : feat(phase-N): ...
Lanjut ke Phase N+1? Balas "lanjut".
```
