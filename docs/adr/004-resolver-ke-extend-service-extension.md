# ADR 004: Memindahkan match resolver ke Extend Service Extension

- Tanggal: 2026-11-18 · Phase: 7 · Status: diusulkan (belum diimplementasikan)

## Konteks

Wasit DS-lite (`apps/server`) berjalan sebagai satu proses di luar AGS dan menyimpan move di `Map`. Untuk produksi tanpa dedicated server (ADR 003), wasit butuh rumah yang dikelola, bisa diskalakan, dan dekat dengan AGS. AGS tidak punya fitur "wasit suit" dan tidak punya override point untuk keputusan itu, jadi ini fitur baru dengan API sendiri.

## Keputusan

Wasit dipindahkan ke **Extend Service Extension**: gRPC server dengan gRPC Gateway yang membuka REST dan menghasilkan OpenAPI. Client memanggilnya langsung, sama seperti sekarang memanggil `/api`.

| Sekarang (Fastify) | Di Service Extension |
| --- | --- |
| `POST /matches/:sessionId/moves`, `GET /matches/:sessionId` | Method gRPC dengan anotasi HTTP di bawah `BASE_PATH` (misalnya `/rps`); lokal di `http://localhost:8000/rps/...`, Swagger di `/apidocs/` |
| `serverToken.ts` + `agsFetch.ts` (client_credentials, cache 80%) | AGS SDK di dalam app; token dan kredensial dikelola otomatis |
| `plugins/auth.ts` (JWKS, `exp`, namespace, `sub`) | Auth interceptor bawaan template untuk memvalidasi token pemain (`VERIFY`: cara mendeklarasikan permission per endpoint ada di README template) |
| IAM client `rps-backend` | Satu IAM client confidential khusus app ini, permission minimum yang sama dengan tabel di `docs/progress.md` |
| `Map` di memori | Store bersama (lihat di bawah) |
| TypeScript | Go, C#, Java, atau Python; template Extend tidak tersedia untuk Node |

**State harus keluar dari memori.** Service Extension bisa berjalan sampai 60 replica, dan saat deploy AGS menjalankan replica baru sebelum menghentikan yang lama. Dua move dari satu match bisa mendarat di dua replica berbeda, jadi "resolve sekali" tidak bisa lagi dijaga oleh `Map`. Pilihan:

1. **Document store (MongoDB lokal, DocumentDB terkelola di produksi)** lewat patch `nosql` dari template. Unique index `(sessionId, userId)` menolak move ganda; update bersyarat `resolvedAt == null` menjamin hanya satu replica yang menulis hasil. **Dipilih.**
2. **Cloud Save admin record per session.** Tidak ada infrastruktur baru dan tidak terlihat oleh pemain, tetapi kontrol konkurensinya untuk "resolve sekali" belum terverifikasi (`VERIFY`). Ditolak sampai terbukti.

Efek samping setelah resolve (stat, wallet, notifikasi) tetap di Service Extension untuk versi pertama. Langkah berikutnya: memindahkannya ke **Extend Event Handler** yang bereaksi terhadap event hasil match, sehingga request move tidak menunggu efek samping dan kegagalannya bisa diulang.

Alternatif yang ditolak:

- **Fastify di cloud sendiri.** Bisa jalan, tetapi tim harus mengoperasikan compute, scaling, dan rahasia sendiri, dan kehilangan integrasi auth AGS.
- **Extend Override.** Tidak ada override point AGS untuk "tentukan pemenang suit"; Override hanya mengganti keputusan di dalam layanan AGS yang sudah ada.
- **Event Handler saja.** Tidak membuka API, jadi tidak ada tempat untuk mengirim move.

## Konsekuensi

- Lebih mudah: tidak ada server yang dioperasikan sendiri; token AGS, routing, dan observability (Grafana Cloud) disediakan; skala horizontal tersedia.
- Lebih sulit: wasit ditulis ulang di luar TypeScript, jadi `resolveMatch` di `packages/shared` tidak bisa dipakai bersama. Penggantinya: tes kontrak 9 kombinasi yang sama di kedua sisi. Dev lokal butuh Docker (`docker compose up --build`) dan store dokumen. Konfigurasi lokal dan produksi berbeda (connection string, TLS).
- Keamanan: aturan zona tidak berubah. Service Extension adalah zona 2 dan tetap mengambil `userId` dari `sub`, tidak dari body. Satu IAM client per app supaya rotasi secret tidak merembet ke app lain.
- Idempotensi stat dan wallet (utang Phase 5 dan 6) bisa ditutup di sini: tulis "match ini sudah dibayar" di store yang sama dalam satu operasi atomik dengan hasil match.
- Batas yang perlu diingat: request maksimal 4,5 MB, memori maksimal 2382 MB dan CPU 1415m per replica. Tidak relevan untuk suit, tetapi relevan kalau wasit mulai menyimpan replay.
