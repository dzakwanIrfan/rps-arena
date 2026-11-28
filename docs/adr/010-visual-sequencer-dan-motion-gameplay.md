# ADR 010: Visual Sequencer dan dial motion per permukaan

- Tanggal: 2026-11-27 · Phase: UI/UX overhaul F1 · Status: diterima

## Konteks

Di Liar's Table, state datang dari Service Extension lewat poll 2 detik dan notifikasi Lobby. Satu view baru bisa membawa beberapa kejadian sekaligus, misalnya lock lawan, call, reveal, dan hand berikutnya. Karena itu layar berubah dalam satu frame, dan pemain tidak bisa mengikuti siapa melakukan apa.

User meminta koreografi (claim, call, reveal, konsekuensi) dan game juice. Permintaan itu bertabrakan dengan dial MOTION 1 di `.claude/rules/ui-design.md`. Audit lengkap ada di `docs/ui-ux-overhaul/`.

## Keputusan

1. **Presentasi dipisah dari state otoritatif.**
   - `table/tableStore.ts` tetap menjadi satu-satunya sumber kebenaran, dan `tableStep(store.view)` tetap menentukan kontrol mana yang aktif.
   - Fungsi murni `beatsBetween(prev, next)` (`table/tableBeats.ts`) mengubah dua view berurutan menjadi daftar beat. Jumlah chip antara dihitung ulang dengan `playHand` dari `packages/shared`.
   - Antrean generik `createSequencer` (`components/game/sequencer.ts`) memutar beat satu per satu dan mengekspos snapshot yang sedang ditampilkan.
   - Sequencer tidak pernah menulis ke store, dan tidak pernah menahan aksi lebih lama dari anggaran: banner fase 900 ms, reveal 4 detik, dan langsung di-flush kalau sisa fase di bawah 5 detik.
2. **Dial MOTION per permukaan.**
   - Permukaan gameplay (kartu Arena saat match berjalan atau selesai) memakai MOTION 3, sesuai aturan §4a `ui-design.md`.
   - Shell dan layar non-gameplay tetap MOTION 1.
   - Durasi hanya berasal dari token di `styles/tokens.css`. `lib/motion.ts` membacanya, dan menurunkan mode `normal` / `reduced` / `instant` dari `prefers-reduced-motion` dan `?motion=instant`.
3. **Info developer pindah ke Debug Drawer gameplay** (Ctrl+Shift+D atau `?debug=1`). Layar Log tetap ada.

Alternatif yang ditolak:

- **Animasi di dalam store** (menunda `set()` sampai animasi selesai). Ini mencampur waktu tampilan dengan state, dan membuat jawaban server bisa "hilang" saat antrean dibatalkan.
- **CSS transition saja tanpa antrean.** Beberapa kejadian dari satu view akan beranimasi bersamaan, dan urutan aturannya (stake lalu call per seat) tidak bisa dijamin.
- **Library animasi** (Framer Motion dan sejenisnya). Menambah dependency untuk gerak bertangga sederhana yang cukup dikerjakan dengan CSS `steps()` dan satu antrean kecil.

## Konsekuensi

- **Lebih mudah:**
  - urutan beat bisa diuji tanpa browser, karena kedua modulnya murni dan diuji dengan fake timers;
  - duel klasik bisa memakai antrean yang sama (fase F6);
  - mode reduced dan instant hanya mengubah durasi, sehingga urutan dan atribut E2E tetap sama.
- **Lebih sulit:**
  - E2E harus membedakan atribut otoritatif (`data-table-status`, `data-table-phase`) dari atribut presentasi (`data-sequencer`, `data-beat`);
  - pembacaan hasil akhir perlu `waitBeatsIdle`;
  - uji kebocoran harus mengikuti elemen baru.
- **Diganti ADR 013 (2026-11-28):** duel klasik kini memakai sequencer modul untuk panggung clash; catatan F6 di bawah tinggal sebagai sejarah.
- **Duel klasik (F6, 2026-11-27):** sequencer tidak dipakai di duel klasik. Duel ini hanya punya satu perubahan penentu (`in_session` → `resolved`), dan kontrak E2E membaca kartu hasil seketika. Karena itu clash dipentaskan dengan CSS bertahap pada elemen yang langsung ter-render. Sequencer tetap generik, kalau suatu mode nanti butuh antrean.
- **Produksi:** tidak ada perubahan di AGS atau Extend. Server tetap memutuskan semuanya, dan sequencer hanya menunda tampilan, maksimal sebesar anggaran di atas.
