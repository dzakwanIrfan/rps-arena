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
