# 02 · Hybrid UX dan koreografi kamera

> **Status:** rancangan, 2026-11-28. Belum ada kode.
>
> - **Hari ini:** Arena sepenuhnya DOM (sprite SVG + keyframes CSS). Tidak ada kamera dan tidak ada canvas.
> - **Rancangan:** satu canvas 3D di bawah HUD DOM, kamera sutradara per fase, dan cue cahaya diegetik. Semua teks dan kontrol tetap DOM.
> - **Bacaan pertama:** bagian 1 (layer), 2 (siapa memegang informasi apa), 6 (state machine kamera), dan 7 (cue cahaya). Bagian 9 dan 10 untuk saat implementasi.

## Kamus kecil

| Istilah | Arti |
| --- | --- |
| slot | Elemen DOM kosong (`.stage-slot`) tempat canvas ditempelkan. Ada dua: `duel` dan `table`. |
| docking | Memindahkan elemen `<canvas>` yang sama ke slot yang sedang tampil, tanpa membuat renderer baru. |
| plate | Versi ringkas Player Pod di mode 3D: avatar, nama, chip, pip, dan kartu kecil, dalam satu baris. |
| anchor | Titik 3D (baki chip, kartu, tengah meja) yang diproyeksikan ke koordinat CSS di slot, supaya DOM bisa menempel di sana. |
| spring teredam kritis | Gerak yang sampai di tujuan secepat mungkin tanpa memantul lewat. |
| trauma | Angka 0 sampai 1 yang menentukan kekuatan shake. Shake = trauma² × batas, lalu meluruh. |
| FOV punch | FOV kamera menyempit sebentar saat benturan, lalu kembali. |
| whip | Kamera berputar cepat ke satu titik dalam satu beat (240 ms). |
| push-in | Kamera maju pelan ke satu titik untuk membangun tegang. |
| breathing | Gerak kamera sangat kecil dan lambat supaya ruang terasa hidup. Hanya di Full. |
| Full / Calm | Setelan Stage motion. Full membolehkan gerak ambient. Calm membuat kamera dan ruang diam di antara beat. |

## 1. Arsitektur layer

Intinya: satu canvas dan satu renderer untuk seluruh app, ditempel ke slot gameplay yang sedang tampil. DOM di atasnya tetap memegang semua teks, angka, dan tombol.

```text
.arena[data-stage="3d"][data-stage-reason="auto"]
└─ PixelCard .arena__card
   ├─ headline [data-role="match-status"], hint                       DOM
   │
   ├─ DUEL KLASIK (in_session dan resolved)
   │  ├─ .stage-slot[data-stage-slot="duel"]  aria-hidden             BARU
   │  │   └─ <canvas>  pointer-events: none                           di-dock StageRuntime
   │  ├─ .duel-seats → dua plate: kamu kiri, lawan kanan              DOM, ringkas
   │  └─ .verdict-card (resolved): .clash-stage tetap ada di DOM (visual disembunyikan),
   │       .verdict, .verdict__moves, .verdict__earned                DOM
   │
   ├─ LIAR'S TABLE
   │  └─ .table-view → .table-hud → .table-felt:
   │       Seat them (plate) → .table-center[data-role="table-beat"][aria-live]
   │                              ├─ .stage-slot[data-stage-slot="table"] aria-hidden   BARU
   │                              └─ .table-banner                    DOM
   │                           → Seat you (plate)
   │
   └─ ActionSlot / .table-actions                                     DOM, tidak pernah tertutup canvas
```

Aturan:

1. **Satu canvas per app.** Canvas dibuat oleh `StageRuntime` dan di-dock ke slot aktif dengan `slot.append(canvas)`.
   - Memindah canvas antar parent dianggap tidak menghapus context-nya (`// VERIFY` dengan probe di Fase 1).
   - Tanpa slot aktif, canvas dilepas ke holder di luar layar dan loop berhenti.
2. **Slot didaftarkan lewat callback ref** (`useStageSlot('duel' | 'table')`), bukan lewat Effect yang memulai sesuatu. Ini pola ADR 013 untuk StrictMode.
3. **Slot duel ada di `MatchPanel`, di luar `VerdictCard`.** `VerdictCard` punya `key` per ronde, jadi slot di dalamnya akan di-mount ulang setiap ronde. Dengan slot di luar, shot kamera bisa mengalir tanpa putus dari `in_session` ke `resolved` dan ke ronde berikutnya.
4. **Slot meja adalah anak `.table-center`.** Live region `[data-role="table-beat"]` tetap di `.table-center`, sementara `aria-hidden` hanya di slot, jadi pengumuman beat tidak ikut tersembunyi. Slot tidak menambah teks, sehingga uji kebocoran yang membaca `textContent` region itu tidak berubah.
5. **`pointer-events: none`** pada slot dan canvas. Klik di Table Center untuk Skip tetap ditangkap elemen DOM-nya.
6. **Tidak ada kontrol di dalam slot.** Ini menjaga aturan zona "hanya ActionBar yang interaktif" (`docs/ui-ux-overhaul/03-liars-table-choreography.md` §2).
7. **Tidak ada teks langsung di atas canvas.** Banner, cue `+N`, dan stempel selalu punya latar token sendiri. Kontras diukur terhadap latar itu, bukan terhadap scene yang berubah-ubah.
8. **Fokus keyboard tidak pernah dipindah oleh stage.** Aturan fokus Action Bar yang sudah ada tetap berlaku.
9. **Satu shake per ronde atau hand, dihitung di kedua layer.** Di mode 3D, `.table-felt--shake` dan shake `.clash-stage` di DOM dimatikan, dan jolt kamera 3D menggantikannya.

## 2. Kepemilikan informasi

Intinya: setiap informasi punya satu pemilik. Angka pasti dan kata selalu DOM. 3D boleh memperlihatkan versi fisiknya, tetapi tidak pernah menjadi satu-satunya sumber.

| Informasi | Pemilik | Yang diperlihatkan 3D | Catatan |
| --- | --- | --- | --- |
| Headline fase, hint | DOM `[data-role="match-status"]` | - | tidak berubah |
| Nama, avatar | DOM plate | zabuton (bantal duduk) di setiap sisi | 3D tidak menulis nama |
| Jumlah chip | DOM `[data-chips]` | tumpukan chip fisik, 1 chip = 1 instance | angka pasti hanya di DOM |
| Klaim (move yang di-declare) | DOM kartu ringkas + `[data-role="table-claim"][data-move]` | kartu terbuka di meja, wajahnya dari sprite yang sama | publik setelah kedua pemain declare |
| Lock milikmu | DOM kartu ringkas di plate kamu | kartu telungkup di sisimu | wajahnya hanya di DOM milikmu |
| Lock lawan | DOM sprite `LOCK` tanpa move | kartu telungkup tanpa wajah | scene tidak pernah menerima isinya (bagian 9) |
| Sisa waktu fase | DOM PhaseMeter (detik) | dupa memendek 10 langkah | PhaseMeter tetap ada |
| House rule, Hand Track | DOM | - | tidak digambar ulang |
| Vonis | DOM `.verdict`, stempel | sisi pemenang lebih terang, yang kalah ke ash | |
| Reward | DOM `.verdict__earned` | koin voxel mendarat setelah `reward.status === 'received'` | R-38 |
| Error dan notice | DOM | tidak ada | sama dengan audio: error tidak dipentaskan |
| Skip | tombol DOM "Skip" | kamera cut ke shot akhir | |
| Status rematch | DOM `[data-rematch]`, pip, tray | lampu di kursi yang harus menjawab | |

Duplikasi kartu itu disengaja (R-31): **kartu DOM adalah catatan yang selalu terbaca di 320 px dan oleh pembaca layar, kartu 3D adalah drama ruangnya.** Keduanya membaca state yang sama, jadi tidak pernah berbeda isi.

## 3. Layout 3D per breakpoint

Intinya: frame 3D **menggantikan** ruang yang sudah ada dan tidak menambah tinggi. Action Bar meja tidak sticky di kode hari ini (`position: sticky` hanya ada di `apps/client/src/styles/shell.css:170` dan `:356`), sehingga di 320×568 setiap piksel tinggi dipertaruhkan.

### 3.1 Aturan tinggi

- Tinggi zona kursi di mode 3D (slot + plate) ≤ tinggi zona kursi di mode flat pada lebar yang sama. Diukur probe, bukan diperkirakan.
- Hari ini `.clash-stage` setinggi 9rem (144 px) di bawah 600 px dan 10rem (160 px) di atasnya (`apps/client/src/styles/game.css:639-645`, `:769-773`). Slot duel memakai tinggi yang sama sebagai titik awal, sehingga kartu hasil tidak bergeser.
- Saat `resolved`, `.clash-stage` di DOM tetap ada untuk E2E, tetapi tingginya 0 dan visualnya disembunyikan (`visibility: hidden`), karena slot yang memerankan clash.

| Lebar | Slot duel | Plate duel | Slot meja (`.table-center`) | Plate meja |
| --- | --- | --- | --- | --- |
| 320-599 | 9rem | dua kolom ringkas di bawah slot (kamu kiri, lawan kanan) | 9rem | satu baris per kursi, kartu kecil 2× |
| 600-959 | 10rem | dua kolom | 11rem | satu baris per kursi |
| ≥ 960 | 14rem | dua kolom | 14rem | satu baris per kursi |

Angka ≥ 600 adalah usulan awal. Fase 3 (duel) dan Fase 5 (meja) mengukurnya dengan probe 320, 375, 768, 960, dan 1280 di kedua tema, lalu memperbaiki tabel ini.

**Terukur di Fase 3 (2026-11-29, duel Quick Match nyata, mode 3D vs flat):**

| Viewport | Zona flat | Zona 3D (slot + plate) | Bawah tombol move flat / 3D | Kesimpulan |
| --- | --- | --- | --- | --- |
| 320×568 | 388 px | 304 px (144 + 160) | 794 / 722 px | 3D lebih rendah dari flat dan tombol move 72 px lebih tinggi. Kedua mode sudah di bawah lipatan sebelum Fase 3 (temuan lama) |
| 768×900 | 204 px | 240 px (160 + 80) | 558 / 606 px | tombol move tetap terlihat |
| 1280×800 | 172 px | 272 px (224 + 48) | 534 / 646 px | tombol move tetap terlihat |

**Terukur di Fase 5 (2026-11-29, galeri `#__ui`, fixture Lock dan Call, kedua tema sama):** tinggi `.table-felt` (dua plate + slot) di mode 3D vs pod penuh flat.

| Viewport | Felt flat | Felt 3D (slot) | Kesimpulan |
| --- | --- | --- | --- |
| 320 | 480 px | 412 px (144) | plate bertumpuk: kepala satu baris, kartu DOM 40 px di baris berikutnya |
| 375 | 448 px | 380 px (144) | sama |
| 768 | 416 px | 316 px (176) | mulai 600 px kepala dan kartu satu baris |
| 960 | 416 px | 364 px (224) | |
| 1280 | 416 px | 364 px (224) | |

Zona meja 3D lebih rendah dari flat di semua lebar, jadi aturan "≤ flat" berlaku penuh untuk meja. Tabel usulan di atas (slot meja 9 / 11 / 14rem) tetap.

- Plate ringkas: kartu `pick` DOM disembunyikan secara visual di mode 3D (tetap ada di DOM untuk E2E dan pembaca layar), karena kartu telungkup ada di meja 3D.
- **Penyesuaian aturan:** "zona 3D ≤ flat" tetap berlaku di bawah 600 px, tempat anggaran 320×568 berlaku. Di 600 px ke atas syaratnya menjadi "tombol move terlihat tanpa scroll", karena memenuhi "≤ flat" di 1280 berarti slot ≤ 124 px (sekitar 62 baris art pixel), terlalu kecil untuk meja.

### 3.2 Sketsa 320 px

```text
Duel klasik (in_session)            Liar's Table (call)
┌──────────────────────────┐        ┌──────────────────────────┐
│ Choose your move.        │        │ Call the bluff or let... │  headline
├──────────────────────────┤        ├──────────────────────────┤
│ ░░░░░ STAGE 3D ░░░░░░░░░ │        │ ●●◐○○  Banned: ✂  ▮▮▮▯ │  HUD
│ ░ kamu ▣ ─meja─ ▣ lawan░ │        │ RPS Tester 2 ◆16 [Ready]│  plate lawan
│ ░░░░░░░░░░░░░░░░░░░░░░░░ │        │ ░░ STAGE 3D: meja POV ░░ │
├────────────┬─────────────┤        │ ░░  [ Liar or not? ]  ░░ │  banner DOM
│ You [Ready]│ Them [Think]│        │ ░░░░░░░░░░░░░░░░░░░░░░░░ │
├────────────┴─────────────┤        │ You ◆24 [Your move]      │  plate kamu
│ [rock] [paper] [scissors]│        ├──────────────────────────┤
└──────────────────────────┘        │ [Call the bluff][Let it] │  Action Bar
                                    └──────────────────────────┘
```

Tata bahasa ruang mengikuti yang sudah dipakai 2D:

- **Duel klasik:** kamu selalu di kiri, lawan di kanan (`docs/rematch-clash-audio/03-japanese-clash-choreography.md` §3). Kamera melihat meja dari samping.
- **Liar's Table:** lawan di atas, kamu di bawah, seperti urutan pod hari ini. Kamera berada di belakang kursimu.

## 4. Mode dan setelan

Intinya: ada tiga sumbu yang tidak saling mencampuri.

- **Stage mode** (`3d` / `flat`): apakah canvas digambar.
- **Stage motion** (`full` / `calm`): apakah gerak ambient boleh.
- **Motion mode** yang sudah ada (`normal` / `reduced` / `instant` dari `lib/motion.ts`): durasi beat.

### 4.1 Urutan keputusan stage mode

Dihitung oleh fungsi murni `decideStageMode(env)`. Rinciannya di dokumen 04 §6.

| # | Kondisi | Hasil | `data-stage-reason` |
| --- | --- | --- | --- |
| 1 | `?stage=flat` atau `?stage=3d` di URL | sesuai URL | `url` |
| 2 | Override E2E `globalThis.__RPS_STAGE__` (disuntik `launchChrome`) | sesuai override | `test` |
| 3 | Setelan pemain "3D stage" mati | flat | `setting` |
| 4 | `forced-colors: active` | flat | `forced-colors` |
| 5 | `navigator.connection.saveData` | flat | `save-data` |
| 6 | Permukaan ini belum di-rollout (duel sampai Fase 4 disetujui, meja sampai Fase 5) | flat | `rollout` |
| 7 | Context WebGL2 gagal dibuat | flat | `no-webgl2` |
| 8 | Renderer software (`SwiftShader`, `llvmpipe`, `Software` di `UNMASKED_RENDERER_WEBGL`), kecuali dipaksa URL atau override | flat | `software-renderer` |
| 9 | Context hilang dua kali di sesi ini | flat | `context-lost` |
| 10 | Selain itu | 3d | `auto` |

Aturan waktu:

- Langkah 7 dan 8 baru bisa diketahui setelah chunk three dimuat dan context dibuat. Karena itu preflight berjalan saat idle setelah sign in.
- Selama preflight belum selesai, mode tetap flat (`pending`).
- **Mode hanya berganti di batas ronde atau hand**, supaya layout tidak melompat di tengah permainan.
- Satu pengecualian: context loss langsung membuat stage flat (dokumen 04 §5).

### 4.2 Stage motion

| Kondisi | Stage motion |
| --- | --- |
| `prefers-reduced-motion: reduce` | `calm`, terkunci. Toggle nonaktif dengan alasan |
| `?motion=instant` | `calm` |
| Setelan "Calm stage" menyala | `calm` |
| Selain itu | `full` |

Matriks perilaku:

| | Motion normal | Motion reduced | Motion instant |
| --- | --- | --- | --- |
| **Full** | beat + ambient (breathing, parallax, lentera, debu) | tidak mungkin (dipaksa Calm) | tidak mungkin |
| **Calm** | beat saja; kamera dan ruang diam di antara beat | cut saja, tanpa shake, punch, atau partikel terbang; hold 300 ms | semuanya 0 |

### 4.3 Penyimpanan dan UI

- **Penyimpanan:** `rps:stage` di localStorage berbentuk `{ v: 1, enabled: boolean, calm: boolean }`, dengan try/catch dan nilai default saat data rusak, seperti `apps/client/src/audio/settings.ts`. Default: `enabled: true`, `calm: false`.
- **Kartu Account "Stage"**, ditaruh setelah kartu "Sound" (`apps/client/src/panels/AccountPanel.tsx:76`), dengan atribut `[data-stage-settings]`:

| Kontrol | Jenis | Kalimat pendamping | Saat tidak tersedia |
| --- | --- | --- | --- |
| "3D stage" | toggle, label tetap + `aria-pressed` | "Draws the table in 3D behind the controls." | nonaktif + "This browser cannot draw the 3D stage, so the table stays flat." |
| "Calm stage" | toggle, label tetap + `aria-pressed` | "Keeps the camera and the room still between moves." | nonaktif + "Your system asks for reduced motion, so the stage stays calm." |

- **Copy:** Inggris, sentence case, tanpa em dash. Alasan teknis (`software-renderer`, `context-lost`) hanya muncul di Debug Drawer.
- **Score-row Debug Drawer**, ditambah di `ArenaDebug` (`apps/client/src/panels/MatchPanel.tsx:188-198`):
  - "Stage" (`3d|flat`);
  - "Stage reason";
  - "Stage state" (`off|loading|running|paused|lost`);
  - "Stage tier";
  - "Stage motion" (`full|calm`);
  - "Art size" (contoh `190×72 @4`);
  - "Frames", "Draw calls", "Geometries", "Textures", "Programs";
  - "Context losses";
  - "Frame p95".

## 5. Camera rig

Intinya: kamera adalah satu shot dasar yang digerakkan spring, ditambah impuls singkat. Gerak ambient hanya boleh di Full.

### 5.1 Shot dasar dan spring

- **Shot** = `{ position, target, fov }`, ditulis relatif terhadap anchor meja (bagian 6).
- **Perpindahan shot** memakai spring teredam kritis (ζ = 1) dengan ω ≈ 5,8 / T. T diambil dari token durasi: `--dur-beat` 240, `--dur-travel` 480, `--dur-banner` 900. Spring dengan ω itu tiba dalam 2% dari tujuan pada waktu T, tanpa memantul.
- **Durasi** dibaca lewat `lib/motion.ts`, sehingga reduced motion otomatis menjadi 0 dan perpindahannya menjadi cut.

### 5.2 Impuls

| Impuls | Kapan | Besar | Durasi | Reduced |
| --- | --- | --- | --- | --- |
| FOV punch | beat `impact` | −3° | menyempit selama `--dur-hitstop` (100 ms), kembali selama `--dur-effect` (560 ms) | tidak ada |
| Trauma shake | benturan clash; `call_verdict` pertama di hand itu (`beat.shake`) | trauma: slash 0,35, smash 0,6, recoil 0,35, seal 0, call 0,5. Batas: rotasi 0,6°, translasi 1 art pixel | luruh dalam `--shake-dur` (240 ms) | tidak ada |
| Whip | `call_verdict`, `reveal_start` | yaw ke target, kecepatan sudut maksimal 120°/s | `--dur-beat` (240 ms) | cut |
| Push-in | `claims_open`, `phase_open` CALL | maju paling banyak 10% jarak | `--dur-banner` (900 ms), lalu ditahan | posisi akhir langsung |

Shake memakai noise ber-seed dari `seedFrom("<sessionId>#<round>")`, jadi kedua layar bergetar sama dan tesnya deterministik.

### 5.3 Ambient (hanya Full)

- **Breathing:** pitch dan yaw ±0,15°, dolly ±0,5%, periode 8 s, fase awal dari seed.
- **Parallax:** posisi mouse di atas `.arena` menjadi yaw/pitch maksimal ±1,5°, dihaluskan spring `--dur-travel`.
  - Hanya `pointerType === 'mouse'`; sentuhan dan gyro tidak dipakai.
  - Kembali ke tengah saat pointer keluar.
  - Selama beat yang memblokir, amplitudonya turun ke 0, supaya tidak melawan koreografi.
- **Lentera dan debu:** dokumen 03 §9.

### 5.4 Batas anti mabuk gerak

- Perubahan FOV paling banyak 4°.
- Kecepatan sudut paling tinggi 120°/s.
- Tanpa roll, kecuali breathing ±0,15°.
- **Kamera diam saat pemain membaca:** `stamps`, `stake_transfer`, `verdict`, dan angka chip yang sedang berubah.
- Tidak ada gerak kamera terus-menerus selain breathing di Full, dan Calm menghentikannya (WCAG 2.2.2 Pause, Stop, Hide).

## 6. Camera State Machine

Intinya: shot dipilih dari state otoritatif dan beat yang sedang tampil. Kamera tidak pernah membaca waktu sendiri.

### 6.1 Duel klasik (side view)

Sistem koordinat: meja memanjang di sumbu X, kursimu di −X (kiri layar), lawan di +X (kanan), dan kamera di +Z menghadap meja.

| Shot | Masuk saat | Framing | Transisi |
| --- | --- | --- | --- |
| `duel_establish` | slot pertama kali tampil di satu session | wide: shoji, lentera, meja, dua zabuton | fade palet 3 langkah, lalu cut |
| `duel_wait` | `in_session`, kedua pemain belum memilih | medium | spring `--dur-beat` |
| `duel_favor_you` / `duel_favor_them` | hanya satu pihak yang masih harus memilih | medium, target bergeser 8% ke kursi itu | spring `--dur-beat` |
| `clash_faceoff` | beat `faceoff` | medium-close di tengah meja | spring `--dur-faceoff` |
| `clash_charge` | beat `charge` | ikut 6% ke arah serangan | spring `--dur-charge` |
| `clash_impact` | beat `impact` | ditahan + FOV punch + shake | impuls |
| `clash_settle` | `settle` sampai `reward` | kembali ke medium | spring `--dur-beat` |
| `duel_sweep` | ronde baru di session yang sama | medium; meja disapu | spring `--dur-beat` |

### 6.2 Liar's Table (POV)

Kamera di belakang kursimu, sehingga lawan tampak di seberang (atas layar).

| Shot | Masuk saat (`tableStep` / beat) | Framing | Transisi |
| --- | --- | --- | --- |
| `table_establish` | meja pertama kali tampil | wide dari belakang kursimu | fade palet 3 langkah |
| `table_pov` | `sit`, `declare`, `declared`, `lock`, `locked`, `called` | POV medium | spring `--dur-beat` |
| `table_claims` | beat `claims_open` | push-in 6% ke tengah meja | spring `--dur-banner` |
| `table_call` | beat `phase_open` CALL, ditahan selama fase call | push-in 10% ke kartu klaim lawan | spring `--dur-banner` |
| `table_reveal` | `reveal_start` sampai `stamps` | overhead kira-kira 60° di atas empat kartu | whip |
| `table_stake` | `stake_transfer` | tetap overhead dan diam, supaya chip bisa dihitung | - |
| `table_tribunal_them` / `table_tribunal_you` | `call_verdict` (nama shot = sisi yang dituduh) | whip ke kartu klaim yang dituduh | whip + shake bila `beat.shake` |
| `table_settle` | `hand_settled` | kembali ke POV | spring `--dur-beat` |
| `table_finished` | `table_finished`, `table_cancelled` | wide; sisi pemenang lebih terang | spring `--dur-banner` |

### 6.3 Interupsi

| Kejadian | Kamera |
| --- | --- |
| Skip | Cut ke shot akhir antrean (`data-stage-transition="cut"`) dan semua impuls dibatalkan |
| Flush karena sisa fase < 5 s | Cut, sama seperti Skip |
| Ketinggalan beberapa hand (`hand_settled` 0 ms) | Tidak ada gerak, langsung shot akhir |
| Arena tersembunyi atau tab di belakang | Loop berhenti. Saat kembali, cut ke shot state sekarang |
| Context loss | Mode flat seketika. Kamera disetel ulang saat restore |

## 7. Cue cahaya diegetik

Intinya: **cahaya adalah petunjuk, warna adalah makna.** Setiap cue punya kembaran teks DOM, kecuali dua cue dekoratif di akhir tabel.

| Cue | Arti | Kembaran DOM | Cahaya dan palet | Durasi | Calm | Reduced |
| --- | --- | --- | --- | --- | --- | --- |
| Kolam lampu gantung di atas kursi | masih harus bertindak | pip "Your move" / "Thinking", bingkai spotlight | +2 langkah ramp di dalam kerucut, warna netral | pindah dalam `--dur-beat`, bertangga 4 | sama | lompat |
| Lampu di tengah meja, redup | keduanya sudah bertindak | tanpa spotlight | netral | `--dur-beat` | sama | lompat |
| Ruang redup saat call | putuskan sekarang | banner "Liar or not?" | lingkungan −1 langkah, key light ke klaim lawan | `--dur-banner`, lalu ditahan | sama | langsung |
| Tribunal | LIAR! | banner `call_verdict` + teks live region | ramp lingkungan dipetakan ke `--mat-terracotta-shade` dan ink dalam 3 langkah (masing-masing 60 ms); key light ke kartu yang dituduh | `--dur-hold` + `--dur-travel` (1080 ms), lalu pulih dalam 3 langkah | sama | ganti seketika, tahan 300 ms |
| Jolt meja | satu-satunya shake di hand itu | `.table-felt--shake` (dimatikan di mode 3D) | trauma 0,5; objek melompat 1 art pixel | `--shake-dur` | sama | tidak ada |
| Lampu rematch | kursi itu harus menjawab tawaran | pip "Wants a rematch", baris tray | kolam lampu di kursi yang harus menjawab | `--dur-beat` | sama | lompat |
| Bara dupa | sisa waktu fase | PhaseMeter | batang memendek 10 langkah; bara `--mat-ochre-hi` di 10 detik terakhir (peran urgent) | per langkah | sama | sama (perubahan bertangga, bukan gerak) |
| Sisi menang / kalah | hasil | stempel, verdict | sisi pemenang +1 langkah; sisi kalah −1 langkah dan dipetakan ke ash | beat `verdict` (320 ms) | sama | langsung |
| Flare benturan | dekoratif | - | kilatan lokal paper 60 ms (cakupan dither 60%), lampu +30% yang meluruh selama `effect` | 60 / 560 ms | sama | tidak ada |
| Denyut lentera | dekoratif | - | lentera ±1 langkah ramp pada pukulan taiko BGM | terus-menerus | mati | mati |

Tribunal memakai `--mat-terracotta-shade` karena itu satu-satunya "merah tua" di palet. Batasnya:

- hanya selama `call_verdict`;
- tidak pernah untuk ambient;
- hanya saat tidak ada aksi utama di layar (kontrol diganti tombol Skip).

Alternatif yang tetap terbuka: ink saja, seperti banner "LIAR!" 2D hari ini yang sengaja "bukan aksen" (progress F4).

## 8. Diegesis dari DOM dan anchor

### 8.1 Event DOM yang menggerakkan dunia

Listener didelegasikan dari `document` dan bersifat pasif, sama seperti hover dan klik di audio director (`apps/client/src/audio/director.ts:205-223`).

| Event | Target | Reaksi 3D | Reduced / Calm |
| --- | --- | --- | --- |
| `pointerover` (mouse) / `focusin` | `.move-button` sebelum memilih | bidak move itu naik 2 art pixel di atas bakimu, dengan outline terracotta | hanya outline |
| `pointerout` / `focusout` | `.move-button` | bidak turun | langsung |
| klik move | `.move-button` | bidak berubah menjadi kartu telungkup yang meluncur ke slotmu (beat `you_acted`, 240 ms) | langsung |
| `pointerover` / `focusin` | "Call the bluff" | rim light di kartu klaim lawan, kamera condong 2% | hanya rim |
| `pointerover` / `focusin` | "Let it stand" | rim light padam | langsung |
| klik "Skip" | tombol Skip | cut ke shot akhir | sama |

- Pemetaan tombol memakai teks `.move-button__label` yang sudah dijaga kontrak E2E, atau atribut `data-move` aditif.
- Hover dari sentuhan diabaikan, karena di layar sentuh hover datang bersamaan dengan klik.

### 8.2 Anchor screen-space

- `StageRuntime` memproyeksikan anchor ke koordinat CSS slot dan menulisnya sebagai custom property di elemen slot.
  - Anchor: baki chip kedua kursi, kartu klaim kedua kursi, tengah meja.
  - Contoh property: `--anchor-you-x`, `--anchor-you-y`, `--anchor-them-x`, `--anchor-them-y`, `--anchor-center-x`, `--anchor-center-y`.
- Kapan ditulis:
  - di awal setiap beat dan saat kamera berhenti;
  - selama kamera bergerak, setiap frame (enam property, murah).
- Cue `+N` dan `.payout-cue` memakai variabel itu untuk menempel di baki yang benar.
- Di mode flat variabel itu tidak ada, sehingga cue kembali ke posisi CSS hari ini.

### 8.3 Kalau suatu hari butuh objek 3D yang bisa diklik

Pola wajibnya adalah tombol DOM proxy:

- `<button>` native diposisikan di atas batas objek hasil proyeksi;
- minimal 44×44 px, `cursor: pointer`, dan nama aksesibel;
- bisa dioperasikan keyboard.

Raycast saja tidak pernah cukup (R-26, R-32, R-39). v1 tidak punya objek seperti ini.

## 9. Kontrak E2E dan keamanan informasi

### 9.1 Atribut baru

| Elemen | Atribut | Nilai |
| --- | --- | --- |
| `.arena` | `data-stage` | `3d` / `flat` |
| `.arena` | `data-stage-reason` | `auto`, `url`, `test`, `setting`, `forced-colors`, `save-data`, `rollout`, `no-webgl2`, `software-renderer`, `context-lost`, `pending` |
| `.stage-slot` | `data-stage-slot` | `duel` / `table` |
| `.stage-slot` | `data-stage-state` | `loading`, `running`, `paused`, `lost` |
| `.stage-slot` | `data-stage-shot` | nama shot di bagian 6 |
| `.stage-slot` | `data-stage-transition` | `cut`, `spring`, `whip`, `none` |
| `.stage-slot` | `data-stage-busy` | `true` selama kamera bergerak atau ada track aktif, `false` saat diam |
| kartu Account | `data-stage-settings` | toggle "3D stage" dan "Calm stage" |

- Helper baru `waitStageIdle(page)` di `scripts/lib/e2e.mjs` menunggu `data-stage-busy="false"`. Polanya sama dengan `waitClashIdle` (`:166`) dan `waitBeatsIdle` (`:185`).
- Slot yang tidak ada dihitung idle.

### 9.2 Kontrak lama yang tetap utuh di mode 3D

- `.clash-stage[data-clash][data-clash-kind][data-clash-winner][data-clash-beat]` tetap ter-render dan diperbarui sequencer. Hanya visualnya yang disembunyikan.
- `e2e-skins` tetap membaca kelas palet di `.clash-actor--them .clash-actor__face svg`.
- `.verdict`, caption, dan `[data-role="opponent-move"][data-skin]` ada sejak frame pertama `resolved`.
- Kontrak meja tetap:
  - `.table-view[data-table-status][data-table-phase][data-sequencer][data-beat]`;
  - `[data-seat][data-chips][data-pod-status][data-spotlight]` (`apps/client/src/components/game/PlayerPod.tsx:38-41`);
  - `[data-card-kind][data-face]` (`MoveCard.tsx:34-35`);
  - `[data-role="table-claim"][data-move]`;
  - `[data-role="table-beat"]`.

### 9.3 Keamanan informasi

- **Duel klasik:** stage director hanya membaca data yang boleh tampil di DOM pada saat yang sama. Move dan skin lawan hanya berasal dari `match.result` setelah `resolved` (ADR 006). Sebelum itu kursi lawan adalah mesh `CARD_BACK` generik, dan tidak ada mesh move lawan yang dibangun atau di-cache.
- **Liar's Table:** stage mengikuti aturan `theirCards()` (`apps/client/src/panels/TableView.tsx:191-198`). Klaim lawan baru tampil setelah kedua pemain declare, sedangkan lock lawan tidak pernah ada di client sebelum reveal, karena wasit memang tidak mengirimnya.
- **Hook debug** `window.__rpsStageDebug` hanya ada di build dev. `sceneSummary()` tidak pernah memuat nama move lawan sebelum resolve atau reveal.
- **Uji kebocoran:**
  - `e2e-stage` punya cek negatif untuk aturan di atas;
  - `e2e-duel --stage 3d` dan `e2e-table --stage 3d` membaca `data-stage-shot` dan `sceneSummary()` untuk kata move.

## 10. Draf amandemen `ui-design.md`

Diterapkan di Fase 1 bersama ADR 015, dalam commit yang sama dengan kodenya.

- **§1 Arah:** dial MOTION per permukaan bertambah satu, "Stage 3D", mengikuti §4b.
- **§4b baru, "Stage 3D (ADR 015)":**
  - **Boleh:**
    - kamera per beat (push-in ≤ 10%, whip 240 ms, FOV punch ≤ 4°);
    - satu trauma shake per ronde atau hand, yang menggantikan shake DOM di mode 3D;
    - kilatan lokal seperti ADR 013;
    - ambient hanya di Full: breathing ±0,15°, parallax mouse ≤ 1,5°, lentera, debu, reaksi BGM.
  - **Kontrol:** setelan Calm adalah kontrol pause untuk semua gerak ambient (WCAG 2.2.2). Reduced motion memaksa Calm dan cut.
  - **Dilarang:**
    - gyro;
    - roll kamera lebih dari 0,15°;
    - gerak kamera selama beat yang sedang dibaca;
    - kilatan layar penuh;
    - lebih dari satu shake per ronde atau hand di kedua layer;
    - teks di WebGL;
    - canvas yang bisa diklik.
- **§5 Pixel art:**
  - bidak 3D adalah voxel dari sprite yang sudah disetujui;
  - ruang dibangun dengan kit prosedural, tanpa aset eksternal;
  - stage baru disetujui lewat kartu galeri "Stage 3D" di `#__ui`.
- **§10 Kontrak E2E:** blok "Stage" berisi atribut bagian 9.1, `waitStageIdle`, override `launchChrome({ stage })`, dan `e2e-stage`.
- **§11 Verifikasi:**
  - palette audit 100%;
  - `e2e-stage`;
  - leak test 20 replay;
  - probe 320×568 di mode 3D;
  - Calm dan reduced motion.
