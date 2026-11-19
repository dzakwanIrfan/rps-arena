# ADR 007: Wasit match berjalan sebagai dedicated server di AMS

- Tanggal: 2026-11-19 · Phase: 9 (lanjutan Phase 7) · Status: diterima. Menggantikan keputusan "AMS tidak dipasang" di ADR 003. Pemetaan dan alur klaim di ADR 003 tetap berlaku.

## Konteks

User meminta RPS Arena di-upload ke AMS dengan best practice. Wasit saat ini adalah backend Fastify lokal (DS-lite) yang dipanggil lewat HTTP. AMS menjalankan biner Linux x86_64 di VM milik AccelByte. Setiap proses DS harus:

- melapor ke watchdog lokal;
- diklaim sebuah game session;
- keluar setelah match selesai.

Client game ini berupa web, jadi tidak ada koneksi UDP. Client bicara ke DS lewat HTTP biasa ke IP dan port yang diberikan Session.

## Keputusan

**Wasit yang sama, entry point kedua.** `apps/server/src/ds/main.ts` merangkai `buildApp`, `createMatchService`, progression, economy, dan revocation list yang sudah ada. Yang ditambahkan hanya siklus hidup AMS. Satu proses DS menangani satu match, dan hanya menerima `sessionId` yang mengklaimnya (`acceptSession`).

**Siklus hidup:**

```text
STARTING  parse -dsid -port -watchdog_url · listen 0.0.0.0:port · token rps-ds + revocation list siap
          -> watchdog {"ready":{"dsid"}} -> heartbeat {"heartbeat":{}} tiap 15 s
READY     poll GET /session/v1/public/namespaces/{ns}/gamesessions/servers/{dsid} tiap 2 s
IN_SESSION menerima move dari dua member session; resolve sekali; efek samping (stat, koin, notifikasi Lobby)
          -> 60 s tenggang agar kedua client mengambil hasil -> exit 0
DRAIN     idle: exit 0 · in session: selesaikan match dulu, lalu exit 0
FATAL     exit 1 (AMS mencatat crash dan mengganti DS)
```

Sebelum ready dikirim, DS harus sudah bisa menjalankan tugasnya: listener aktif, token server terambil, dan revocation list termuat. Ready yang terlalu cepat membuat Session mengklaim server yang belum bisa memutuskan apa pun.

**Cara DS tahu session-nya: polling REST, bukan DSHub.** AGS menyediakan `GET /gamesessions/servers/{podName}` untuk mencari game session dari nama server. SDK Unreal memakai notifikasi DSHub `serverClaimed` lewat WebSocket. Protokol DSHub itu tidak didokumentasikan untuk engine kustom, sedangkan endpoint REST ada di spesifikasi Session. Polling 2 detik dari satu atau dua server idle terlalu kecil untuk membebani Session. `// VERIFY:` podName untuk AMS sama dengan `dsid`. Ini dibuktikan di uji lokal dan cloud, dan hasilnya dicatat di bawah.

**Kredensial DS: file di dalam build (pengecualian tercatat atas aturan keamanan 1).** AMS tidak punya penyimpanan secret. Panduan AccelByte untuk Unreal dan Unity menaruh client ID dan secret server di file konfigurasi build. Pilihan user: `scripts/ams-package.mjs` menulis `ds-credentials.json` (mode 600) dari `.env` ke `dist/` (gitignored), lalu folder itu di-upload. Batasannya:

- client terpisah `rps-ds`, confidential, hanya `client_credentials`, dengan modul permission yang sama persis dengan `rps-backend` dan tidak lebih;
- secret tidak pernah dicetak, di-commit, atau dikirim lewat command line fleet (yang terlihat di Admin Portal);
- siapa pun yang bisa mengunduh image AMS di namespace ini bisa membaca secret. Rotasi: buat secret baru di Admin Portal, perbarui `.env`, package dan upload image baru, perbarui fleet, lalu cabut secret lama.

**Upload dan fleet:**

- Upload memakai `ags ams upload` dengan token `rps-ams-tools` (client_credentials) lewat env proses `AGS_ACCESS_TOKEN`, bukan flag `-s`.
  - Arsip dibuat di dalam `unshare -r` agar pemilik file 0:0, bukan uid akun domain mesin ini.
  - Ubuntu membatasi user namespace di terminal biasa, jadi upload dijalankan dari shell Claude Code.
- Nama image memuat versi dan git SHA, dan paket hanya dibuat dari working tree yang bersih.
- Fleet production per image (`<image>` dengan titik diganti tanda minus):
  - 1 region (us-east-1, satu-satunya yang diizinkan akun), min 0, buffer 1, max 2;
  - satu port TCP;
  - command line `-dsid=${dsid} -port=${default_port} -watchdog_url=${watchdog_url}` (`${log_file}` tidak disubstitusi di environment ini);
  - claim key `rps-arena-v1`.
- **Timeout selalu dikirim**, dalam detik: creation 300, claim 3600, session 1800, drain 60, unresponsive 60.
  - API tidak mengisi default. Fleet tanpa `imageDeploymentProfile.timeout` tersimpan `{}`, dan watchdog membunuh setiap DS dalam ~10 ms sebagai `CREATION_TIMEOUT`.
  - Ini dibuktikan dengan image probe (`pnpm ams:probe`) pada 2026-11-19, dan merupakan penyebab semua crash fleet sebelumnya.
  - Fleet yang dibuat lewat Admin Portal tidak kena masalah ini karena form mengisi default.
- Fleet dinonaktifkan setelah verifikasi (keputusan biaya user).

**Client:**

- Pengaturan "AMS dedicated server" di layar Log, default off. Saat aktif, Quick Match memakai pool `rps-quick-ams` dengan template `rps-duel-ams` (`dsSource: AMS`).
- Client menunggu `dsInformation.statusV2 === AVAILABLE`, lalu mengirim move ke `http://<ip>:<port>`.
- Jalur backend lokal tidak berubah.

Alternatif yang ditolak:

- **Mengubah `rps-duel` dan `rps-quick` langsung ke AMS.** Setiap match jadi bergantung pada fleet aktif. Karena fleet dinonaktifkan setelah uji, game akan rusak.
- **Secret lewat argumen command line fleet.** Terlihat oleh siapa pun yang membuka konfigurasi fleet, dan bisa muncul di daftar proses VM.
- **Extend Service Extension (ADR 004).** Masih jalur produksi yang lebih masuk akal untuk game dua request. Namun yang diminta adalah AMS.

## Konsekuensi

- **Lebih mudah:**
  - wasit terisolasi per match, sehingga restart backend tidak lagi menghapus match yang sedang berjalan di AMS;
  - skala horizontal datang dari fleet.
- **Lebih sulit:**
  - waktu tunggu klaim, dan VM yang ditagih selama buffer > 0;
  - kredensial ada di image;
  - client memanggil `http://` di port acak. Produksi di halaman `https://` butuh TLS di depan DS (misalnya domain per region dengan terminator TLS). Itu di luar cakupan malam ini.
- **Rollout versi berikutnya:**
  1. image baru `rps-arena-ds-<ver>-<sha>`;
  2. fleet baru bernama sama dengan image-nya, dengan claim key yang sama, atau claim key baru (`rps-arena-v2`) bila dua versi harus berjalan berdampingan. Image fleet production tidak bisa diganti: AMS menjawab "Image IDs cannot be changed" (terbukti 2026-11-19);
  3. ubah `preferredClaimKeys` template;
  4. fleet lama di-drain. Server yang sedang memegang match menyelesaikannya dulu.
- **Bukti:** lihat `docs/progress.md` (Phase 9).
