# ADR 002: Lobby dengan frame mentah, reconnect sendiri, dan resync lewat WebSocket

- Tanggal: 2026-11-18 · Phase: 2 · Status: diterima

## Konteks
Uji dua pemain di headless Chrome menemukan bahwa `@accelbyte/sdk-lobby` 5.2.9 tidak cocok dengan server Lobby di environment ini:
1. Skema Zod SDK berbeda dari format di kabel. Contohnya `friendIds`/`userIds` vs `friendsId`, `userId` vs `userID`, availability angka vs teks (`offline`), dan setiap list diakhiri koma (`[a,b,]`). Mode parse bawaan (`onMessage` tanpa `raw`) melempar error untuk frame seperti ini.
2. Model REST friends di SDK mengharapkan array, sedangkan server membalas objek, sehingga validasi skema SDK menolak respons yang sebenarnya valid.
3. Reconnect bawaan menyimpan handle socket yang sudah tertutup dan tidak pernah mencoba lagi setelah jaringan putus (close 1001 sampai 2999).

## Keputusan
- Frame dibaca mentah (`onMessage(cb, true)`) dan diparse oleh `apps/client/src/ags/lobbyProtocol.ts`. Parser itu dites dengan contoh frame asli, dan setiap nama field dibaca di kedua versi (kabel dan SDK).
- `webSocketConfig.allowReconnect = false`; `lobby.ts` memegang reconnect dengan backoff eksponensial ditambah jitter (sekitar 1 s, 2 s, 4 s, maksimal 30 s).
- Setelah setiap (re)connect, state teman dibangun ulang lewat request WebSocket (`listOfFriendsRequest`, `listIncomingFriendsRequest`, `listOutgoingFriendsRequest`, `friendsStatusRequest`), bukan REST. Ini menyimpang dari saran skill (resync lewat REST) karena alasan nomor 2.
- Helper `send*` bertipe dari SDK tetap dipakai, kecuali `listOfFriendsRequest`: tipe SDK mewajibkan `friendId` yang tidak dipakai protokol, jadi frame-nya ditulis manual (`serializeLobbyMessage`).
- Nama tampilan diambil dari `POST /iam/v3/public/namespaces/{namespace}/users/platforms`, karena `users/bulk/basic` dan `users/{id}` membalas 404 (`errorCode 20034`) di environment ini.

## Konsekuensi
- Lebih mudah: client tahan terhadap tipe pesan baru, dan setiap frame yang masuk atau keluar terlihat di panel Lobby log (field token disensor).
- Lebih sulit: perbedaan protokol harus dipantau sendiri. Saat SDK diperbarui, jalankan ulang `node scripts/e2e-social.mjs`; kalau skemanya sudah cocok, mode parse SDK bisa dipertimbangkan lagi.
- Produksi: logika yang sama berlaku untuk game client. Dedicated server di AMS memakai koneksi DS ke Lobby dan Session dengan pola notifikasi yang sama.
