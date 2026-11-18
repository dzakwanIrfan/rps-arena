# ADR 006: skin per move, diverifikasi wasit, terlihat lawan di hasil match

- Tanggal: 2026-11-19 · Phase: 6 (lanjutan, UI v2) · Status: diterima

## Konteks

Store sekarang menjual sembilan skin, tiga untuk setiap move. Pemain memasang satu skin per move, dan lawan harus melihat skin itu di layar hasil. Satu skin hanya untuk satu move, jadi skin yang terlihat sebelum resolve akan membocorkan move lawan.

## Keputusan

Wasit (backend) yang memutuskan skin mana yang tampil:

- **Request move:** `POST /matches/:id/moves` menerima `equippedSkin` sebagai enum SKU bersama (`packages/shared/src/skins.ts`).
- **Urutan cek:**
  1. Pengirim adalah anggota session.
  2. Skin cocok dengan move. Kalau tidak, request ditolak `400 skin_wrong_move` dan dicatat di `rps-integrity`.
  3. Pengirim punya entitlement ACTIVE untuk skin itu. Kalau tidak, ditolak `403 skin_not_owned`.
- **Penyimpanan:** skin yang lolos disimpan di memori bersama move-nya, lalu ditulis ke `MatchResult.skins` saat resolve. Sebelum resolve, `result` tetap `null`.
- **Loadout** per move disimpan di player record `rps-settings` sebagai `{ loadout }`. Bentuk lama `{ equippedSkin }` dibaca sebagai loadout untuk rock.

Alternatif yang ditolak:

- **Client membaca loadout lawan dari Cloud Save publik.** Record itu ditulis oleh client lawan sendiri, sehingga skin yang belum dibeli bisa ikut tampil. Record itu juga bisa dibaca sebelum resolve, sehingga ikut membocorkan move.
- **Satu skin global untuk semua move.** Tidak memenuhi permintaan bahwa skin melekat pada move tertentu.

## Konsekuensi

- Kontrak backend bertambah satu field opsional, `MatchResult.skins`. Client lama tetap berjalan, dan hasil lama tanpa field ini tergambar dengan sprite default.
- `ags/commerce.ts` dan `ags/progression.ts` berubah: katalog diambil dari kategori `/skins`, dan loadout disimpan per move.
- Produksi: dedicated server di AMS atau Extend Service Extension (ADR 003 dan 004) menjalankan cek yang sama. Field `skins` ikut masuk ke hasil yang dikirim lewat notifikasi Lobby.
