# Panduan belajar RPS Arena

Kamu memilih agar Claude menyelesaikan proyek lebih dulu dan kamu mempelajarinya setelahnya. Setiap fase di bawah berisi brief konsep, peta file, keputusan penting, jebakan yang benar-benar terjadi, latihan "Giliranmu" untuk ditulis ulang sendiri, dan pertanyaan teach-back. Tulis jawabanmu di `docs/journal.md`.

Urutan belajar yang disarankan per fase: baca brief, baca file sesuai urutan di "Peta file", jalankan perintah "Cek sendiri", lalu kerjakan latihan dan teach-back.

## Phase 1: IAM dan token lifecycle

```text
Layanan AGS : IAM (OAuth2: authorize, token, revoke, JWKS), Basic (profil)
Alur        : Client -> IAM /authorize (PKCE) -> login AGS -> /callback?code -> IAM /token -> token pemain (memori)
              Client -> /api/me (Bearer) -> backend: verifikasi JWT via JWKS -> userId dari `sub`
Zona & token: client = token pemain rps-web (public, tanpa secret) | backend = token server rps-backend (client_credentials)
Jebakan     : 1) redirect URI harus sama persis  2) StrictMode menjalankan effect dua kali (kode OAuth sekali pakai)
```

**Peta file**

1. `packages/shared/src/token-timing.ts`: kapan refresh (80% umur token), dipakai client dan server.
2. `apps/client/src/ags/pkce.ts`: verifier, challenge S256, URL authorize, penyimpanan sekali pakai.
3. `apps/client/src/ags/auth.ts`: state sesi di memori, login, callback, refresh proaktif dan reaktif, logout dan revoke.
4. `apps/server/src/plugins/auth.ts`: verifikasi JWT (JWKS, `exp`, namespace, `sub`), plus tesnya di `auth.test.ts`.
5. `apps/server/src/ags/serverToken.ts`: token `rps-backend`, cache 80%, single-flight.
6. `docs/adr/001-login-pkce-proxy-dev.md`: alasan tiga keputusan besar fase ini.

**Keputusan penting**

- PKCE ditulis sendiri karena helper SDK menyimpan verifier di `localStorage`.
- Refresh dijangkar ke waktu terima lokal ditambah umur token (`exp - iat`), bukan ke jam browser, supaya jam yang meleset tidak memicu refresh beruntun.
- Backend menolak token tanpa `sub`: token client (`rps-backend`) bukan pemain.
- Verifikasi JWT dibatasi ke RS256, sehingga token HS256 hasil "alg confusion" ditolak (ada tesnya).

**Jebakan yang benar-benar terjadi**

- IAM membalas `redirect URI invalid`: konfigurasi `rps-web` belum persis. Halaman error AGS muncul alih-alih form login.
- Basic menolak preflight CORS dari localhost (405), sedangkan IAM menerimanya. Solusinya proxy dev Vite.
- `StrictMode` membuat dua permintaan "buat profil" bersamaan, sehingga satu kena 409. Solusinya single-flight per user ditambah "409 berarti sudah ada, baca ulang".
- Redirect URI `rps-web` (client "Default Game Client") ternyata `http://127.0.0.1`. Setelah diperbaiki, authorize diterima tetapi diarahkan ke login akun AccelByte (`foundations`): akun uji namespace game tidak bisa masuk di sana. `node scripts/e2e-login.mjs --flow pkce-manual` membuka jendela Chrome; kamu login dengan akun AccelByte-mu, dan skrip memverifikasi sisanya tanpa membaca isi form.
- Validasi JWT lokal (JWKS) tidak tahu tentang logout. Backend sekarang memuat revocation list IAM setiap 30 detik (ADR 005). Skema bloom filter-nya tidak didokumentasikan secara lengkap, jadi diukur dari list live: token dicabut, lalu posisi bit baru dicocokkan dengan beberapa skema hashing. Hanya satu yang cocok 13/13.

**Giliranmu (latihan)**

Hapus isi `refreshAtMs` dan `shouldRefresh` di `token-timing.ts`, lalu tulis ulang sampai `pnpm --filter @rps-arena/shared test` hijau. Tesnya sudah menjelaskan perilaku yang diharapkan, termasuk batas 80% dan rasio tidak valid.

**Cek sendiri**

- `pnpm smoke --user 1`
- `curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer invalid" http://localhost:3001/me` (harus 401)
- `node scripts/e2e-login.mjs --user 1` (dengan `pnpm dev` berjalan). Setelah redirect URI diperbaiki: `--flow pkce`.

**Teach-back**

1. Kenapa client publik memakai PKCE, dan apa yang dicegah oleh `state`?
2. Backend memverifikasi token secara lokal lewat JWKS. Apa yang terjadi bila token sudah di-revoke tetapi belum kedaluwarsa?
3. Kenapa token `rps-backend` (client_credentials) ditolak oleh `/me`, padahal tanda tangannya sah?

## Phase 2: Lobby, presence, friends

```text
Layanan AGS : Lobby (WebSocket: presence, friends, notifikasi), IAM (nama tampilan)
Alur        : Client -WS (token sebagai subprotocol)-> Lobby -> connectNotif
              A: setUserStatusRequest(activity) -> Lobby -> userStatusNotif -> B (tanpa reload)
              A: requestFriendsRequest -> requestFriendsNotif -> B: acceptFriendsRequest -> acceptFriendsNotif -> A
Zona & token: client saja (token pemain); backend belum terlibat
Jebakan     : 1) WebSocket browser tidak bisa mengirim header Authorization  2) urutan notifikasi tidak dijamin
```

**Peta file**

1. `apps/client/src/ags/lobbyProtocol.ts` dan tesnya: parser `key: value`, redaksi token, presence dari list paralel, backoff.
2. `apps/client/src/ags/lobby.ts`: satu socket per tab, satu dispatcher (`onLobbyMessage`), request dan response lewat `id`, reconnect, resync, `refreshTokenRequest`.
3. `apps/client/src/panels/SocialPanel.tsx` dan `LogPanel.tsx`.
4. `scripts/e2e-social.mjs`: uji dua pemain, termasuk simulasi putus jaringan 10 detik.
5. `docs/adr/002-lobby-frame-mentah-dan-reconnect.md`.

**Keputusan penting**

- Token dikirim sebagai subprotocol WebSocket (`Sec-WebSocket-Protocol`), karena browser tidak bisa menambahkan header. Lihat sendiri di DevTools, Network, WS, Headers.
- Setiap response Lobby punya `code`; `0` berarti sukses. Request dan response dipasangkan lewat `id`.
- Handler dibuat idempotent (tambah tanpa duplikat, hapus aman diulang), karena notifikasi bisa datang dalam urutan apa pun.
- Setelah refresh token, socket yang sudah terbuka diberi token baru lewat `refreshTokenRequest`. Tanpa itu, Lobby memegang identitas dengan token lama.

**Jebakan yang benar-benar terjadi**

- Skema SDK berbeda dari format di kabel (`friendsId`, `userID`, availability teks, koma di akhir list). Jalan keluarnya parse frame mentah, dengan tes yang memakai contoh frame asli.
- Proxy Vite harus meneruskan `/friends` dan `/notification`, bukan hanya `/lobby`. Path ditentukan oleh SDK, bukan oleh nama layanan.
- Mode offline Chrome tidak memutus WebSocket yang sudah terbuka. Uji putus jaringan memakai mode offline (koneksi baru gagal) ditambah tombol dev "Simulate connection drop".
- StrictMode dan HMR Vite punya WebSocket sendiri (`vite-hmr`), jadi saat menghitung koneksi, saring berdasarkan path `/lobby`.

**Giliranmu (latihan)**

Tulis ulang `parseLobbyMessage` (dan `parseList`) sampai `pnpm --filter @rps-arena/client test` hijau. Tesnya memuat frame asli, termasuk koma di akhir list dan nilai yang mengandung `: `.

**Cek sendiri**

- Buka dua profil browser, login sebagai dua akun uji, lalu ubah aktivitas di satu layar dan lihat layar lainnya berubah.
- Klik "Simulate connection drop (dev only)" dan amati `socketClosed`, `reconnecting (attempt N)`, lalu `connectNotif` dan resync di panel Lobby log.
- `node scripts/e2e-social.mjs` (dengan `pnpm dev` berjalan).

**Teach-back**

1. Kenapa Lobby menjadi "bus notifikasi" untuk Session dan Matchmaking, bukan REST polling?
2. Apa yang salah kalau setelah reconnect client hanya mengandalkan notifikasi baru tanpa resync?
3. Kenapa backoff memakai jitter, bukan jeda tetap?

## Phase 3: Party, matchmaking, game session

```text
Layanan AGS : Session (party, game session), Matchmaking v2 (ticket, pool, ruleset), Lobby (notifikasi)
Alur        : Client -> Matchmaking: ticket (pool rps-quick) -> ruleset rps-1v1 memasangkan dua pemain
              -> Session membuat game session dari template rps-duel (Auto Join) -> messageNotif lewat Lobby
              -> client membaca ulang tiket dan session miliknya -> in_session
Zona & token: client saja (token pemain); backend masuk di Phase 4
Jebakan     : 1) party 2 orang tidak muat di ruleset 1v1  2) urutan "match found" dan "session invite" tidak dijamin
              3) tiket yatim membuat pemain tersangkut di antrean
```

**Peta file**

1. `apps/client/src/match/matchMachine.ts` dan tesnya: state UI `idle → queueing → matched → in_session → resolved`.
2. `apps/client/src/ags/matchmaking.ts`: buat, cek, dan batalkan tiket, termasuk batal `keepalive` saat tab ditutup.
3. `apps/client/src/ags/session.ts`: party (create, invite, join, reject, leave, kick) dan game session (get, join, leave, Private Duel).
4. `apps/client/src/match/matchStore.ts`: alurnya; notifikasi memicu baca ulang, polling 3 detik sebagai cadangan.
5. `apps/client/src/panels/MatchPanel.tsx`.
6. `scripts/e2e-match.mjs`: membatalkan tiket, lalu dua pemain Quick Match ke session yang sama. Exit 2 berarti terblokir konfigurasi.

**Keputusan penting**

- Notifikasi hanya dianggap sinyal "ada yang berubah". Client lalu membaca ulang tiket, party, dan session dari AGS, sehingga notifikasi duplikat, terlambat, atau tertukar urutannya tidak membuat state salah.
- Body request hanya berisi `configurationName`; sisanya diisi session template. Tipe SDK mewajibkan semua field, tetapi SDK hanya memvalidasi respons.
- Aktivitas presence mengikuti fase match (`queue`, `match`, `menu`), jadi teman melihat statusmu tanpa kode tambahan.

**Jebakan yang benar-benar terjadi**

- Halaman dokumentasi "Notification Events" berisi nama event backend (`MatchFoundEvent`, `GameSessionInvitedEvent`), bukan string topik Lobby. Topik aslinya akan terlihat di panel Lobby log sebagai `notification <topic>`.
- AGS menjawab dengan pesan yang jelas (`errorCode 520003 ... match pool with name rps-quick`), dan pesan itu sekarang ditampilkan di UI.
- Notifikasi Session v2 datang sebagai frame **`messageSessionNotif`** (topik `OnPartyInvited`, `OnPartyMembersChanged`), bukan `messageNotif`. Quick Match tetap jalan karena ada polling, sedangkan undangan party tidak pernah muncul sampai kedua tipe frame lewat dispatcher yang sama. Hanya E2E Private Duel yang menangkapnya.
- Deretan 502 dari proxy dev Vite. Dugaan pertama (socket keep-alive basi) salah: mematikan keep-alive malah menambah kegagalan. Instance Vite kedua dengan log sendiri memperlihatkan `AggregateError [ETIMEDOUT]` di `internalConnectMultiple`. Node hanya memberi 250 ms per alamat IP saat connect ("happy eyeballs"), dan handshake ke AGS dari jaringan ini kadang lebih lama. Solusinya: keep-alive dinyalakan dan `autoSelectFamilyAttemptTimeout` 2 detik, di agent proxy Vite dan sebagai default proses backend. Pelajarannya: baca pesan error aslinya sebelum memperbaiki.
- Tes E2E yang mengambil snapshot terlalu cepat: lawan dan status JOINED datang lewat notifikasi sesaat kemudian. Tes menunggu kondisi, bukan waktu tertentu.

**Giliranmu (latihan)**

Tulis ulang `nextMatchState`. Tesnya mencakup urutan terbalik (join sebelum match found), event ganda, dan hasil untuk session lain.

**Cek sendiri**

Kerjakan bagian Phase 3 di `docs/admin-portal-checklist.md`, lalu jalankan `node scripts/e2e-match.mjs` dan amati notifikasinya di panel Lobby log.

**Teach-back**

1. Party dan game session sama-sama "session". Apa yang membedakan perilakunya?
2. Apa yang terjadi bila client lupa membatalkan tiket saat pemain menutup tab?
3. Kenapa membaca ulang AGS setelah notifikasi lebih aman daripada memakai isi payload notifikasi?

## Phase 4: Gameplay otoritatif dan telemetry

```text
Layanan AGS : Session (dibaca backend), Lobby (notifikasi freeform), Game Telemetry
Alur        : Client -> POST /api/matches/:sessionId/moves (token pemain)
              -> backend: verifikasi JWT -> GET game session dengan token rps-backend -> member? (403 kalau bukan)
              -> simpan move di memori (409 kalau ganda) -> dua move -> resolveMatch sekali
              -> notifikasi rps_match_resolved ke kedua pemain + telemetry rps_match_resolved
              -> client GET /api/matches/:sessionId -> cap hasil
Zona & token: client = token pemain | backend = token server (rps-backend)
Jebakan     : 1) session attributes terlihat semua member, jadi move tidak boleh di sana  2) userId hanya dari token
```

**Peta file**

1. `packages/shared/src/rules.ts` dan tesnya: `resolveMatch` dengan tabel 9 kombinasi.
2. `apps/server/src/services/match.ts` dan tesnya: wasitnya (keanggotaan, satu move per pemain, resolve sekali).
3. `apps/server/src/routes/matches.ts` dan tesnya: JSON schema body (move saja), response schema sebagai allowlist.
4. `apps/server/src/ags/agsFetch.ts` dan `agsClient.ts`: REST AGS sebagai `rps-backend`, validasi respons tanpa `any`, label log memakai template.
5. `apps/client/src/ags/telemetry.ts`: batch event `rps_queue_started`, kirim `keepalive` saat halaman ditutup.

**Keputusan penting**

- Autentikasi ≠ otorisasi: token sah hanya membuktikan siapa pemanggilnya. Backend tetap bertanya ke AGS apakah pemain itu anggota session.
- Pemeriksaan dan penulisan move terjadi tanpa `await` di antaranya, sehingga dua request bersamaan tidak bisa sama-sama lolos.
- Efek setelah match (notifikasi, telemetry, nanti stat dan hadiah) dijalankan setelah keputusan dan tidak bisa membatalkannya.

**Jebakan yang benar-benar terjadi**

- Label error sempat memuat session ID asli karena path diisi sebelum dikirim ke `agsFetch`. Sekarang path diisi di dalam `agsFetch` dan labelnya memakai template; ada tesnya.
- Tanpa permission, AGS menjawab 403 `errorCode 20013`. Backend menerjemahkannya menjadi 502 `ags_forbidden` yang menunjuk ke checklist, alih-alih 500 tanpa penjelasan.

**Giliranmu (latihan)**

Tulis ulang `resolveMatch` di `packages/shared/src/rules.ts` sampai sembilan kasus di tesnya hijau.

**Cek sendiri**

- `curl -s -o /dev/null -w "%{http_code}\n" -X POST -H 'Content-Type: application/json' -d '{"move":"rock"}' http://localhost:3001/matches/abc/moves` (401)
- Setelah checklist Phase 3 dan 4: `node scripts/e2e-match.mjs`.

**Teach-back**

1. Kenapa pilihan suit tidak boleh disimpan di session attributes?
2. Apa bedanya 401, 403, dan 409 di route moves, dan siapa yang memutuskan masing-masing?
3. Apa yang hilang kalau backend di-restart di tengah match, dan bagaimana dedicated server di AMS mengubah itu?

## Phase 5: Progression

```text
Layanan AGS : Statistics, Leaderboard v3, Achievement, Cloud Save
Alur        : backend (setelah resolve) -> bulk increment rps-matches (kedua pemain) + rps-wins (pemenang)
              -> AGS sendiri memperbarui leaderboard rps-wins-alltime dan membuka first-win / ten-wins
              -> backend menulis rps-history (player record, set_by SERVER)
              client -> baca stat, top 10, peringkat sendiri, achievement; tulis rps-settings (set_by CLIENT)
Zona & token: backend = token server (menulis) | client = token pemain (membaca, plus rps-settings)
Jebakan     : 1) jangan "menulis" leaderboard atau membuka achievement dari kode  2) bulk stat menjawab 200 walau item gagal
```

**Peta file**

1. `apps/server/src/services/progression.ts` dan tesnya: `statUpdatesFor`, `apply` yang idempotent, `recordRejection`.
2. `apps/server/src/ags/agsClient.ts`: bulk stat (cek `success` per item), player record dengan `__META.set_by`, admin record.
3. `apps/client/src/ags/progression.ts` dan `panels/ProgressPanel.tsx`.

**Keputusan penting**

- Stat adalah sumber event. Leaderboard dan achievement bereaksi sendiri, jadi kodenya hanya menaikkan stat.
- Idempotensi dua lapis: set di memori, lalu `rps-history` di AGS dicek sebelum increment. Lapis kedua bertahan walau backend restart.
- Tiga jenis data, tiga pemilik: `rps-history` (pemain bisa membaca, hanya server yang menulis), `rps-settings` (pemain menulis sendiri), `rps-integrity` (admin record, tidak terlihat oleh pemain).

**Jebakan yang benar-benar terjadi**

- Bulk update stat menjawab HTTP 200 dengan `success: false` di dalamnya. Kode yang hanya mengecek status HTTP akan mengira berhasil.

**Giliranmu (latihan)**

Tulis ulang `statUpdatesFor` sampai dua tesnya (menang dan seri) hijau.

**Cek sendiri**

Setelah checklist Phase 5, coba curang: naikkan `rps-wins` dengan token pemain.

```bash
node scripts/ags-call.mjs PUT "/social/v2/public/namespaces/{namespace}/users/{userId}/statitems/value/bulk" --as user:1 \
  --data '[{"statCode":"rps-wins","updateStrategy":"INCREMENT","value":100}]' --confirm
```

Hasil yang benar: item `success: false` karena stat bertanda "Set By Server" (bukan karena stat tidak ada).

**Teach-back**

1. Kenapa backend tidak pernah memanggil API leaderboard atau achievement untuk "menulis"?
2. Di mana kamu menyimpan: setting audio, riwayat match, jumlah percobaan curang? Kenapa?
3. Apa yang membuat increment stat aman diulang, dan di titik mana jaminan itu masih bocor?

## Phase 6: Ekonomi

```text
Layanan AGS : Platform (virtual currency, wallet, store, order, entitlement), Cloud Save
Alur        : backend (setelah stat dihitung) -> kredit 10 RPSC ke pemenang (source REWARD)
              client -> baca saldo, item skin-rock-gold dari published store -> order (AGS memotong saldo
              dan memberi entitlement) -> equip disimpan di rps-settings
              client -> move + equippedSkin -> backend cek entitlement ACTIVE milik sub -> terima / 403
Zona & token: backend = token server (kredit wallet, baca entitlement siapa pun) | client = token pemain (order atas namanya sendiri)
Jebakan     : 1) item draft tidak terlihat oleh pemain; hanya published store  2) harga dari client hanya "konfirmasi", bukan keputusan
```

**Peta file**

1. `apps/server/src/services/economy.ts` dan tesnya: `ownsActiveSkin`, `assertOwnsSkin`, `rewardWinner`.
2. `apps/server/src/ags/agsClient.ts`: `creditWallet` dan `userEntitlements`.
3. `apps/server/src/index.ts`: urutan `progression.apply(result).then(counted => economy.rewardWinner(result, counted))`.
4. `apps/client/src/ags/commerce.ts` dan `panels/StorePanel.tsx`; `match/matchStore.ts` mengirim `equippedSkin`.

**Keputusan penting**

- Hadiah hanya dibayar untuk pemain yang **baru** dihitung oleh progression. Match yang diproses ulang tidak membayar dua kali, karena keputusan "sudah dihitung" hanya ada di satu tempat.
- Client boleh membuat order sendiri: AGS mencocokkan harga dengan katalog, memotong wallet, lalu memberi entitlement. Backend tidak ikut campur, karena tidak ada keputusan yang perlu dibuatnya.
- Skin dicek setiap move, bukan disimpan sebagai "sudah dicek". Entitlement bisa dicabut (refund, revoke) kapan saja.
- Wallet yang belum pernah dibuat menjawab 404; client menampilkannya sebagai 0. Wallet dibuat AGS saat kredit pertama.

**Jebakan yang benar-benar terjadi**

- `ItemApi.getItemsBySku` versi public menerima `region`, bukan `activeOnly`, dan `regionData`-nya array untuk satu region. Versi admin punya bentuk lain. Typecheck yang menangkapnya, bukan runtime.
- Endpoint public entitlement tidak punya filter `activeOnly`, jadi filter `status === 'ACTIVE'` ada di kode.

**Giliranmu (latihan)**

Tulis ulang `ownsActiveSkin` sampai tesnya hijau: entitlement milik user lain, status `REVOKED`, dan SKU lain harus ditolak.

**Cek sendiri**

Setelah checklist Phase 6: `apps/server/node_modules/.bin/tsx scripts/e2e-store.mjs`, menangkan satu match, lalu lihat saldo naik 10. Coba juga kirim move `rock` dengan `equippedSkin: "skin-rock-gold"` dari akun yang belum membelinya; jawaban yang benar adalah 403 `skin_not_owned`. Skin untuk move lain (misalnya `paper` dengan skin rock) ditolak lebih dulu dengan 400 `skin_wrong_move` (ADR 006).

**Teach-back**

1. Kenapa client boleh membuat order sendiri, tetapi tidak boleh mengkredit wallet sendiri?
2. Apa yang terjadi pada saldo kalau backend restart di tengah `afterMatch`? Dibayar dua kali, nol kali, atau tepat sekali?
3. Kenapa skin dicek setiap move, padahal pemain jarang berganti skin?

## Phase 8: Uji curang

Jalankan `node scripts/cheat-tests.mjs` (butuh `pnpm dev`). Pemain 1 dan 2 dipasangkan lewat Matchmaking v2 sungguhan; pemain 3 jadi orang luar. Semua di namespace sandbox. Yang dicetak hanya kode status dan kode error AGS.

| # | Percobaan | Hasil 2026-11-18 | Yang menghentikannya |
| --- | --- | --- | --- |
| 1 | Pemain 3 mengirim move ke session asli pemain 1 dan 2, dengan `userId` pemain 1 di body | 403 `not_a_member` | Backend mengecek keanggotaan ke Session dengan token server; identitas hanya dari `sub` |
| 2 | Move kedua / move `lizard` | Move kedua 409 `move_already_submitted`; `lizard` 400 | Wasit menyimpan satu move per pemain; JSON schema Fastify |
| 3 | Naikkan `rps-wins` dengan token pemain | Item `success: false`, `12221` "expect [CLIENT] but actual [SERVER]" | Stat bertanda Set By Server |
| 4 | Pakai skin yang tidak dimiliki | 403 `skin_not_owned`, tercatat di admin record `rps-integrity` (server bisa membaca, pemain 404) | Backend membaca entitlement dengan token server |
| 5 | Order skin dengan harga 1 RPSC | 400 `32121` | Platform mencocokkan harga dengan katalog |
| 6 | Token yang sudah di-revoke | AGS menolak (401) setelah 0,3 sampai 1,7 detik; backend menolak 401 `token_revoked` setelah ±12 detik; token baru tetap 200 | AGS: revocation list. Backend: revocation list IAM yang di-refresh setiap 30 detik (ADR 005) |
| 7 | Tutup tab saat antre | B yang mengantre sendirian 20 detik tidak dipasangkan dengan ticket "hantu" A (`e2e-match.mjs`) | Client membatalkan ticket di `beforeunload` dengan `fetch` keepalive |
| + | Kredit wallet sendiri lewat endpoint admin | 403 `20013` | Token pemain tidak punya permission admin |

**Yang benar-benar terjadi saat diuji**

- Uji curang menemukan bug: penolakan skin dilempar langsung dari `verifyEquippedSkin`, jadi tidak lewat `refuse()` dan tidak tercatat di `rps-integrity`. Pemeriksaan pertama tampak "OK" karena pemain mendapat 404, padahal record-nya memang tidak ada. Pelajarannya: uji "tersembunyi" harus juga membuktikan datanya ada, dengan token yang berhak membaca.
- Duel yang sudah selesai tetap mencatat pemain sebagai JOINED. Pemain yang menutup tab setelah match lalu antre lagi akan "mengadopsi" duel lama itu. Client sekarang bertanya ke wasit dan keluar dari duel yang sudah resolved.

- Revocation di AGS bersifat eventual. Satu kali, access token yang baru di-revoke masih diterima `/iam/v3/public/users/me`. Pengukuran berikutnya: 401 dalam 0,3 sampai 1,7 detik. Refresh token yang di-revoke masih bisa dipakai kalau dicoba seketika, dan sudah ditolak (400) setelah 20 detik. Karena itu skrip menunggu sampai 15 detik sebelum menyatakan gagal.
- Me-revoke access token saja tidak mengakhiri sesi: refresh token-nya tetap bisa mencetak access token baru. Logout di `auth.ts` me-revoke refresh token lebih dulu, baru access token.

**Pertanyaan lanjutan (untuk jurnalmu, jawab sendiri)**

1. Backend menerima token yang sudah di-revoke sampai `exp`. Aksi mana di RPS Arena yang cukup sensitif untuk validasi remote, dan berapa biaya latensinya per move?
2. Dari tujuh percobaan, mana yang dihentikan oleh kode kita, dan mana yang dihentikan oleh konfigurasi AGS? Apa yang terjadi kalau konfigurasi itu salah klik?
3. Uji 3 dan 5 BLOCKED. Kenapa "ditolak" belum cukup sebagai bukti, dan bukti apa yang kamu cari setelah checklist Portal selesai?
