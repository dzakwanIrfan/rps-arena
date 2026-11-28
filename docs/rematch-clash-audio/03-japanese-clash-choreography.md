# 03 · Koreografi clash gaya Jepang

> **Status:** rancangan, 2026-11-28. Belum ada kode, sprite, atau token baru.
>
> - **Hari ini (F6):** kartu hasil hanya mengatur urutan muncul: dua sprite flip, VS, stempel, lalu baris hadiah, sekitar 1,2 detik (`styles/game.css:575-598`). Tidak ada serangan, benturan, atau efek per hasil.
> - **Rancangan:** satu panggung clash di kartu hasil yang memperlihatkan *kenapa* sebuah move menang: gunting menebas kertas, batu menghantam gunting, kertas menyegel batu, dan dua move sama saling memantul.
> - **Bacaan pertama:** bagian 3 (perspektif), 5 (timeline), dan 6 (storyboard). Bagian 4 dan 10 untuk saat implementasi.
> - **Keputusan user yang berlaku:** tanpa kanji; seri tetap hasil akhir (animasi seri berakhir di stempel "Draw" dan tawaran Play again).

## Kamus kecil

| Istilah | Arti |
| --- | --- |
| anticipation | Ketukan sebelum aksi yang membuat penonton bersiap, misalnya jeda sebelum menebas. |
| ma | Konsep jeda bermakna dalam estetika Jepang. Di sini: 120 ms diam total sebelum serangan. |
| hit-stop | Semua gerak membeku sekitar 100 ms tepat saat benturan, teknik game fighting untuk memberi bobot. |
| impact frame | Frame benturan yang ditandai kilatan singkat di titik tumbukan. |
| knockback | Sprite yang terkena terdorong mundur. |
| speedlines | Garis kecepatan ala manga di belakang yang menyerang. |
| sumi | Tinta hitam kaligrafi. Di sini sapuan pixel berwarna `--ink`. |
| hanko | Stempel nama Jepang. Di sini bingkai ganda pada stempel verdict. |
| ofuda | Jimat kertas yang ditempel untuk "menyegel". Di sini pita kertas dengan coretan abstrak, tanpa aksara. |
| panggung (stage) | Kotak dekoratif `.clash-stage` di dalam kartu hasil tempat clash dipentaskan. |
| beat | Satu ketukan presentasi Visual Sequencer (ADR 010). |
| seeded PRNG | Pembangkit angka acak yang selalu memberi urutan sama untuk seed yang sama. |

## 1. Design Read dan dial

> Reading this as: momen hasil gameplay untuk dua pemain, dalam bahasa 8-bit retro muted dengan panggung arcade Jepang, dial ENERGY 2 / RHYTHM 2 / MOTION 3 (permukaan gameplay).

- MOTION 3 sudah disetujui untuk permukaan gameplay (ADR 010). Shell tetap MOTION 1.
- ENERGY 2 menjaga palet tetap pudar dan hangat (`.claude/rules/ui-design.md` §1). Kesan "bertenaga" datang dari timing, bukan dari warna terang.

Nuansa Jepang dipetakan ke material yang sudah ada. Tidak ada warna baru (R-29).

| Unsur Jepang | Wujud 8-bit muted | Token atau material |
| --- | --- | --- |
| Sapuan tinta sumi | Run pixel dengan lebar tidak rata, tanpa kurva halus | `--ink` |
| Kertas washi | Bidang terang dengan serat pixel | `--mat-paper`, `--mat-paper-line` |
| Kilau bilah katana | Garis diagonal terang berbingkai gelap | `--mat-steel`, `--mat-outline` |
| Stempel hanko | Bingkai ganda pada stempel verdict | `--sage-ink`, `--ash-ink`, `--ochre-ink` (peran verdict yang sudah ada) |
| Ofuda | Pita kertas dengan coretan kuas abstrak | `--mat-paper`, `--ink` |
| Speedlines manga | Garis horizontal 2 px dengan panjang berbeda | `--ink-muted` |
| Hit-stop dan impact frame | Beku 100 ms, kilatan lokal 60 ms | `--mat-paper` |
| Ma | 120 ms tanpa gerak sebelum serangan | token `--dur-ma` |
| Percik logam | Sprite percik kecil | `--mat-ochre-hi`, `--mat-steel` |

Yang tidak dipakai, karena menjadi klise budaya tanpa tujuan: aksara palsu atau acak, kelopak sakura sebagai wallpaper, motif matahari terbit, ikon torii, dan stereotip ninja.

## 2. Amandemen aturan gerak (ADR 013)

Intinya: dua larangan di `ui-design.md` §4a dilonggarkan sebatas panggung clash, dengan batas yang menjaga alasan aslinya.

| Aturan hari ini | Usulan | Alasan | Batas |
| --- | --- | --- | --- |
| Shake hanya untuk vonis call (`ui-design.md:142`) | Juga untuk benturan clash | Permintaan user "screen shake terukur"; benturan berat butuh bobot | Hanya elemen `.clash-stage`, bukan halaman. Maksimal 1 per ronde. Amplitudo `--shake-amp` (3 px; tebasan 2 px). Durasi paling lama `--shake-dur`. Nol di reduced motion. Action Bar tidak pernah ikut bergerak |
| Tanpa kilatan layar penuh (`ui-design.md:138`) | Kilatan lokal di panggung | Menandai titik benturan | Hanya di dalam panggung. Satu kali per ronde, 60 ms, `--mat-paper` dengan opasitas 0,6. Jauh di bawah batas 3 kilatan per detik WCAG 2.3.1. Nol di reduced motion |
| Clash klasik tanpa sequencer (ADR 010, catatan F6) | Clash klasik memakai sequencer modul untuk beat presentasi | Skip, sinkron audio, dan `data-clash-beat` butuh satu sumber ketukan | Elemen yang dibaca E2E tetap ter-render sejak frame pertama `resolved` (bagian 9) |

Token baru di `styles/tokens.css`, dengan nilai reduced di blok `prefers-reduced-motion`:

| Token | Normal | Reduced | Untuk |
| --- | --- | --- | --- |
| `--dur-faceoff` | 280ms | 0ms | panggung terbelah masuk |
| `--dur-ma` | 120ms | 0ms | jeda sebelum serangan |
| `--dur-charge` | 240ms | 0ms | penyerang melesat |
| `--dur-hitstop` | 100ms | 0ms | beku saat benturan (seri: `--dur-hitstop` + 20 ms) |
| `--dur-effect` | 560ms | 0ms | efek khas tiap hasil |
| `--dur-flash` | 60ms | 0ms | kilatan lokal |

Durasi yang sudah ada dipakai ulang: `--dur-flip` 320 (reveal, stempel), `--dur-beat` 240 (settle, hadiah), `--stagger` 60, `--shake-dur` 240, dan `--dur-hold` 600 / 300.

Anggaran: kontrol aktif paling lambat 2,42 detik setelah hasil, di dalam rentang 1,5 sampai 2,5 detik yang diminta dan di bawah batas 4 detik `ui-design.md:143`. Tombol "Skip" tersedia selama clash.

## 3. Tata bahasa perspektif

Intinya: dalam setengah detik pertama pemain harus tahu "aku menyerang" atau "aku diserang". Enam aturan berikut bekerja bersama, dan tidak ada yang bergantung pada warna saja.

1. **Sisi tetap.** Kamu selalu di kiri, lawan di kanan, sama seperti `.duel-seats` di 600 px ke atas dan caption hasil.
2. **Arah serangan.** Sprite pemenang bergerak ke arah yang kalah. Menang berarti kiri ke kanan, kalah berarti kanan ke kiri, dan seri berarti keduanya ke tengah.
3. **Tanda milikmu.** Sprite kamu memakai bingkai terracotta selama clash, bingkai yang sama dengan `.move-button.is-selected`. Ini sesuai aturan aksen "move yang sedang dipilih".
4. **Tanda kalah.** Sprite yang kalah berganti ke palet `px-lose` (ash) tepat di frame benturan.
5. **Framing.** Separuh panggung milik penyerang memakai `--raised` (lebih terang), separuh yang diserang memakai `--sunken`. Speedlines hanya muncul di sisi penyerang.
6. **Kata.** Stempel "You win", "You lose", atau "Draw" dengan warna peran sage, ash, atau ochre.

| Hasil | Penyerang | Arah | Efek mendarat di | Palet sprite kamu di akhir | Stempel |
| --- | --- | --- | --- | --- | --- |
| Kamu menang | kamu (kiri) | kiri → kanan | sprite lawan | asli + bingkai terracotta | "You win" (sage) |
| Kamu kalah | lawan (kanan) | kanan → kiri | sprite kamu | ash + bingkai terracotta | "You lose" (ash) |
| Seri | keduanya | ke tengah | titik tengah | asli + bingkai terracotta | "Draw" (ochre) |

## 4. Anatomi panggung dan teknik render

### 4.1 Struktur DOM

```html
<div class="verdict-card verdict-card--win" data-verdict="win">
  <!-- Decorative: the verdict text and the captions below carry the meaning. -->
  <div class="clash-stage" aria-hidden="true"
       data-clash="playing" data-clash-kind="slash" data-clash-winner="you" data-clash-beat="charge">
    <div class="clash-stage__half clash-stage__half--you">avatar + "You"</div>
    <div class="clash-stage__half clash-stage__half--them">avatar + opponent name</div>
    <svg class="clash-stage__lines">speedlines</svg>
    <div class="clash-actor clash-actor--you is-attacker">PixelSprite</div>
    <div class="clash-actor clash-actor--them">PixelSprite</div>
    <div class="clash-fx">slash, rings, sparks, ofuda, shards</div>
    <div class="clash-flash"></div>
  </div>
  <p class="verdict" role="status">You win</p>
  <div class="verdict__moves">captions, including [data-role="opponent-move"][data-skin]</div>
  <p class="verdict__earned">…</p>
</div>
```

### 4.2 Ukuran

- Tinggi panggung tetap: 9rem (144 px) di bawah 600 px dan 10rem (160 px) di atasnya. Ruangnya sudah dipesan sejak frame pertama, sehingga tidak ada layout shift.
- Sprite memakai skala bilangan bulat 3× (48 px) di semua lebar (Fase 5: satu ukuran supaya jarak serangan dihitung dengan container query `cqw` yang sama). Di 320 px panggung selebar 224 px, cukup untuk dua sprite 48 px, jarak serangan, dan pelat VS (diukur di probe Fase 5).
- Jangkar horizontal dalam persen: kamu 22%, lawan 78%, tengah 50%. Garis lantai di 80% tinggi panggung.

### 4.3 Kenapa DOM + SVG + CSS `steps()`

| Teknik | Keputusan | Alasan |
| --- | --- | --- |
| DOM + SVG pixel + keyframes CSS `steps()` | **dipakai** | Sprite tetap tajam (`crispEdges`, skala bulat); durasi berasal dari token yang sama dengan sequencer; reduced motion cukup mengubah token; E2E membaca DOM; `getAnimations()` bisa mengaudit semuanya; tanpa dependency |
| Canvas 2D | ditolak | Perlu menangani devicePixelRatio sendiri; tidak terlihat oleh E2E, pembaca layar, dan audit animasi; menduplikasi renderer sprite |
| Web Animations API murni | dipakai seperlunya | Hanya untuk `finish()` saat Skip, kalau ternyata perlu. Keyframes tetap di CSS supaya bisa ditinjau di galeri |
| Library animasi | ditolak | Sudah ditolak ADR 010; gerak bertangga sederhana tidak memerlukannya |

### 4.4 `clashScript()` dan sequencer modul

- `apps/client/src/match/clashScript.ts` adalah fungsi murni:

  ```ts
  export function clashScript(input: {
    kind: 'slash' | 'smash' | 'seal' | 'recoil';
    winner: 'you' | 'them' | 'none';
    durations: MotionDurations & ClashDurations; // read from tokens through lib/motion.ts
    seed: number;                                // from "<sessionId>#<round>"
  }): { beats: ClashBeat[]; cues: { cue: CueId; atMs: number }[]; totalMs: number };
  ```

  Fungsi ini diuji tanpa browser: urutan beat sama di semua mode, total normal ≤ 2420 ms, reduced ≤ 300 ms, dan instant 0.
- `apps/client/src/match/clashSequencer.ts` mengikuti pola `table/tableSequencer.ts`: berlangganan ke match store, dan saat `matchKey` baru menjadi `resolved` ia memutar beat dari `clashScript`. Ia tidak pernah menulis ke store.
- Kalau saat hasil datang layar Arena tidak terlihat (`hidden`) atau tab tersembunyi (`document.hidden`), sequencer langsung menampilkan frame akhir. Elemen `hidden` tidak menjalankan animasi CSS, jadi memainkan clash tanpa penonton tidak ada gunanya. Audio hanya memutar stinger (dokumen 04).
- `ClashStage` merender `useSequencer(clashSequencer)` dan menulis `data-clash-beat`.
- Aman untuk StrictMode: tidak ada Effect yang memulai clash. React hanya merender state sequencer, jadi siklus setup dan cleanup tambahan di dev tidak memutar clash dua kali.

### 4.5 Partikel deterministik

- Seed berasal dari hash `"<sessionId>#<round>"` dan diberikan ke PRNG kecil (mulberry32). Kedua layar melihat percikan yang sama, dan tes tetap stabil.
- Setiap partikel adalah satu elemen dengan custom property inline (`--dx`, `--dy`, `--delay`, `--frame`). Satu keyframe bersama membaca nilai itu, jadi tidak ada CSS yang dibuat saat runtime.

### 4.6 Aturan ketajaman pixel

- Translasi selalu kelipatan pixel sprite dan memakai `steps()`.
- Sprite tidak pernah di-`rotate` atau di-`scale` pecahan. Pose miring atau patah adalah frame sprite yang digambar sendiri.
- Shockwave memakai tiga frame cincin yang sudah digambar, bukan `scale` halus.
- Tanpa `filter`, `blur`, `drop-shadow`, glow, dan gradien.

## 5. Timeline global (motion normal)

t = 0 adalah frame pertama `resolved`. Semua angka berasal dari token, sehingga perubahan token menggeser timeline secara konsisten.

| Beat | Mulai (ms) | Durasi (ms) | Token | Yang terlihat | Tujuan | Cue audio (dokumen 04) |
| --- | --- | --- | --- | --- | --- | --- |
| `faceoff` | 0 | 280 | `--dur-faceoff` | Dua separuh panggung masuk dalam 2 langkah; avatar dan nama; kedua aktor masih kartu tertutup (`CARD_BACK`) | Siapa di mana | `hyoshigi-double` |
| `reveal` | 280 | 320 | `--dur-flip` | Kedua kartu flip menjadi move (milik lawan + 60 ms stagger) | Tersembunyi menjadi terbuka | `card-flip` ×2, `taiko-riser` (berhenti tepat di 600) |
| `ma` | 600 | 120 | `--dur-ma` | Diam total | Mata membaca kedua move dulu | (hening, supaya benturan terdengar lebih keras) |
| `charge` | 720 | 240 | `--dur-charge` | Penyerang melesat dalam 4 langkah, speedlines di belakangnya | Siapa menyerang siapa | `charge-whoosh` |
| `impact` | 960 | 100 | `--dur-hitstop` | Beku; kilatan lokal 60 ms; frame benturan | Momen keputusan wasit | `impact-core` + transien hasil |
| `effect` | 1060 | 560 | `--dur-effect` | Efek khas hasil (bagian 6) | Kenapa move itu menang | SFX hasil |
| `settle` | 1620 | 240 | `--dur-beat` | Serpihan diam di lantai; yang kalah ash | Kembali ke gambar diam yang terbaca | |
| `verdict` | 1860 | 320 | `--dur-flip` | Stempel hanko masuk, sapuan tinta di bawahnya | Kata wasit | stinger menang/kalah/seri |
| `reward` | 2180 | 240 | `--dur-beat` | Baris hadiah dan kontrol muncul (opacity saja) | Apa yang didapat, langkah berikutnya | `coin-chime` bila hadiah diterima |

Kontrol aktif di 2420 ms. Untuk seri, `impact` 120 ms dan `effect` 540 ms, sehingga totalnya tetap 2420 ms.

## 6. Storyboard per hasil

Setiap tabel menulis waktu dari sudut "penyerang" dan "yang diserang". Untuk perspektif kalah, sisi kiri dan kanan ditukar menurut tabel bagian 3.

### 6.1 Gunting > kertas · tebasan (`slash`)

Gunting menutup bilahnya tepat di titik benturan, dan tebasan diagonal membelah kertas menjadi dua.

| t (ms) | Penyerang (gunting) | Yang diserang (kertas) | FX | Shake / kilatan |
| --- | --- | --- | --- | --- |
| 720-960 | Melesat 4 langkah sampai 24 px dari kertas | diam | 6 speedlines di belakang gunting | |
| 960 | Frame berganti ke `SCISSORS_CLOSED` | diam (beku) | Garis `SLASH` muncul penuh, diagonal kiri atas ke kanan bawah | kilatan 60 ms |
| 1060 | Mundur 4 px | Diganti `PAPER_CUT_A` (potongan kiri atas) dan `PAPER_CUT_B` (kanan bawah) | `SLASH` memudar dalam 3 langkah sampai 1300 | shake 2 px, 160 ms |
| 1060-1620 | diam | A naik 4 px lalu jatuh 24 px dalam 6 langkah, bergoyang 2 px; B bergeser 3 px lalu jatuh 20 px | 6 serpih kertas (seeded) terlempar lalu jatuh | |
| 1620 | Frame kembali ke `SCISSORS` | Dua potongan diam di lantai, palet ash | | |

Gambar diam akhir: gunting berdiri di sisi yang diserang, dua potongan kertas tergeletak di lantai.

### 6.2 Batu > gunting · hantaman (`smash`)

Batu melompat berat ke atas gunting. Gelombang kejut dan percik logam menandai benturan, lalu gunting patah terpental.

| t (ms) | Penyerang (batu) | Yang diserang (gunting) | FX | Shake / kilatan |
| --- | --- | --- | --- | --- |
| 720-960 | Lompatan: naik 12 px dalam 2 langkah, lalu turun ke atas gunting dalam 2 langkah | diam | 4 speedlines pendek | |
| 960 | Mendarat, beku | Beku | `RING_1` di titik benturan | kilatan 60 ms |
| 1060-1300 | diam | Diganti `SCISSORS_BROKEN`, terpental 16 px menjauh dalam 4 langkah lalu turun 4 px | `RING_2` (1060-1180) lalu `RING_3` (1180-1300); 8 percik logam `SPARK_S`/`SPARK_L` memancar (seeded) | shake 3 px, 240 ms |
| 1300-1620 | diam | diam | 4 `SHARD` batu naik lalu jatuh; percik memudar | |
| 1620 | Batu menempati bekas posisi gunting | Gunting patah diam, palet ash | | |

Gambar diam akhir: batu di posisi yang diserang, gunting patah tergeletak 16 px di belakangnya.

### 6.3 Kertas > batu · segel ofuda (`seal`)

Kertas melayang tenang, berubah menjadi dua pita ofuda yang membungkus batu, lalu tekanan bergerak ke dalam. Tanpa shake: kemenangan kertas digambarkan sebagai kekuatan yang meredam, kontras dengan hantaman batu.

| t (ms) | Penyerang (kertas) | Yang diserang (batu) | FX | Shake / kilatan |
| --- | --- | --- | --- | --- |
| 720-960 | Melayang dengan 2 ayunan ±2 px, tanpa speedlines | diam | Di 900 ms dua `OFUDA` lepas dari tepi kertas | |
| 960 | Kertas lenyap menjadi pita | Beku | Bingkai persegi hanko menutup batu satu frame | tanpa kilatan |
| 1060-1400 | | diam | Pita 1 menyilang kiri atas ke kanan bawah (3 langkah); pita 2 menyilang kiri bawah ke kanan atas (3 langkah, +120 ms) | tanpa shake |
| 1400 | | Diganti `ROCK_SEALED` | | |
| 1400-1620 | | diam | Cincin tekanan ke dalam: `RING_3`, `RING_2`, `RING_1` | |
| 1620 | | Batu tersegel, palet ash | | |

Gambar diam akhir: batu terbungkus dua pita kertas. Kalau kertas itu milikmu, bingkai terracotta pindah ke bingkai hanko di sekitar segel, karena segel itulah move-mu.

### 6.4 Seri · benturan balik (`recoil`)

Kedua move bertemu di tengah, membeku sedikit lebih lama, lalu saling memantul mundur. Tidak ada yang berganti ke ash.

| t (ms) | Kiri | Kanan | FX | Shake / kilatan |
| --- | --- | --- | --- | --- |
| 720-960 | Melesat 3 langkah ke tengah | Melesat 3 langkah ke tengah | speedlines di kedua sisi | |
| 960-1080 | Beku | Beku | `RING_1` di tengah | kilatan 60 ms |
| 1080-1620 | Terdorong mundur 12 px dalam 3 langkah, memantul 2 px di akhir | sama, arah berlawanan | 6 partikel sesuai material: `SHARD` batu (rock), serpih kertas (paper), `SPARK_S` baja (scissors) | shake 2 px, 160 ms |
| 1620 | Kembali di jangkar | Kembali di jangkar | | |

Setelah stempel "Draw" (ochre), status line di bawahnya berbunyi "Draw. Play again to settle it." (dokumen 02 bagian 8.2).

### 6.5 Skin

- Skin palette swap (gold, moss, map, leaf, garden, gold scissors) memakai frame turunan yang sama (`PAPER_CUT_A/B`, `SCISSORS_CLOSED`, `SCISSORS_BROKEN`, `ROCK_SEALED`) dengan kelas paletnya.
- Tiga skin bergambar sendiri (GEODE, PLANE, CLAW) tidak punya frame turunan di rangkaian ini. Mereka memakai efek overlay saja (garis `SLASH`, pita `OFUDA`, cincin, dan percik) di atas sprite skin yang berganti ke ash. Frame khusus untuk ketiganya bisa ditambah nanti lewat galeri.
- Skin kedua pemain diambil dari `result.skins`, yang baru ada setelah resolve (ADR 006). Panggung baru di-mount saat `resolved`, jadi tidak ada kebocoran.

### 6.6 Catatan implementasi Fase 7 (2026-11-28)

Storyboard di atas tetap acuannya. Bagian yang berbeda di kode, beserta alasannya:

- **Partikel smash 10, bukan 12.** 3 `SPARK_L`, 3 `SPARK_S`, dan 4 `SHARD`, karena batas 10 partikel per clash (bagian 4.5 dan 10) lebih penting daripada angka di tabel 6.2. Slash 6 serpih kertas, seri 6 partikel material, seal tanpa partikel.
- **Partikel terbang 420 ms dalam 6 langkah** (bukan `--dur-travel` 480 ms), jadi semuanya hilang sebelum settle di 1620 ms. Custom property `--frame` tidak dipakai; satu keyframe membaca `--dx`, `--dy`, dan `--delay`.
- **Potongan kertas jatuh 14-16 px**, bukan 20-24 px, karena lantai panggung hanya 20 px di bawah sprite. Gunting tidak mundur 4 px setelah menebas; bilahnya merapat selama hit-stop dan effect, lalu terbuka lagi di 1620 ms.
- **Segel:** ofuda lepas di awal effect (1060 ms), bukan 900 ms, sehingga kertas tetap utuh selama charge. Bingkai hanko satu frame di 960 ms tidak dibuat; bingkai terracotta milikmu langsung pindah ke batu tersegel (gambar diam akhir sama). Cincin tekanan ke dalam berjalan 1220-1540 ms (`RING_3`, `RING_2`, `RING_1`, masing-masing 120 ms), bersamaan dengan batu tersegel muncul di 1400 ms, supaya selesai sebelum settle.
- **Kilatan dan potongan "tampil sesaat"** (bintang benturan, cincin, gunting merapat) memakai animasi tanpa `fill`. Dengan `fill: both` dan keyframe bertangga, Chrome menahan nilai terakhir yang terlihat, sehingga kilatan 0,6 tertinggal di panggung sampai clash selesai. Probe menemukan ini di galeri; setelah perbaikan kilatan terukur satu frame.
- **Forced colors:** kilatan tidak dirender, karena browser mewarnainya ulang menjadi warna sistem yang pekat.

## 7. Aset pixel baru (disetujui di Fase 6, R-23)

Semua sprite mengikuti format `rows` dengan paling banyak 4 peran warna dan hanya memakai material yang sudah ada.

| Sprite | Ukuran | Material | Dipakai di | Relevansi (R-04) |
| --- | --- | --- | --- | --- |
| `PAPER_CUT_A`, `PAPER_CUT_B` | 16×16 masing-masing | paper, paper-line | tebasan | Dua potongan dari sprite PAPER, garis potong diagonal |
| `SCISSORS_CLOSED` | 16×16 | steel, terracotta | tebasan | Bilah menutup saat memotong |
| `SCISSORS_BROKEN` | 16×16 | steel, terracotta, ash-shade | hantaman | Satu bilah bengkok, gagang retak |
| `ROCK_SEALED` | 16×16 | stone, paper | segel | Batu dengan dua pita kertas menyilang |
| `OFUDA` | 6×16 | paper, ink | segel | Pita kertas dengan tiga coretan kuas abstrak, tanpa aksara |
| `SLASH` | 20×20 | steel, outline | tebasan | Garis tebasan diagonal 2 px berbingkai |
| `SPARK_S`, `SPARK_L` | 3×3, 5×5 | ochre-hi, steel | hantaman, seri | Percik logam |
| `SHARD` | 3×3 | stone, stone-shade | hantaman, seri | Serpih batu |
| `RING_1`, `RING_2`, `RING_3` | 16×16, 24×24, 32×32 | paper, outline | hantaman, segel, seri | Gelombang kejut bertangga |
| `IMPACT_STAR` | 12×12 | paper, ochre-hi | kilatan lokal | Bintang benturan di titik tumbukan |
| `INK_SWASH` | 48×6 | ink | stempel verdict | Sapuan kuas di bawah stempel |

Proses persetujuan sama dengan CHIP, CARD_BACK, dan LOCK di F3: semua sprite tampil di `#__ui` (SpriteSheet dan demo clash) di kedua tema, lalu user menyetujui sebelum dipakai di Arena. Sprite yang belum disetujui tidak masuk ke Arena.

## 8. Mode reduced dan instant

| Aspek | Normal | Reduced (`prefers-reduced-motion: reduce`) | Instant (`?motion=instant`) |
| --- | --- | --- | --- |
| Faceoff, charge, effect | bergerak | tanpa gerak | tanpa gerak |
| Reveal | flip 320 ms | langsung terbuka | langsung terbuka |
| Hit-stop, kilatan, shake, partikel | ada | tidak ada | tidak ada |
| Jeda sebelum stempel | timeline penuh | hold 300 ms | 0 |
| Kontrol aktif | 2420 ms | sekitar 300 ms | 0 |
| Gambar yang terlihat | animasi lalu gambar diam akhir | langsung gambar diam akhir (bagian 6) | langsung gambar diam akhir |

Urutan beat dan atribut data sama di ketiga mode. Hanya durasinya yang berubah, sehingga E2E tidak perlu bercabang.

## 9. Kontrak E2E dan aksesibilitas

- **Tetap ada sejak frame pertama `resolved`:** `.verdict` dengan teksnya, caption `.verdict__move`, dan `[data-role="opponent-move"][data-skin]` (`ui-design.md` §10). Elemen-elemen itu boleh tidak terlihat sampai beat `verdict`, tetapi tetap ada di DOM. `e2e-match`, `e2e-duel`, dan `e2e-skins` tidak perlu menunggu animasi.
- **Atribut baru:** `.clash-stage[data-clash="playing|done"][data-clash-kind="slash|smash|seal|recoil"][data-clash-winner="you|them|none"][data-clash-beat]`, ditambah helper `waitClashIdle(page)` di `scripts/lib/e2e.mjs` (menunggu `data-clash="done"`, pola yang sama dengan `waitBeatsIdle`).
- **Pembaca layar:** panggung memakai `aria-hidden="true"`. `.verdict` (`role="status"`) mengumumkan hasil di frame pertama, sehingga pengguna pembaca layar tidak menunggu animasi.
- **Skip:** selama clash, slot 1 Action Bar berisi tombol "Skip" (`PixelButton` ghost), mengikuti pola meja di F4. Skip memanggil `skipClash()`, dan kontrol rematch muncul di slot yang sama sehingga fokus tidak hilang.
- **Pointer:** panggung memakai `pointer-events: none`. Tidak ada div yang bisa diklik (R-39).
- **Forced colors:** bingkai panggung dan stempel memakai `border: 3px solid CanvasText`, dan hasil tetap terbaca dari teks.
- **Tanpa kebocoran:** panggung, sprite lawan, dan `data-clash-kind` baru ada saat `resolved`. Sebelum itu tidak ada satu pun atribut yang menyebut move lawan.

## 10. Performa dan audit gerak

- Yang dianimasikan hanya `transform`, `opacity`, dan `clip-path` (pada elemen dekoratif yang tidak bisa difokus).
- Paling banyak 32 elemen bergerak sekaligus (percik paling banyak 10).
- Tinggi panggung tetap, jadi layout tidak bergeser (setara R-40 untuk ruang yang dipesan).
- `will-change: transform` hanya pada dua aktor selama `playing`, dan dilepas saat `done`.
- Probe Chrome per fase memeriksa `document.getAnimations()`: tidak ada animasi lebih dari 5 detik, tidak ada yang masih berjalan setelah `data-clash="done"`, dan nol animasi di reduced motion.
- Jumlah frame yang terlewat hanya dilaporkan kalau benar-benar diukur (performance trace Chrome dengan CPU throttle 4×). Kalau tidak diukur, laporan menulis "tidak diukur".

## 11. Gerak dan tujuannya (R-19)

| Gerak | Tujuan | Di mana | Reduced |
| --- | --- | --- | --- |
| Panggung terbelah masuk | Menetapkan siapa di kiri dan kanan sebelum hasil | panggung | tidak ada |
| Flip kartu | Tersembunyi menjadi terbuka | aktor | tidak ada |
| Ma | Memisahkan "melihat move" dari "melihat hasil" | seluruh panggung diam | tidak ada |
| Charge + speedlines | Siapa menyerang siapa | penyerang | tidak ada |
| Hit-stop + kilatan lokal | Menandai momen keputusan | panggung | tidak ada |
| Tebasan, hantaman, segel, pantulan | Mengajarkan aturan: kenapa move itu menang | yang diserang | gambar diam akhir |
| Shake panggung | Bobot benturan (terkuat untuk batu, nol untuk segel) | panggung saja | tidak ada |
| Settle | Kembali ke gambar diam yang terbaca | serpihan | gambar diam akhir |
| Stempel hanko + sapuan tinta | Kata wasit | stempel | muncul setelah hold 300 ms |
| Hadiah dan kontrol | Apa yang didapat dan langkah berikutnya | baris hadiah, Action Bar (opacity saja) | langsung |

Yang sengaja tidak ada: goyangan ikon dengan `scale(1.2)`, fade-up untuk semua elemen, loop, dan gerak di shell.

## 12. Demo galeri `#__ui`

Kartu "Clash choreography" di galeri dev:

- sembilan demo: tiga hasil menentukan × dua perspektif (kamu menang, kamu kalah), ditambah tiga seri (rock, paper, scissors);
- tombol putar ulang dan Skip, serta pilihan mode normal, reduced, dan instant;
- pilihan skin (satu palette swap, satu skin bergambar sendiri) dan kedua tema;
- dipakai untuk persetujuan sprite (Fase 6) dan tinjauan koreografi (Fase 7), serta screenshot untuk laporan Delivery Gate.
