# ADR 009: Liar's Table di tiga app Extend

- Tanggal: 2026-11-27 · Phase: 11 · Status: diterima

## Konteks

RPS Arena butuh mode yang lebih dari satu ronde suit, sekaligus menjadi bahan Do M5 (membangun dan men-deploy Service Extension dan Event Handler sungguhan). ADR 004 sudah mengusulkan wasit di Extend Service Extension dengan state di database dan efek samping di Event Handler. ADR ini mewujudkannya untuk satu mode baru, Liar's Table, tanpa mengubah mode klasik.

## Keputusan

Liar's Table adalah duel bluff best-of-5. Buy-in 20 RPSC per pemain menjadi 20 chip. Setiap hand punya tiga fase 30 detik: Declare (dibuka bersamaan setelah kedua pemain declare, supaya yang declare belakangan tidak diuntungkan), Lock (rahasia sampai reveal), Call/Pass. Pemain yang diam saat batas waktu habis dianggap declare acak, jujur saat Lock, dan Pass. Aturan satu hand ada di `packages/shared/src/liars.ts` sebagai referensi dan diuji dengan vektor bersama `packages/shared/test-vectors/liars-table.json`.

Tiga app Extend di namespace `dzakwan-rpsarena`, semuanya Go:

| App | Jenis | Tugas |
| --- | --- | --- |
| `rps-house-rules` | Override Session Manager | `OnSessionCreated` untuk template `rps-table` menambah `attributes.house_rule` (`NONE`, `INVERSION`, `DOUBLE_STAKES`, `BANNED_MOVE`) dan `banned_move`. Template lain dikembalikan apa adanya |
| `rps-liars-table` | Service Extension | Wasit. Endpoint `sit`, `declare`, `lock`, `call`, `get` di bawah `/v1/tables/{sessionId}`. Mendebit buy-in, menyimpan meja di Extend NoSQL, mengirim Lobby `rps_table_update`, menerbitkan `TABLE_FINISHED`/`TABLE_CANCELLED` ke topic Async Messaging `rps-table-events` |
| `rps-table-treasurer` | Event Handler (Async Messaging) | Membayar sisa chip sebagai RPSC, menambah `rps-wins`/`rps-matches`, menulis `rps-history`, me-refund buy-in meja batal, mengirim Lobby `rps_table_settled` |

Detail yang mengikat:

- **Override mengembalikan session yang masuk utuh.** Session service mengganti session dengan respons, bukan menggabungkannya. Kalau override gagal, session tetap dibuat tanpa attribute dan wasit bermain `NONE`. Template `rps-table` memakai `functionFlag: 1` (hanya hook create).
- **State meja satu dokumen per sessionId dengan field `version`.** Setiap perubahan memakai replace bersyarat pada `version` (optimistic concurrency), jadi dua replica tidak bisa menyelesaikan hand yang sama dua kali. Batas waktu fase dievaluasi saat request masuk dan oleh sweeper berkala, sehingga meja yang ditinggal kedua pemain tetap selesai.
- **Outbox.** Meja yang selesai atau batal menyimpan pesannya di dokumen dengan status `pending`, lalu diterbitkan. Sweeper menerbitkan ulang yang belum terkirim. Pengirimannya at-least-once.
- **Bendahara idempotent lewat ledger.** API wallet tidak punya kunci idempotensi. Bendahara menyimpan ledger dengan kunci unik `(tableId, userId, kind)` dengan kind `payout`, `refund`, `stats`, `history`. Entri ditulis `pending` sebelum memanggil AGS dan `done` sesudahnya. Entri `pending` yang ditemukan saat pesan datang ulang dicek dulu terhadap transaksi wallet terakhir (`metadata.tableId`) sebelum dikredit ulang.
- **Identitas pemain selalu dari claim `sub` token** yang sudah divalidasi interceptor, tidak pernah dari body. Endpoint hanya mendeklarasikan Bearer; keanggotaan session dicek wasit (template `rps-table`, status `JOINED`/`CONNECTED`).

Alternatif yang ditolak:

- **Wasit Liar's Table di Fastify.** Tidak memenuhi tujuan Do M5 dan mengulang utang state di memori.
- **Bendahara mendengarkan event AGS** (misalnya record Cloud Save yang ditulis wasit). Payload event hanya berisi key, jadi kontraknya implisit dan butuh pembacaan ulang. Async Messaging memberi kontrak bertipe dan gratis di volume ini.
- **Satu database dipakai bersama wasit dan Bendahara.** CSM memberi satu database per app; berbagi kredensial manual rapuh saat rotasi. Pesan membawa semua yang dibutuhkan Bendahara.

## Konsekuensi

- Lebih mudah: mode baru tidak menyentuh wasit klasik dan AMS. Efek samping keuangan punya satu pemilik dengan idempotensi yang tahan restart, menutup utang Phase 5/6 untuk mode ini.
- Lebih sulit: tiga app Go plus cluster NoSQL dan topic Async Messaging harus dikonfigurasi dan dimatikan setelah dipakai (biaya per VM-hour dan per DCU-hour). Debit buy-in dan penandaan kursi tidak atomik: kalau proses mati di antara keduanya, retry `sit` bisa mendebit dua kali; risiko ini dicatat dan dicek di ledger wasit.
- Produksi: pola ini adalah bentuk yang disarankan ADR 004. Kalau mode klasik nanti dipindah, wasitnya bisa memakai store dan outbox yang sama.
