# ADR 013: Koreografi clash duel klasik

- Tanggal: 2026-11-28 · Phase: 14 (Fase 5) · Status: diterima

## Konteks

User meminta animasi clash bergaya Jepang untuk setiap hasil duel: gunting menebas kertas, batu menghantam gunting, kertas menyegel batu, dan seri yang saling memantul, dengan anticipation, hit-stop, impact flash, dan screen shake yang terukur. Clash F6 hanya mengatur urutan muncul (flip, VS, stempel, sekitar 1,2 detik), dan `ui-design.md` §4a melarang shake di luar vonis call serta kilatan layar penuh. ADR 010 juga mencatat bahwa duel klasik tidak memakai Visual Sequencer.

## Keputusan

1. **Panggung clash di kartu hasil**, dipentaskan dengan DOM, sprite SVG pixel, dan keyframes CSS `steps()` (`components/game/ClashStage.tsx`, `styles/game.css`). Tidak ada canvas dan tidak ada library animasi (`docs/rematch-clash-audio/03` §4.3).
2. **Satu timeline dari token** (`--dur-faceoff`, `--dur-ma`, `--dur-charge`, `--dur-hitstop`, `--dur-effect`, `--dur-flash`, `--clash-verdict-hold`, ditambah token yang sudah ada). `match/clashScript.ts` menghitung beat dari token yang sama: faceoff, reveal, ma, charge, impact, effect, settle, verdict, reward. Totalnya 2420 ms, dan kontrol kembali di 2180 ms.
3. **Sequencer modul untuk duel klasik** (`match/clashSequencer.ts`, pola `table/tableSequencer.ts`). Sequencer ini mengatur `data-clash-beat`, tombol "Skip", dan nanti cue audio. Ia tidak menulis ke store, dan menggantikan catatan F6 di ADR 010.
4. **Kontrak E2E tetap:** `.verdict`, caption, dan `[data-role="opponent-move"][data-skin]` ada di DOM sejak frame pertama `resolved`; hanya kemunculannya yang mengikuti beat. Panggung memakai `aria-hidden`.
5. **Perspektif:** kamu selalu di kiri; pemenang bergerak ke arah yang kalah; sprite milikmu memakai bingkai terracotta; yang kalah berganti ke palet ash mulai beat impact; stempel memakai kata, bukan warna saja.
6. **Amandemen §4a** (dipakai di Fase 7):
   - shake hanya pada elemen `.clash-stage`, paling banyak 1 per ronde, amplitudo `--shake-amp`, nol di reduced motion;
   - kilatan lokal di dalam panggung, satu kali per ronde, 60 ms, `--mat-paper` dengan opasitas 0,6, tidak pernah layar penuh, jauh di bawah batas 3 kilatan per detik (WCAG 2.3.1);
   - tombol "Skip" di slot 1 selama clash; anggaran 4 detik §4a tetap dipenuhi.
7. **Mode:** reduced motion = semua durasi 0, stempel menunggu hold 300 ms; `?motion=instant` = 0. Urutan beat dan atribut sama di semua mode.

Alternatif yang ditolak:

- **Canvas 2D:** tidak terlihat E2E, pembaca layar, dan `getAnimations()`, dan perlu menangani devicePixelRatio sendiri.
- **Library animasi:** sudah ditolak ADR 010; gerak bertangga cukup dengan CSS.
- **Timeline CSS tanpa sequencer:** tidak ada tempat untuk Skip yang konsisten dan sinkron audio.

## Konsekuensi

- **Lebih mudah:** timeline diuji tanpa browser (`clashScript.test.ts`); galeri `#__ui` memutar sembilan demo dengan script yang sama; audio Fase 10 tinggal membaca cue per beat.
- **Lebih sulit:** E2E yang mengklik kontrol setelah hasil harus menunggu clash (`waitClashIdle`, sudah dipanggil `playDuel`); persentase keyframe seri mengikuti rasio token default.
- **Produksi:** tidak ada perubahan di server atau AGS. Clash hanya presentasi dari hasil yang sudah diputuskan wasit.
