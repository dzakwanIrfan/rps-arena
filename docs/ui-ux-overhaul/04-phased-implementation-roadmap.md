# 04 · Roadmap implementasi bertahap

Status: rencana, 2026-11-27. Setiap fase cukup kecil untuk satu checkpoint: satu commit (atau beberapa commit kecil), E2E tetap hijau, dan laporan singkat di akhir. Fase F1 baru dimulai setelah user menyetujui dokumen 01–04.

## 1. Ringkasan fase

| Fase | Nama | Perubahan yang terlihat pemain | Risiko E2E |
| --- | --- | --- | --- |
| F0 | Dokumen (selesai dengan rangkaian ini) | tidak ada | tidak ada |
| F1 | Fondasi: ADR, aturan, token, sequencer murni | tidak ada | rendah |
| F2 | Dev cleanup dan Debug Drawer | teks teknis hilang, error lebih jelas | sedang (score-row pindah ke drawer) |
| F3 | Tata letak meja statis (kit game) | meja baru tanpa gerak | tinggi (selector chip, house rule, hand) |
| F4 | Koreografi | banner, spotlight, reveal berurutan | tinggi (waktu tunggu, kebocoran) |
| F5 | Game juice | tekan taktil, stagger, shake, payout | rendah |
| F6 | Duel klasik dengan kit dan sequencer yang sama | duel klasik ikut bergerak | sedang (`playDuel`, skins, AMS) |

## 2. Strategi E2E (berlaku di semua fase)

### 2.1 Kontrak yang dipertahankan tanpa perubahan

- **`[data-match-phase]`**, `data-referee`, `[data-role="match-status"]`, `.error` di dalam `[data-match-phase]`, dan `[data-balance]` (`scripts/lib/e2e.mjs:105-106`, `e2e-table.mjs:21`).
- **`.table-view[data-table-status][data-table-phase]`**: tetap otoritatif dari store, tidak pernah mengikuti animasi (`e2e-table.mjs:22-23`).
- **`[data-role="table-claim"][data-move]`** untuk klaim lawan (`e2e-table.mjs:25`). Elemen ini hanya ada setelah kedua pihak declare.
- **`.table-view .move-button`** dengan teks DOM huruf kecil, `disabled`, dan catatan "banned" (`e2e-table.mjs:27-28`).
- **Teks tombol:** "Play Liar's Table · 20 RPSC", "Take a seat", "Call the bluff", "Let it stand", "Back to the Arena", "Leave the table".
- **`.verdict`** dengan "You win" / "You lose" / "Draw", serta innerText "Paid out:" yang harus **terlihat** (`e2e-table.mjs:139` memakai `innerText`, yang mengabaikan elemen `hidden`).
- **`.table-view [data-hand]`**: satu per hand yang sudah reveal (`e2e-table.mjs:24`). Atribut ini pindah ke pip HandTrack, jumlahnya tetap sama.

### 2.2 Kontrak yang dipindah (dalam commit yang sama dengan skripnya)

| Sekarang | Dibaca oleh | Setelah | Fase |
| --- | --- | --- | --- |
| score-row "Game session", "Opponent" di HUD | `bothInSession` (`e2e.mjs:122`) lewat `textContent` | score-row yang sama di Debug Drawer (`hidden`, tetap ter-render). Skrip tidak berubah | F2 |
| score-row "House rule" | `e2e-table.mjs:88` (hanya INFO) | `[data-house-rule]` pada plaque | F3 |
| score-row "Your chips" | `e2e-table.mjs:133-134` | `[data-seat="you"][data-chips]` pada PlayerPod | F3 |
| uji kebocoran: `[data-role="match-status"], .table-view .status-line, [data-role="table-claim"]` | `e2e-table.mjs:114` | `[data-role="match-status"], [data-seat="them"], [data-role="table-beat"]`. Pod kamu tidak ikut dibaca, karena kartu milikmu memang terbuka untukmu | F3 (pod), F4 (beat) |

Peringatan dari `UX_AUDIT.md:467` berlaku di sini: kalau teks pindah ke elemen baru tetapi selector uji kebocoran tidak ikut diperbarui, uji itu selalu lulus tanpa memeriksa apa pun. Karena itu, setiap fase yang memindahkan teks meja juga menambah satu cek negatif, yaitu cek bahwa selector uji kebocoran benar-benar menemukan elemen (`length > 0`).

### 2.3 Jebakan klik

`click()` di `scripts/lib/cdp.mjs:161` menggulir elemen ke tengah, lalu mengklik **koordinat** tengahnya lewat CDP. Akibatnya:

- banner, cue, atau overlay apa pun yang menutupi ActionBar akan "memakan" klik, sehingga perlu `pointer-events: none` dan zona yang tidak tumpang tindih;
- tombol yang bergerak (shake, slide) bisa meleset saat diklik, sehingga ActionBar tidak pernah ikut animasi selain umpan balik tekan;
- kontrol yang terlihat tetapi masih "dikunci" oleh sequencer harus benar-benar `disabled`. Dengan begitu, `canPick` (`e2e-table.mjs:27`) menunggu dengan benar, alih-alih mengklik tombol yang belum siap.

### 2.4 Waktu tunggu dan mode motion

- Beat pemblokir paling lama 900 ms (fase) dan 4 s (reveal). Timeout `waitFor` di `e2e-table.mjs` adalah 40–60 s, jadi motion normal tidak membuat tes timeout.
- Helper baru `waitBeatsIdle(page)` di `scripts/lib/e2e.mjs` menunggu `.table-view[data-sequencer="idle"]`. Helper ini dipakai sebelum membaca chip akhir dan verdict.
- `launchChrome({ reducedMotion: true })` di `scripts/lib/cdp.mjs` memakai `Emulation.setEmulatedMedia` dengan `prefers-reduced-motion: reduce`. `e2e-table` dijalankan dua kali: motion normal (membuktikan pacing nyata tidak merusak alur) dan reduced (membuktikan mode aksesibilitas). Flag skrip: `--reduced-motion`.
- `?motion=instant` disediakan untuk run cepat lokal. Bukti utama tetap dari mode normal.

### 2.5 Syarat menjalankan `e2e-table`

- Ketiga app Extend dan cluster NoSQL harus menyala. Keduanya berbiaya, jadi `e2e-table` dijalankan di checkpoint F3, F4, dan F5 saja, bukan di setiap commit. Fase lain diverifikasi lewat unit test, galeri `#__ui`, dan `e2e-match`/`e2e-duel`.
- Saldo uji per 2026-11-27: A 570 dan B 70 RPSC. Setiap run memotong buy-in 20 dari B, dan B selalu kalah di skenario E2E. Jadi B cukup untuk sekitar 3 run. Isi ulang dengan memenangkan Quick Match sebagai user 2 (hadiah `RPS_WIN_REWARD`).
- `e2e-table` belum termasuk `scripts/e2e-all.mjs`. Ia tetap terpisah karena bergantung pada Extend.

## 3. Rincian per fase

### F1 · Fondasi (tanpa perubahan visual)

**Scope file:**
- `docs/adr/010-visual-sequencer-dan-motion-gameplay.md` (baru, format `000-template.md`): keputusan memisahkan presentasi dari state, dial MOTION per permukaan, dan Debug Drawer.
- `.claude/rules/ui-design.md` §1, §4a, §7, §10, plus `docs/DESIGN.md` baris Dial: amandemen dari dokumen 02 §7.
- `apps/client/src/styles/tokens.css`: token peran (dokumen 02 §2) dan token motion (dokumen 02 §3), termasuk blok `prefers-reduced-motion: reduce`.
- `apps/client/src/lib/motion.ts` (baru): `motionMode()` (`normal` / `reduced` / `instant` dari media query + `?motion=`), dan pembacaan durasi dari CSS.
- `apps/client/src/components/game/sequencer.ts` + `sequencer.test.ts` (baru): antrean generik, skip, flush, dan batas ketertinggalan.
- `apps/client/src/table/tableBeats.ts` + `tableBeats.test.ts` (baru): `beatsBetween`, yang memakai `playHand` untuk jumlah antara.
- `scripts/lib/cdp.mjs`: opsi `reducedMotion`. `scripts/lib/e2e.mjs`: `waitBeatsIdle` (belum dipakai).

**Definition of Done:**
- Unit test untuk `beatsBetween` mencakup:
  - view pertama → `[]`;
  - view yang sama dua kali → `[]`;
  - DECLARE→LOCK → `claims_open`;
  - hand baru → sekuens reveal dengan chip antara `[24,16] → [28,12] → [32,8] → [36,4]` (contoh dokumen 03 §4);
  - lompatan dua hand → satu `hand_settled` + satu sekuens penuh;
  - CANCELLED.
- Test sequencer memakai fake timers: urutan, skip, flush saat deadline < 5 s, reset saat session berganti, dan mode instant.
- Tidak ada perubahan pada render: snapshot UI dan galeri sama seperti sebelumnya.

**Verifikasi:**
- `pnpm typecheck`, `pnpm test`, dan `pnpm lint`;
- `node scripts/e2e-all.mjs`;
- kontras token peran: pasangan lama, tetapi dicatat di tabel §2 `ui-design.md`;
- `pnpm scan:secrets`.

### F2 · Dev cleanup dan Debug Drawer

**Scope file:**
- `apps/client/src/components/game/DebugDrawer.tsx` (baru): shortcut Ctrl+Shift+D, `?debug=1`, Escape, dan mengembalikan fokus.
- `apps/client/src/panels/MatchPanel.tsx`: temuan #1–#5 dan #14 (dokumen 01 §3). Score-row Opponent dan Game session pindah ke drawer.
- `apps/client/src/panels/TableView.tsx`: temuan #7 (badge Updating).
- `apps/client/src/table/tableMachine.ts`: `tableHint` diringkas menjadi satu baris aksi, dan `tableRules(view)` dibuat untuk inspect "How this hand works".
- `apps/client/src/table/tableErrors.ts` (baru): `errorCode` → kalimat pemain (dokumen 01 §5), plus tes.
- `apps/client/src/dev/Gallery.tsx`: drawer ditampilkan terbuka di galeri.

**Definition of Done:**
- Tidak ada kata "referee", "AMS", "Lobby", "HTTP", atau ID session di HUD gameplay. Ini dicek dengan unit test render, yang men-grep teks DOM di luar drawer.
- Drawer tertutup secara default. Ctrl+Shift+D membukanya, Escape menutupnya, dan fokus kembali ke pemicu.
- Semua error meja tampil sebagai kalimat dari tabel; pesan mentah hanya ada di drawer.

**Verifikasi:**
- `pnpm typecheck`, `pnpm test`, dan `node scripts/e2e-all.mjs`. `bothInSession` harus tetap membaca baris dari drawer.
- Probe layout di 320 / 375 / 768 / 960 / 1280 di kedua tema.
- Keyboard: buka dan tutup drawer.
- Delivery Gate antislop (core, human, ui, layoutmobile, copywriting).

### F3 · Tata letak meja statis

**Scope file:**
- `apps/client/src/components/pixel-art/sprites.ts`: CHIP, CARD_BACK, dan LOCK. Ini **gerbang persetujuan**: sprite ditampilkan di `#__ui`, dan F3 berhenti sampai user menyetujuinya (R-23).
- `apps/client/src/components/game/`: `TableStage`, `HudStrip`, `HandTrack`, `HouseRulePlaque`, `PhaseMeter`, `PlayerPod`, `ChipStack`, `MoveCard`, dan `ActionBar`, lengkap dengan CSS-nya di `styles/game.css` (baru, diimpor dari `styles.css`).
- `apps/client/src/panels/TableView.tsx`: `TableBoard` disusun ulang menjadi zona (dokumen 03 §2) tanpa gerak. Fixture `dev/tableFixtures.ts` ditambah langkah Call, Reveal, Finished, dan Cancelled.
- `scripts/e2e-table.mjs`:
  - chip dibaca dari `[data-seat="you"][data-chips]`;
  - house rule dari `[data-house-rule]`;
  - uji kebocoran dari pod lawan;
  - cek negatif bahwa selector uji kebocoran menemukan elemen.
- `.claude/rules/ui-design.md` §5 dan §10: baris ikon baru dan kontrak baru.

**Definition of Done:**
- Setiap langkah di dokumen 03 §3 tampil di galeri `#__ui` dalam 5 lebar × 2 tema, tanpa overflow dan tanpa error console.
- Di 320×568, ActionBar terlihat tanpa scroll di setiap langkah.
- Jumlah blok terlihat per fase sesuai target dokumen 01 §4.
- Pip HandTrack minimal 44×44 px dan bisa di-Tab. Plaque terbuka lewat Enter.

**Verifikasi:**
- `pnpm typecheck`, `pnpm test`, dan `node scripts/e2e-all.mjs`;
- `node scripts/e2e-table.mjs` (Extend menyala) dengan 21/21 OK;
- kontras setiap pasangan baru dihitung dengan skrip;
- forced-colors;
- Delivery Gate.

**Catatan pelaksanaan F3 (2026-11-27):**
- Sprite disetujui user, dengan dua perubahan dari dokumen 02 §6: CHIP memakai terracotta (bukan ochre) supaya tidak tertukar dengan koin RPSC, dan CARD_BACK berukuran 12×16 (portrait).
- Pip HandTrack tidak bisa diklik. Huruf W/L/D dan teks `sr-only` menyampaikan hasilnya, sedangkan detail per hand ada di disclosure "Hand history". Karena itu syarat tap target 44 px tidak berlaku untuk pip.
- Baris "Against <nama>" disembunyikan di meja, karena pod lawan sudah memuat namanya.

### F4 · Koreografi

**Scope file:**
- `apps/client/src/panels/TableView.tsx`: `useSequencer` dipasang; board merender snapshot "displayed", dan ActionBar mengikuti `tableStep(store.view)` dengan gerbang beat pemblokir.
- `apps/client/src/components/game/Banner.tsx` dan `FloatingCue.tsx`: spotlight di `PlayerPod`, tombol Skip di `ActionBar`, dan region `[data-role="table-beat"]`.
- `apps/client/src/styles/game.css`: keyframes flip, travel, dan banner dengan `steps()`; semuanya mati di `prefers-reduced-motion: reduce`.
- `scripts/e2e-table.mjs`:
  - `waitBeatsIdle` sebelum membaca chip akhir dan verdict;
  - region beat ikut dibaca uji kebocoran;
  - flag `--reduced-motion`;
  - cek baru: setiap hand menghasilkan `data-beat` `reveal_start` sebelum `hand_settled`.
- Debug Drawer: tampilan antrean (beat aktif, panjang antrean, dan selisih hitung ulang chip).

**Definition of Done:**
- Sekuens reveal contoh dokumen 03 §4 cocok persis di galeri (fixture hand 3: `[24,16]` → `[36,4]`).
- Beat pemblokir ≤ 900 ms (fase) dan ≤ 4 s (reveal); Skip mem-flush ke snapshot akhir.
- Antrean di-flush kalau sisa fase < 5 s.
- Tidak ada move lawan di region beat sebelum `cards_flip`.
- Pembaca layar mendapat paling banyak satu pengumuman per 600 ms.

**Verifikasi:**
- `pnpm test`, termasuk tes integrasi sequencer + board dengan fake timers;
- `node scripts/e2e-table.mjs` dan `node scripts/e2e-table.mjs --reduced-motion`, keduanya 21/21 plus cek beat;
- emulasi reduced-motion manual;
- Delivery Gate.

**Catatan pelaksanaan F4 (2026-11-27):**
- Banner "Liar!" memakai ink terbalik, bukan terracotta, karena terracotta adalah satu-satunya aksen untuk aksi utama.
- Kartu hand yang sedang di-reveal tidak membawa `data-role="table-claim"`.
- Di mode reduced, beat yang membawa teks tertahan selama `--dur-hold` (300 ms), sedangkan beat tanpa teks (`cards_flip`, `hand_settled`) instan. Karena itu cek beat di E2E memakai `stake_transfer`, bukan `hand_settled`.
- Bagian F5 yang sudah ikut masuk F4: shake vonis (satu per hand, hanya area meja) dan flip kartu.

### F5 · Game juice

**Scope file:**
- `apps/client/src/styles/game.css`: tactile press pada `.move-button` dan kartu, stagger grid dan pip, shake Table Center khusus `call_verdict`, dan pip "Thinking" 3 siklus.
- `apps/client/src/components/game/`: stempel verdict meja dan beat `payout` (koin mengalir ke ChipStack lalu ke `[data-balance]`), hanya setelah `settled` atau fallback 6 s.

**Definition of Done:**
- Setiap gerak punya baris tujuan di dokumen 02 §4.
- Tidak ada loop lebih dari 5 s, tidak ada kedip lebih dari 3 Hz, dan paling banyak satu shake per hand.
- ActionBar tidak pernah bergerak selain saat ditekan.
- "Paid out:" tetap terlihat sebagai teks.

**Verifikasi:**
- `node scripts/e2e-table.mjs` di kedua mode;
- probe 5 lebar × 2 tema;
- forced-colors dan reduced-motion;
- Delivery Gate;
- rekaman layar singkat satu meja penuh untuk review user.

**Catatan pelaksanaan F5 (2026-11-27):**
- Efek tekan tidak perlu ditambah, karena tombol dan `.move-button` sudah turun 3 px saat ditekan sejak UI v2.
- Stagger kontrol fase memakai opacity saja, bukan transform, supaya target klik di Action Bar tidak pernah bergeser.
- Pip "Thinking" bergerak 3 siklus (±3,6 s), lalu titiknya diam.
- Pip hand distempel saat hasilnya keluar.
- Stempel verdict meja, dan koin "+N" yang muncul hanya setelah payout dilaporkan Event Handler.
- Audit `document.getAnimations()`: tidak ada animasi tanpa akhir, tidak ada yang lebih dari 5 s, dan tidak ada animasi sama sekali di mode reduced.

### F6 · Duel klasik

**Scope file:**
- `apps/client/src/panels/MatchPanel.tsx`: `MovePicker` dan `VerdictCard` disusun dari `PlayerPod`, `MoveCard`, dan stempel verdict.
- `apps/client/src/match/duelBeats.ts` (baru): beat `opponent_ready`, `clash`, `verdict`, dan `reward` (dokumen 03 §8).
- `scripts/lib/e2e.mjs` (`playDuel`): `waitBeatsIdle` sebelum membaca `.verdict`, dan uji kebocoran yang membaca pod lawan.

**Definition of Done:**
- Teks "Your opponent has chosen" dan `[data-role="opponent-move"][data-skin]` tetap ada, dan `opponent-move` tetap hanya ter-render setelah resolve.
- Headline AMS "Connecting to the match server" tetap ada.

**Verifikasi:**
- `node scripts/e2e-all.mjs`: `e2e-match`, `e2e-duel`, `e2e-skins`, dan cheat-tests;
- `node scripts/e2e-ams.mjs --cloud` kalau fleet dinyalakan (berbiaya, jadi tanyakan user dulu);
- Delivery Gate.

**Catatan pelaksanaan F6 (2026-11-27):**
- `duelBeats.ts` tidak dibuat. Clash klasik memakai CSS bertahap, alasannya di ADR 010 bagian Konsekuensi.
- Kursi duel ada di `panels/DuelSeats.tsx` (`duelSeatStatus`, dengan pip Connecting, Left, dan Not joined yet).
- Status-line "You chose …" dihapus karena kursi kamu sudah menunjukkannya, dan hint tidak lagi menyebut "referee".
- `e2e-ams` cloud tidak dijalankan karena fleet berbiaya. Headline dan `data-referee` tidak berubah.

## 4. Checklist setiap checkpoint

Dari `ui-design.md` §11 dan `CLAUDE.md`:

1. `pnpm typecheck`, `pnpm test`, dan `pnpm lint` hijau.
2. `node scripts/e2e-all.mjs` hijau (dev server berjalan). `e2e-table` di fase F3–F5.
3. Probe 1280 / 960 / 768 / 375 / 320 di Parchment dan Slate: tanpa overflow, status bar ≤ 56 px di ponsel, aksi utama terlihat di 320×568, dan bar bawah tidak menutup konten.
4. Keyboard (Tab, Enter, Escape, Ctrl+Shift+D), forced-colors, dan reduced-motion.
5. Kontras setiap pasangan warna baru dihitung dengan `contrast-check.py`.
6. Laporan Delivery Gate antislop (core + human, ui, layoutmobile, copywriting) dengan bukti per item.
7. `pnpm scan:secrets`, lalu commit kecil, misalnya `feat(ui-overhaul-f1): visual sequencer and motion tokens`.
8. `docs/progress.md` diperbarui. `docs/journal.md` tetap milik user.
