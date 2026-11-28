# ADR 012: Rematch sebagai ronde baru di game session yang sama

- Tanggal: 2026-11-28 · Phase: 14 (Fase 1) · Status: diterima

## Konteks

User meminta Play Again: bertanding ulang melawan pemain yang sama, di session yang sama, tanpa matchmaking. Wasit hari itu menyimpan satu ronde per session, dan stat, riwayat, serta koin memakai `sessionId` sebagai kunci idempotensi. Akibatnya ronde kedua ditolak `409 match_resolved`, dan kalau penolakan itu dilepas, ronde kedua tidak pernah dihitung (`docs/rematch-clash-audio/01` §4.3).

## Keputusan

1. **Rematch adalah ronde berikutnya di game session yang sama.** Nomor ronde (mulai 1) dan tawaran rematch disimpan wasit (`createMatchService`), yang dipakai backend lokal dan dedicated server AMS. Client hanya meminta; wasit memutuskan kapan ronde baru dimulai (Fase 2).
2. **Kunci idempotensi menjadi `(sessionId, round)`** (`matchKey` di `packages/shared/src/types.ts`) untuk guard stat, riwayat `rps-history`, dan kredit RPSC. Entri riwayat lama tanpa `round` dibaca sebagai ronde 1. Move membawa `round`, dan ronde lain ditolak `409 stale_round`.
3. **Kehadiran pemain dibaca dari AGS Session v2.** `statusV2` dipakai lebih dulu daripada `status`, sesuai docstring `@accelbyte/sdk-session` 5.3.7. Probe live 2026-11-28 membuktikannya: saat pemain JOINED menutup tab, 5 dan 20 detik kemudian `status` sudah `LEFT` sementara `statusV2` `DISCONNECTED` (`previousStatus` `CONNECTED`), dan 70 detik kemudian `statusV2` menjadi `DROPPED`. Field lama melipat DISCONNECTED ke LEFT, jadi hanya `statusV2` yang membedakan "terputus sebentar" dari "sudah pergi". Satu helper bersama (`packages/shared/src/session-status.ts`) memetakan status ke `active`, `disconnected`, `invited`, atau `gone`. Move boleh dari `active` dan `disconnected` (kursi masih dipesan); rematch membutuhkan lawan `active`.
4. **Tanpa permission IAM baru dan tanpa perubahan Admin Portal.** Wasit hanya memakai Session / Game Session [Read] dan Lobby / Notification [Create] yang sudah dipasang.
5. **Setiap ronde adalah match penuh, tanpa batas ronde** (keputusan user 2026-11-28): stat naik dan pemenang mendapat +10 RPSC per ronde.

Alternatif yang ditolak:

- **Tawaran di session attributes.** Semua member boleh menulis attributes, jadi state alur yang memulai ronde bernilai akan ditulis client; backend juga tidak menerima notifikasi session.
- **Session baru per rematch.** Melanggar syarat "session yang sama", menambah 60 detik timeout undangan, dan klaim DS baru di AMS.
- **Hanya di client.** Stat, koin, dan riwayat tidak bisa idempotent tanpa wasit.
- **Heartbeat buatan sendiri.** AGS sudah mengubah status member menjadi DISCONNECTED saat Lobby putus.

## Konsekuensi

- **Lebih mudah:** Fase 2 tinggal menaikkan ronde di wasit; efek setelah match, telemetry (`schema_version` 2 dengan `round`), dan notifikasi `rps_match_resolved` (`{ sessionId, round }`) sudah per ronde.
- **Lebih sulit:** setiap pemanggil move harus tahu rondenya (client, `cheat-tests.mjs`); client tidak boleh menerima hasil ronde lama (`applyStatus` hanya menerima ronde yang sama atau lebih baru).
- **Risiko yang diterima:** dua akun yang bekerja sama bisa farming RPSC lebih cepat lewat rematch tanpa batas. Dicatat di `docs/progress.md`; telemetry `round` membuat polanya terlihat.
- **Produksi:** state ronde ada di memori proses (DS-lite). Di AMS (Fase 4, 2026-11-28) dedicated server yang sama memainkan semua ronde session itu: `ds/lifecycle.ts` kembali ke `in_session` saat ronde baru dimulai, aktivitas rematch memperpanjang masa tenggang 60 detik, server yang sedang drain tidak menerima tawaran baru, dan session timeout fleet (1800 s) tetap menjadi batas atas. Di Extend, ronde disimpan di storage dengan kunci yang sama.
