# ADR 008: akun guest (headless), game vs publisher user ID, dan account linking

- Tanggal: 2026-11-20 · Phase: 10 · Status: diterima

## Konteks

Sampai Phase 9 pemain hanya masuk dengan akun AccelByte penuh (PKCE, atau password di build dev). Klien hanya menyimpan `sub` dan display name. Tiga konsep IAM belum pernah tersentuh:

- **akun headless vs full**: akun tanpa email dan password, dibuat otomatis lewat identity provider atau Device ID;
- **game user ID vs publisher user ID**: satu akun AccelByte punya satu user per game namespace dan satu user di namespace studio di atasnya;
- **account linking**: menggabungkan identitas lain ke satu akun.

Kondisi environment ini:

- Belum ada login method pihak ketiga yang aktif (`platforms/clients/active` = `[]`).
- Web login lewat identity provider tidak tersedia di AGS Shared Cloud (docs Steam/Discord identity).
- Namespace studio `dzakwan` hanya boleh dibaca.

## Keputusan

1. **Guest = Device ID.** Tombol "Play as guest" (semua build) memanggil `POST /iam/v3/oauth/platforms/device/token` di game namespace, dengan public client `rps-web` (Basic `clientId:`) dan `createHeadless=true`, lewat helper SDK `IamOAuthClient.exchangeTokenOauthByPlatformId`.
   - Browser tidak punya device ID stabil, jadi klien membuat UUID acak sendiri dan menyimpannya di localStorage (`rps:device-id`, `ags/deviceId.ts`).
   - Ini satu-satunya kredensial yang sengaja disimpan permanen di browser. Siapa pun yang membacanya bisa masuk sebagai guest itu, dan menghapus data situs menghilangkan akunnya. Karena itu layar Account mendorong guest untuk upgrade atau link.
   - Ditolak: memakai device ID internal SDK. Kuncinya milik SDK dan bisa berubah antarversi, sehingga semua guest bisa kehilangan akun saat SDK di-upgrade.
2. **Headless ditentukan dari data user**, karena tidak ada flag resmi di `UserResponseV3`. Akun dianggap headless bila `emailAddress` dan `userName` kosong (`accountKindOf`, ditandai `VERIFY`).
3. **Upgrade dengan kode email.** `users/me/code/request` (context `upgradeHeadlessAccount`), lalu `v4 .../users/me/headless/code/verify`.
   - **Isi request mengikuti config namespace, bukan asumsi.** Live 2026-11-20 tiga percobaan ditolak berturut-turut: `10130 user under age` (tanpa `dateOfBirth`), `10155 country is not defined` (tanpa `country`, walaupun `users/me` guest sudah berisi negara dari IP), dan `20002 uniqueDisplayName can not be empty`. Config `dzakwan`: `uniqueDisplayNameEnabled=true`, `usernameDisabled=true`, kode verifikasi 8 karakter.
   - Karena itu klien membaca aturannya dari IAM (`loadUpgradeRules`, di-cache per sesi): flag `uniqueDisplayNameEnabled` dan `usernameDisabled` (`GET .../config/{key}`), serta deskripsi aturan password (`GET /iam/v3/public/inputValidations`) sebagai petunjuk di bawah field.
   - Form meminta email, kode, satu **player name**, password, dan tanggal lahir. Player name dikirim sebagai `displayName`, `username` (wajib di skema v4), dan `uniqueDisplayName` bila diaktifkan. Saat `usernameDisabled`, IAM mengabaikan `username` (live: akun hasil upgrade hanya punya `displayName` dan `uniqueDisplayName`), jadi nama tidak dicek ke aturan username. Negara tidak ditanyakan: klien mengirim negara yang dicatat IAM, dengan cadangan `GET /iam/v3/location/country`.
   - **Pra-validasi sebelum kode dipakai** (`checkUpgradeInput`): `POST .../users/input/validation` per field (aturan namespace dan filter kata kasar) dan `GET .../users/availability` (204 = sudah dipakai, 404 = tersedia). Kode email sekali pakai, jadi nama atau password yang salah tidak menghabiskannya.
   - **Satu katalog error** (`upgradeProblem` di `panels/account.ts`) memuat semua kode error dari spec IAM 7.40.1 untuk kedua endpoint, lengkap dengan field yang dituju. Pesan tampil di bawah field itu (`Field error`), dan fokus pindah ke field pertama yang salah. Kode yang tidak dikenal memakai pesan IAM apa adanya.
   - Game user ID tidak berubah, jadi semua data game tetap di tempatnya.
   - Ditolak: `headless/verify` tanpa kode. Email jadi tidak terverifikasi.
4. **Link guest ke akun penuh yang sudah ada: CUT (keputusan user 2026-11-20).** Rencana awalnya one-time code: guest meminta kode lewat `POST /iam/v3/link/code/request` (`platformId=device`), lalu akun penuh memanggil `headless/link/conflict` dan `headless/linkWithProgression`. Hasil live di environment ini:
   - Guest Device ID ditolak saat meminta kode: `400 invalid_request "unable to generate one time link code: request platform not linked yet"`. Padahal link `device`-nya ada (`distinctPlatforms`, `originNamespace: dzakwan`), token-nya membawa `platform_id=device`, dan spec IAM 7.40.1 mencantumkan `device` sebagai platform yang didukung. Dugaan: IAM mencari link di level studio, sedangkan namespace studio di Shared Cloud tidak bisa memuat login method pemain (halamannya hanya Domains dan SSO). Belum dikonfirmasi lewat sisi admin.
   - Link langsung dari akun penuh (`POST .../users/me/platforms/device`, ticket = device ID guest) ditolak `409 10173` karena device itu milik guest. Device ID baru bisa di-link (204), dan link biasa boleh diulang setelah unlink.
   - `.../platforms/device/force` hanya memindahkan link sign-in, tidak memindahkan stat, wallet, atau skin guest. Endpoint ini juga menolak akun yang pernah me-link device lain. Karena itu tidak dipakai.
   - Pengganti: guest menyimpan progresnya dengan **upgrade** (keputusan 3), sesuai saran docs Device ID. Pertanyaan ke AccelByte Support bila fitur ini dibutuhkan lagi: apakah `device` didukung one-time code di Shared Cloud.
5. **Discord: link dan login.** Shared Cloud tidak menyediakan halaman login IAM lewat identity provider, jadi game menjalankan OAuth Discord sendiri di **popup** (`ags/discord.ts`, redirect `/link/discord`). AGS yang menukar authorization code dengan secret Discord yang disimpan di Admin Portal. Secret tidak pernah ada di repo, `.env`, atau browser.
   - **Link** (akun penuh, layar Account): code diteruskan ke `POST .../users/me/platforms/discord` (`ticket`, `redirectUri`).
   - **Login** (layar judul, ralat 2026-11-20): code diteruskan ke platform token grant `POST /iam/v3/oauth/platforms/discord/token` (`platform_token`, `createHeadless=true`), yang sama dengan guest. Discord yang sudah ter-link membuka akun itu. Discord baru membuat akun headless (keputusan user: opsi A), yang bisa di-upgrade seperti guest dan dijaga `canUnlink()`.
   - Grant ini tidak menerima `redirect_uri`. AGS memakai redirect di login method Discord, jadi login dan link memakai path yang sama.
   - Menutup jendela Discord atau menolak di Discord dianggap batal (`DiscordCancelled`), bukan error.
   - Popup dipilih karena token hanya ada di memori: redirect satu halaman penuh akan menghapus session.
   - Relay memakai `postMessage` ke origin sendiri. Pembuka memeriksa `origin`, `source`, dan `state`.
   - Halaman authorize Discord mengirim `Cross-Origin-Opener-Policy: unsafe-none` (dicek 2026-11-20), jadi `window.opener` tetap ada.
6. **Daftar sign-in** memakai `distinctPlatforms`: nama akun dari `details[].displayName`, ID platform, dan tanggal link, dengan ikon pixel per platform.
   - Untuk `device`, IAM mengembalikan device ID mentah sebagai `platformUserId` (live 2026-11-20). Nilai itu kredensial guest, jadi `linkedPlatform()` membuangnya. Nilainya hanya dibandingkan dengan device ID lokal untuk menampilkan "This browser" atau "Another browser".
   **Unlink** memakai `DELETE .../users/me/platforms/{platformId}/all`, karena versi tanpa `/all` deprecated.
   - Live 2026-11-20: IAM **mengizinkan** akun headless meng-unlink satu-satunya platform-nya (204, bukan `10255`). Akun itu lalu terkunci selamanya, karena tidak ada lagi cara untuk masuk.
   - Karena itu klien yang menjaga: `canUnlink()` hanya menampilkan Unlink untuk akun full, atau akun headless yang punya lebih dari satu sign-in. Pesan `10255` tetap diterjemahkan untuk kasus yang tidak diketahui klien.
7. **Tanpa perubahan backend.** Semua endpoint di atas adalah `/users/me/...` dengan token pemain, jadi `rps-backend` tidak butuh permission baru. Backend tetap memakai `sub` (game user ID) sebagai kunci stat, wallet, dan Cloud Save. Publisher user ID hanya ditampilkan di layar Log (`users/{id}/publisher`), bukan dipakai sebagai kunci data.

## Konsekuensi

- **Data game per namespace.** Data selalu terikat ke game user ID per namespace. Contoh live: test user 3 punya game `58c3…` di `dzakwan-rpsarena` dan studio `d91b…` di `dzakwan`. Game lain di studio yang sama akan punya game user ID berbeda untuk orang yang sama.
- **Guest orphan.** Guest yang tidak pernah upgrade atau link menjadi akun orphan di IAM. Tidak ada pembersihan otomatis.
- **Konfigurasi Admin Portal (game namespace):** login method Device ID dan Discord (client ID, secret, dan redirect `http://localhost:5173/link/discord`). Klien hanya butuh `VITE_DISCORD_CLIENT_ID` (publik). Tanpa nilai itu, tombol Link Discord disembunyikan.
- **Produksi:** Device ID di browser adalah kompromi untuk game web. Di konsol, PC, dan mobile, guest berasal dari identity provider platform (Steam, PSN, Google Play) dengan alur headless yang sama. Bila aturan link butuh logika khusus, tempatnya Extend Override IAM.
