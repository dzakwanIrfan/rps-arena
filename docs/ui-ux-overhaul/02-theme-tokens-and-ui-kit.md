# 02 · Design token, UI kit gameplay, dan aturan motion

Status: rencana, 2026-11-27. Dokumen ini dibangun di atas tema UI v2 yang sudah disetujui (`.claude/rules/ui-design.md`, 8-bit retro muted) dan tidak menggantinya. Semua yang baru di sini adalah **tambahan**: peran semantik untuk warna yang sudah ada, token motion, dan satu kit komponen game.

Design Read: layar permainan untuk dua pemain yang saling menggertak, dalam bahasa layar handheld 8-bit yang pudar dan hangat. Dial **gameplay: ENERGY 2 / RHYTHM 2 / MOTION 3**. **Shell dan layar lain: tetap MOTION 1.**

## 1. Yang dipertahankan apa adanya

| Elemen | Sumber | Catatan |
| --- | --- | --- |
| Palet Parchment/Slate (19 token warna) | `apps/client/src/styles/tokens.css`, `ui-design.md` §2 | tidak ada warna baru |
| Tiga font: Press Start 2P (display), Silkscreen (UI), JetBrains Mono (teks) | `ui-design.md` §3 | font pixel hanya untuk teks pendek ≥ 1 rem |
| Bingkai pixel bertakik `--frame-ring` (3 px), elevasi `--lift` | `tokens.css` | motif identitas, tetap di setiap zona meja |
| Palette swap sebagai cara menunjukkan state | `ui-design.md` §5 | dipakai juga untuk kartu, pod, dan meter |
| Spasi 4 / 8 / 12 / 16 / 24 / 32 / 48 (`--space-1` … `--space-7`) | `tokens.css` | |
| Primitif `components/ui/`: PixelButton, PixelCard, PixelBadge, PixelModal, Field, Notice, RowList, ScoreRow | `ui-design.md` §7 | kit game menyusun primitif ini, tidak menggandakannya |
| Sprite move (ROCK, PAPER, SCISSORS + skin) dan `MoveIcon` | `components/pixel-art/` | kartu move memakai `MoveIcon` yang sama |

## 2. Peran semantik baru di atas palet yang ada

Tidak ada warna baru (R-29: netral + sage + ochre + satu aksen terracotta). Yang ditambahkan hanya **peran**, ditulis sebagai custom property alias di `tokens.css`, supaya komponen game tidak memilih warna sendiri.

| Token peran (usulan) | Nilai | Dipakai untuk | Teks pendamping wajib |
| --- | --- | --- | --- |
| `--role-spotlight` | `var(--terracotta-ink)` (bingkai) | pod yang masih berutang aksi; satu-satunya aksen di meja selain tombol utama | pip "Your move" / "Thinking" |
| `--role-ready` | `var(--sage-ink)` | pod yang sudah bertindak; klaim jujur saat reveal | pip "Ready"; stempel "HONEST" |
| `--role-bluff` | `var(--ochre-ink)` | klaim yang ternyata bohong saat reveal | stempel "BLUFF" |
| `--role-right-call` | `var(--sage-ink)` | call yang benar | banner "Right call" |
| `--role-wrong-call` | `var(--ash-ink)` + palet ash | call yang salah, pihak yang membayar penalti | banner "Wrong call" |
| `--role-urgent` | `var(--ochre-ink)` | Phase Meter di 10 detik terakhir | angka detik tetap tampil |

Aturan:

- Peran tidak pernah disampaikan dengan warna saja. Selalu ada teks, ikon, atau keduanya (`ui-design.md` §2).
- Terracotta tetap satu aksen. Di meja, aksen itu dipakai untuk tombol utama Action Bar dan bingkai spotlight saja. Spotlight dan tombol utama selalu menunjuk aksi yang sama (giliranmu), jadi aksennya tidak bersaing.
- Pasangan yang sudah terukur dipakai ulang: `--terracotta-ink` di `--surface` 5,02 / 6,35; `--sage-ink` 4,63 di bg / 6,87 di surface; `--ochre-ink` 4,64 / 7,85. Pasangan baru apa pun, misalnya teks di atas segmen meter, wajib dihitung dengan `contrast-check.py` sebelum dipakai (`ui-design.md` §2).

## 3. Token motion

Ditulis di `tokens.css` dan di tabel baru `ui-design.md` §4, dalam satu commit (fase F1).

| Token | Nilai | Untuk apa |
| --- | --- | --- |
| `--dur-tap` | 80ms | umpan balik tekan: ledge tombol turun, kartu move "terangkat" |
| `--dur-beat` | 240ms | satu gerak kecil: pip berganti, chip menetap, pod masuk/keluar spotlight |
| `--dur-flip` | 320ms | kartu berbalik (klaim terbuka, lock terbuka saat reveal) |
| `--dur-travel` | 480ms | chip mengalir dari pod ke pod |
| `--dur-banner` | 900ms | banner fase: masuk, tahan, keluar (batas atas sebelum kontrol aktif, lihat dokumen 03 §5) |
| `--dur-hold` | 600ms | jeda dramatis sebelum vonis call |
| `--stagger` | 60ms | jarak antar-elemen dalam satu kelompok (tiga kartu move, pip hand track) |
| `--ease-step` | `steps(4, end)` | easing bawaan gerak gameplay: bertangga, bukan halus, supaya terasa 8-bit |
| `--ease-travel` | `steps(8, end)` | perjalanan chip, sedikit lebih halus karena jaraknya lebih jauh |
| `--shake-amp` | 3px (= `--frame`) | amplitudo screen shake |
| `--shake-dur` | 240ms | durasi screen shake |

Semua durasi dibaca ulang oleh Visual Sequencer lewat `getComputedStyle`, supaya CSS dan antrean JS memakai angka yang sama.

## 4. Aturan motion gameplay (MOTION 3)

**Yang boleh, dan untuk apa** (R-19: setiap gerak punya tujuan UX):

| Gerak | Tujuan | Di mana |
| --- | --- | --- |
| Banner fase masuk dan keluar | memberi tahu bahwa fase berganti dan apa yang diminta | Table Center |
| Flip kartu | mengubah "tersembunyi" menjadi "terbuka" pada saat yang jelas | slot klaim dan lock |
| Chip mengalir antar-pod + floating cue `+4`/`-4` | menunjukkan siapa membayar siapa, berapa, dan karena apa | antara dua pod |
| Spotlight berpindah pod | menunjukkan siapa yang masih berutang aksi | bingkai pod |
| Stagger kartu move dan pip | membaca kelompok sebagai urutan, bukan satu blok | grid move, Hand Track |
| Screen shake | menandai momen paling kritis: vonis call | bingkai Table Center saja |
| Stempel verdict | menutup meja | Table Center |

**Yang tetap dilarang:**

- Loop tanpa akhir. Animasi yang berjalan lebih dari 5 detik wajib berhenti sendiri atau punya kontrol jeda (R-39). Pip "Thinking" bergerak 3 siklus lalu diam.
- Kedip lebih dari 3 kali per detik, dan kilatan terang layar penuh.
- Parallax, animasi saat scroll, dan gerak di shell (status bar, nav, invite tray).
- Gerak pada Action Bar selain umpan balik tekan. Target klik tidak boleh berpindah saat pemain atau E2E akan mengkliknya.
- Shake di luar vonis call atau penalti. Paling banyak satu shake per hand.

**Reduced motion dan mode instan:**

- Di `@media (prefers-reduced-motion: reduce)`, semua durasi menjadi 0 kecuali `--dur-hold`, yang menjadi 300ms supaya urutan masih bisa diikuti. Tidak ada shake, flip, maupun perjalanan chip: state baru langsung tampil, dan banner tampil statis untuk durasi hold.
- `?motion=instant` (dev dan E2E) membuat semua durasi menjadi 0, termasuk hold. Sequencer tetap berjalan, jadi urutan beat dan atribut `data-beat` tetap teruji.
- Gerak hover dan fokus di luar gameplay tetap mengikuti aturan lama (≤ 120 ms, di dalam `prefers-reduced-motion: no-preference`).

**Forced colors:** bingkai spotlight dan stempel memakai `border: 3px solid CanvasText` / `Highlight`. Peran tetap terbaca dari teks pip dan stempel.

## 5. UI kit gameplay (`apps/client/src/components/game/`)

Kit ini dipakai Liar's Table lebih dulu (F3–F5), lalu duel klasik (F6). Setiap komponen menerima data yang sudah jadi. Tidak ada komponen yang memanggil SDK atau store langsung; panel yang menghubungkannya (`ui-design.md` §9).

| Komponen | Props utama | State visual | Atribut data | a11y | Primitif yang dipakai |
| --- | --- | --- | --- | --- | --- |
| `TableStage` | `zones` (children per zona), `shake` | `idle` / `shaking` | `data-stage-beat` | wadah; tidak interaktif | PixelCard (varian raised) |
| `HudStrip` | `hand`, `handsTotal`, `rule`, `deadline` | | | `role="group"` + label | HandTrack, HouseRulePlaque, PhaseMeter |
| `HandTrack` | `hands: {number, result}[]`, `current` | pip: upcoming, current, win, lose, draw | `data-hand` per pip yang sudah reveal (kontrak E2E dipindah ke sini) | setiap pip adalah `<button>` yang membuka inspect hand itu; label "Hand 2: you won" | PixelBadge |
| `HouseRulePlaque` | `rule`, `bannedMove` | NONE tampil redup | `data-house-rule` | `<details>` native: ringkasan = label pendek, isi = `HOUSE_RULE_TEXT` | MoveIcon (untuk banned move) |
| `PhaseMeter` | `deadline`, `totalSeconds` | normal, urgent (≤ 10 s) | `data-urgent` | angka detik untuk pembaca layar, tanpa live region (tidak berdetak di pembaca layar) | `useNow`, `formatDuration` |
| `PlayerPod` | `name`, `side: you/them`, `chips`, `status`, `spotlight`, slot kartu | absent, seated, acting, ready, left | `data-seat="you"/"them"`, `data-chips`, `data-pod-status`, `data-spotlight` | nama sebagai heading kecil; status sebagai teks pip | ChipStack, PixelBadge |
| `ChipStack` | `count`, `delta` | tumpukan 1–4 sprite chip menurut jumlah | `data-chips` | angka selalu tampil sebagai teks | PixelSprite (CHIP baru) |
| `MoveCard` | `move` atau `null`, `face: down/up`, `kind: claim/lock`, `stamp: honest/bluff/null`, `banned` | down (punggung kartu), up, stamped | `data-card-kind`, `data-face`, `data-move` hanya saat face up | kartu tertutup berlabel "Hidden"; `data-role="table-claim"` dipertahankan untuk kartu klaim lawan | MoveIcon, PixelSprite (CARD_BACK baru) |
| `Banner` | `text`, `tone`, `beatId` | in, hold, out | `data-role="table-beat"`, `data-beat` | `aria-live="polite"`; `pointer-events: none`; tidak pernah di atas Action Bar | |
| `FloatingCue` | `from`, `to`, `amount`, `reason` | travel lalu hilang | | `aria-hidden="true"` (isinya sudah diumumkan banner) | |
| `ActionBar` | `step`, handler | satu-satunya zona interaktif | | kontrol native `<button>`; grid move `role="group"` | PixelButton, grid `.move-button` yang ada |
| `DebugDrawer` | `open`, isi debug | hidden, open | `data-debug-open` | `<aside aria-label="Debug">`, Escape menutup | ScoreRow, RowList, PixelButton |

Aturan kit:

- **Kontrak kelas E2E dipertahankan.** `.table-view` tetap menjadi wadah meja dengan `data-table-status` dan `data-table-phase`. `.move-button` dan `.move-button__label` tetap ada di grid ActionBar. `.verdict` tetap ada di stempel verdict.
- **Satu tombol `primary` per layar** (`ui-design.md` §7). Di meja, yang primary adalah "Take a seat". Grid move memakai `.move-button` seperti sekarang. Call/Let it stand adalah tombol biasa, dan spotlight pod menandai bahwa giliranmu.
- **Tap target ≥ 44 px** (R-03). Pip HandTrack di 320 px minimal 44×44; kalau tidak muat, pip dibuat berbaris dua.
- **Inspect, bukan tooltip hover.** Detail sekunder dibuka lewat `<details>` atau tombol yang membuka panel kecil, supaya bisa dipakai dengan keyboard dan sentuhan.

## 6. Aset baru (butuh persetujuan user, R-23)

Semua sprite mengikuti `ui-design.md` §5: data `rows`, maksimal 4 peran warna, material dari tabel yang ada, skala bilangan bulat. Gambar ditampilkan di galeri `#__ui` dan menunggu persetujuan sebelum dipakai di app (fase F3).

| Sprite (usulan) | Ukuran | Material | Relevansi (R-04) |
| --- | --- | --- | --- |
| `CHIP` | 8×8 | ochre + ochre-shade, outline | chip taruhan meja; dibedakan dari `COIN` (RPSC) lewat bentuk bergaris tepi |
| `CARD_BACK` | 16×16 | terracotta-shade + paper-line, outline | punggung kartu: klaim atau lock yang belum terbuka |
| `LOCK` | 8×8 | steel + stone-shade, outline | lock sudah dikunci (pip pod), tanpa menunjukkan isinya |

Stempel HONEST/BLUFF/LIAR! tidak memakai sprite. Bentuknya teks Press Start 2P di dalam bingkai pixel, sama seperti stempel `.verdict` yang sudah ada.

## 7. Usulan amandemen `.claude/rules/ui-design.md` (diterapkan di F1)

Teks usulan, disetujui bersama dokumen ini lalu ditulis ke file aturan di fase F1:

- **§1 Arah, baris Dial:** "Dial: ENERGY 2 / RHYTHM 2. MOTION per permukaan: shell dan layar non-gameplay MOTION 1; permukaan gameplay (kartu Arena saat `in_session` dan `resolved`, termasuk Liar's Table) MOTION 3 menurut §4a."
- **§4 Gerak:** sub-bagian baru "§4a Gerak gameplay" yang berisi tabel token motion (bagian 3 dokumen ini) dan aturan boleh/dilarang (bagian 4). Aturan lama berlaku untuk shell.
- **§5 Pixel art, tabel relevansi ikon:** tiga baris baru (CHIP, CARD_BACK, LOCK) setelah disetujui di galeri.
- **§7 Komponen:** "Kit gameplay di `components/game/` menyusun primitif `components/ui/`; daftar dan aturannya di `docs/ui-ux-overhaul/02-theme-tokens-and-ui-kit.md`."
- **§10 Kontrak E2E:** atribut baru `data-seat`, `data-chips`, `data-house-rule`, `data-beat`, `data-sequencer`, dan `[data-role="table-beat"]`; migrasi score-row "House rule" dan "Your chips" (dokumen 04 §2).

`docs/DESIGN.md` (ringkasan untuk manusia) ikut diperbarui di baris Dial.
