# ADR 001: Login PKCE di sessionStorage, proxy dev Vite, dan login password khusus dev

- Tanggal: 2026-11-18 · Phase: 1 · Status: diterima

## Konteks
Client browser butuh token pemain dari IAM tanpa secret. Tiga temuan saat implementasi memaksa keputusan:
1. `createLoginURL()` di `@accelbyte/sdk-iam` 6.3.7 menyimpan PKCE verifier di `localStorage` (`pp:pkce:cd`), sedangkan aturan proyek mewajibkan `sessionStorage`.
2. Preflight CORS dari `http://localhost:5173` diterima IAM, tetapi ditolak Basic (HTTP 405).
3. IAM menolak authorize dengan `redirect URI invalid` karena redirect URI `rps-web` di Admin Portal belum sama persis dengan `http://localhost:5173/callback`.

## Keputusan
- **PKCE ditulis sendiri** (`apps/client/src/ags/pkce.ts`, WebCrypto): verifier 32 byte acak, challenge S256, state acak; keduanya di `sessionStorage` dan dihapus saat callback dibaca. SDK tetap dipakai untuk menukar kode (`loginWithAuthorizationCode`) dan refresh (`refreshToken`, `createAuthInterceptor`), yang tidak menyentuh storage token.
  Ditolak: memakai `createLoginURL()` apa adanya (verifier bertahan di localStorage lintas tab dan sesi).
- **Proxy dev Vite** untuk path layanan AGS (`/iam`, `/basic`, `/lobby`, `/session`, `/match2`, dan seterusnya) dan untuk backend (`/api`). Di mode dev, SDK memakai origin halaman sendiri, sedangkan navigasi login tetap ke AGS asli.
  Ditolak: mengandalkan CORS AGS (tidak konsisten antar layanan) dan `@fastify/cors` untuk backend (proxy lebih sederhana, tanpa dependency).
- **Cut-line Phase 1:** login password akun uji (`loginWithPasswordAuthorization`), hanya di build dev (`import.meta.env.DEV`), agar fase berikutnya dan uji E2E dua pemain tidak terblokir.
  Ditolak: menunggu konfigurasi Portal (memblokir semua fase), atau mematikan validasi.

## Konsekuensi
- Lebih mudah: uji E2E (`scripts/e2e-login.mjs`) bisa login tanpa halaman login AGS; tidak ada CORS di dev.
- Lebih sulit: dua jalur login harus dijaga. Grant password dihapus di OAuth 2.1; build produksi hanya punya PKCE (blok dev dibuang saat build).
- Produksi: game client (bukan browser) atau web client yang dideploy ke origin yang terdaftar memanggil AGS langsung; proxy Vite tidak ikut ke produksi. Verifikasi JWT lokal di backend tidak melihat revocation sampai token kedaluwarsa (diuji di Phase 8).
- Utang: setelah redirect URI `rps-web` diperbaiki, jalankan `node scripts/e2e-login.mjs --flow pkce`.
