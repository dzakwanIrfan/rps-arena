# ADR 005: Backend menolak token yang dicabut lewat revocation list IAM

- Tanggal: 2026-11-18 · Phase: 8 · Status: diterima

## Konteks

Backend memverifikasi JWT pemain secara lokal (signature JWKS, `exp`, namespace). Uji curang Phase 8 membuktikan akibatnya: token yang sudah di-revoke (logout) tetap diterima backend sampai kedaluwarsa, padahal AGS sudah menolaknya dalam 0,3 sampai 1,7 detik.

## Keputusan

Backend memuat **revocation list IAM** (`GET /iam/v3/oauth/revocationlist`, Basic auth client `rps-backend`) saat start, lalu me-refresh-nya setiap 30 detik (`AB_REVOCATION_REFRESH_SECONDS`). Setiap request diperiksa secara lokal:

- `revoked_tokens`: bloom filter. Skemanya diukur dari list live, karena dokumentasinya hanya menyebut "MurmurHash3":
  - MurmurHash3 x64_128 (seed 0) atas token utuh menghasilkan `h1` dan `h2`;
  - posisi ke-i = `(h1 + i·h2) & 0x7fff_ffff_ffff_ffff` mod `m`;
  - bit disimpan LSB-first di word 64-bit;
  - pengukurannya cocok 13/13 posisi untuk dua token yang dicabut.
- `revoked_users`: token milik user itu dengan `iat` ≤ `revoked_at` dicabut.
- **Fail-closed:** sebelum list pertama termuat, route ber-auth menjawab 503 `auth_unavailable`. Refresh yang gagal mempertahankan list terakhir.

Kode: `apps/server/src/lib/murmur3.ts`, `lib/bloomFilter.ts`, `ags/revocationList.ts`, dan `plugins/auth.ts` (antarmuka `RevocationCheck`).

Alternatif yang ditolak:

- **`POST /iam/v3/oauth/verify` per request.** Akurat, tetapi menambah satu round-trip IAM (±250 ms) di setiap request, dan beban IAM naik seiring jumlah request.
- **Tetap JWKS saja dengan token lebih pendek.** Hanya mempersempit jendela masalah; logout tetap tidak berlaku sampai `exp`.

## Konsekuensi

- Token yang dicabut ditolak dalam satu interval refresh ditambah propagasi IAM. Terukur 11,6 detik di `cheat-tests.mjs`.
- Biaya per request tetap lokal: satu MurmurHash3 dan k pembacaan bit. Biaya jaringannya tetap: satu request per instance setiap 30 detik, berapa pun jumlah pemain.
- Bloom filter bisa false positive: token valid yang sangat jarang ikut ditolak, dan pemain cukup login ulang. Tidak ada false negative.
- Skema bloom berasal dari pengukuran. Kalau AGS mengubahnya, uji "revoked token at the backend" di `cheat-tests.mjs` yang akan gagal lebih dulu.
- Produksi: dedicated server di AMS dan Extend memakai SDK server AccelByte yang menjalankan mekanisme yang sama. Modul ini adalah padanannya untuk Node.
