# 01 · Studi game dan visi 3D

> **Status:** rancangan, 2026-11-28. Belum ada package yang dipasang dan belum ada kode yang berubah.
>
> - **Hari ini:** bagian 1 menjelaskan yang sudah berjalan di repo. Setiap klaim menunjuk file dan baris.
> - **Rancangan:** bagian 2 sampai 4 (visi 3D), dirinci di dokumen 02 sampai 05.
> - **Bacaan pertama:** bagian 2 (momen emosi), 3 (ide terpilih), dan 4.3 (keputusan stack). Bagian 1 boleh dibaca cepat kalau kamu sudah hafal codebase-nya.

Keputusan user yang membingkai rangkaian ini (2026-11-28):

- antislop mode DURING;
- arah visual **pixel-3D bertinta**;
- amandemen gerak "Stage 3D" dengan setelan Full/Calm;
- duel klasik dibangun sebelum Liar's Table.

> Reading this as: permukaan gameplay game client web (duel 1v1 dan meja bluff) untuk pemain dan satu developer yang belajar AGS, dalam bahasa pixel-3D bertinta 8-bit retro muted, dial ENERGY 2 / RHYTHM 2 / MOTION 3, ditambah Stage 3D dengan setelan Full/Calm.

## Kamus kecil

| Istilah | Arti di rangkaian ini |
| --- | --- |
| stage 3D | Lapisan canvas WebGL yang menggambar ruang meja di belakang HUD DOM. Dekoratif (`aria-hidden`), tidak bisa diklik. |
| flat | Mode tanpa WebGL: UI 2D hari ini, persis seperti sekarang. Sekaligus menjadi fallback. |
| art pixel | Satu pixel "besar" tempat scene dirender, misalnya 2×2 CSS px. Gambar kecil itu lalu diperbesar dengan skala bulat. |
| palette-locked | Setiap pixel yang keluar dari pipeline dipaksa menjadi salah satu warna `tokens.css`. |
| ramp | Deret 2 sampai 4 warna dari gelap ke terang untuk satu material. Contoh batu: `--mat-stone-shade`, `--mat-stone`, `--mat-stone-hi`. |
| dither Bayer | Pola ambang 4×4 yang mencampur dua warna ramp bertetangga, sehingga gradasi terlihat tanpa membuat warna baru. |
| voxel | Kubus kecil. Satu pixel sprite 16×16 menjadi satu kolom voxel. |
| diegetic | Petunjuk yang ada di dalam dunia (lampu, dupa, kartu di meja), bukan di HUD. |
| shot | Posisi, target, dan FOV kamera untuk satu momen permainan. |
| hit-stop | Beku singkat saat benturan: 100 ms (`--dur-hitstop`). |
| koma | Animasi "on twos": pose objek berganti 12 kali per detik, sementara kamera tetap halus 60 fps. |
| render on demand | Loop render hanya berjalan selama ada yang bergerak. Saat diam, GPU tidak bekerja. |
| context loss | Browser mencabut context WebGL (GPU reset, memori habis, tab dibuang). App harus menanganinya. |
| SwiftShader | Renderer software milik Chrome. Dipakai Chrome headless saat tidak ada GPU. |

## 1. Game hari ini

Intinya: RPS Arena sudah memisahkan *apa yang benar* (store dan wasit) dari *apa yang sedang ditampilkan* (sequencer dan DOM). Stage 3D bisa menjadi pembaca ketiga dari sumber yang sama, berdampingan dengan DOM dan audio, tanpa menyentuh game logic.

### 1.1 Tiga cara bermain

| Mode | Wasit | Alur | Angka yang dipakai stage 3D |
| --- | --- | --- | --- |
| Quick Match / Private Duel | backend Fastify atau dedicated server AMS (ADR 007) | Kedua pemain memilih move, wasit memutuskan, lalu kartu hasil memutar clash | 9 beat, 2420 ms, kontrol kembali di 2180 ms (`apps/client/src/match/clashScript.ts:17`, `:63`) |
| Rematch | wasit yang sama, session yang sama (ADR 012) | "Play again" memulai ronde berikutnya tanpa matchmaking | tawaran 15 s, ronde dihitung penuh |
| Liar's Table | Service Extension `rps-liars-table` (ADR 009) | Best of 5. Setiap hand punya Declare, Lock, dan Call/Pass, masing-masing 30 s. Kedua pemain bertindak **bersamaan** | buy-in 20 RPSC menjadi 20 chip, stake 4, penalti call 4, 60 s untuk duduk (`packages/shared/src/liars.ts:7-15`) |

Liar's Table tidak mengenal giliran. Pertanyaan yang dijawab spotlight adalah "siapa yang masih berutang aksi di fase ini" (`docs/ui-ux-overhaul/03-liars-table-choreography.md` §1). Stage 3D harus menjawab pertanyaan yang sama, bukan menciptakan giliran palsu.

### 1.2 Presentasi terpisah dari state

```text
store (otoritatif)               sequencer (presentasi)                 pembaca
matchStore ──resolved────►  clashSequencer ──beat──► ClashStage [data-clash-beat]   + audio director
tableStore ──view baru───►  tableSequencer ──beat──► TableBoard [data-beat]
                                                     (rancangan) stage director ──► StageRuntime (WebGL)
```

- **Sequencer generik** (`apps/client/src/components/game/sequencer.ts:49`) memutar beat satu per satu dan tidak pernah menulis ke store.
- **`clashSequencer.ts`:**
  - berlangganan ke match store (`apps/client/src/match/clashSequencer.ts:41`);
  - mengekspor `getClashStage`, `subscribeClash`, dan `getClashCue` (`:74-78`);
  - langsung menampilkan frame akhir kalau Arena tersembunyi atau tab di belakang (`watched()`, `:36`).
- **`tableSequencer.ts`:**
  - me-flush antrean kalau sisa fase di bawah 5 detik (`apps/client/src/table/tableSequencer.ts:17`);
  - hanya mengekspor `skipBeats` dan `useTableStage` (`:44-46`). Stage 3D butuh `getTableStage` dan `subscribeTableStage` sebagai ekspor aditif.
- **Beat meja:**
  - 13 jenis (`apps/client/src/table/tableBeats.ts:19-32`);
  - urutan reveal mengikuti `playHand` (`:117`);
  - teks beat dari `beatText` (`:191`), yang sejak awal tidak pernah menyebut lock lawan sebelum `cards_flip`.
- **Durasi** hanya berasal dari token CSS. `lib/motion.ts` membacanya (`apps/client/src/lib/motion.ts:98`) dan menurunkan mode `normal` / `reduced` / `instant` (`:71`).
- **Partikel clash** deterministik: `seedFrom("<sessionId>#<round>")` + mulberry32, paling banyak 10 (`clashScript.ts:117`, `:128`). Kedua layar melihat percikan yang sama.

### 1.3 Audio (ADR 014)

- **`AudioManager`:**
  - satu-satunya pemegang `AudioContext`;
  - graph bus SFX, room, BGM, duck, master, limiter, dan meter `AnalyserNode` dengan fft 2048 (`apps/client/src/audio/audioManager.ts:192-194`);
  - singleton `audio` (`:509`).
- **Director:**
  - fungsi murni dengan dependency yang di-inject (`apps/client/src/audio/director.ts:68`), sehingga setiap baris tabel cue punya unit test;
  - `installDirector()` memasangnya sekali di level modul (`apps/client/src/audio/installDirector.ts:31`), dipanggil dari `apps/client/src/main.tsx:41` khusus untuk app, ditambah HMR dispose.
- **BGM:**
  - 16 bar 92 BPM dalam dua layer `menu` dan `duel` (`apps/client/src/audio/music.ts:22`);
  - partitur `SCORE` (`:114`) berisi event bertipe `'koto' | 'pulse' | 'pad' | 'don' | 'ka' | 'shime'` (`:31`);
  - pukulan taiko `don`/`ka` di layer duel tertulis per ketukan (`:99`).

Pola director, `installDirector`, dan singleton inilah yang akan ditiru stage 3D. Pola itu terbukti aman di StrictMode, karena tidak ada React Effect yang memulai apa pun.

### 1.4 Aturan desain yang mengikat dunia 3D

| Aturan | Isi hari ini | Akibat untuk stage 3D |
| --- | --- | --- |
| Palet R-29 (`.claude/rules/ui-design.md:52`) | Netral + sage + ochre + satu aksen terracotta. Warna baru hanya lewat tabel token | Pipeline harus menjamin tidak ada warna di luar token. Inilah alasan teknis memilih palette-locked (dokumen 03) |
| §4a gerak gameplay (`ui-design.md:112`) | MOTION 3; shake hanya vonis call dan benturan clash (1 per ronde); kilatan lokal 60 ms ≤ 0,6; tanpa parallax; gerak > 5 s wajib berhenti | Diamandemen dengan permukaan "Stage 3D" (dokumen 02 §10). Shake, kilatan, dan anggaran 4 s tetap |
| §5 pixel art (`ui-design.md:155`) | Tanpa aset eksternal; sprite `rows` dengan peran `o/f/s/h`; skala bulat; aset baru disetujui di `#__ui` (R-23) | Objek 3D dibangun dari sprite yang sudah disetujui (voxel) dan kit prosedural. Tidak ada `.glb` |
| §10 kontrak E2E (`ui-design.md:321`) | Atribut `data-*`, `.verdict`, `[data-role="opponent-move"][data-skin]`, `.clash-stage[data-clash...]` | DOM tetap ter-render di mode 3D. Canvas hanya menambah atribut baru |
| ADR 013 | Canvas 2D ditolak karena tidak terlihat oleh E2E, pembaca layar, dan `getAnimations()` | Stage 3D menjawab keberatan itu dengan DOM yang tetap otoritatif, ditambah atribut `data-stage-*` untuk E2E |
| Kontrak skin (ADR 006) | Skin lawan hanya ada setelah resolve | Mesh lawan baru dibangun saat `resolved`. Sebelum itu kursi lawan hanya kartu tertutup |

### 1.5 Stack dan versi

| Bagian | Versi (dari `package.json`) | Catatan untuk 3D |
| --- | --- | --- |
| React / React DOM | ^19.3.1 | StrictMode aktif (`main.tsx`) |
| Vite | ^8.3.8 | `import()` dinamis membuat chunk terpisah untuk three |
| TypeScript | ^7.0.2 | `strict` di semua paket |
| Vitest | ^5.1.0 | Environment node tanpa jsdom (`apps/client/src/App.test.tsx:6`). Modul 3D yang murni harus bisa dites tanpa WebGL |
| three.js | belum terpasang | rencana: `three@0.187.0` exact + `@types/three@0.187.0` (bagian 4) |

### 1.6 Harness E2E dan probe WebGL

- `launchChrome` menjalankan `google-chrome --headless=new` dengan `--mute-audio` (`scripts/lib/cdp.mjs:52`) dan bisa mengemulasi reduced motion (`:78`).
- `page.problems` mengumpulkan console error/warning (`:160`) **dan** `Log.entryAdded` level warning (`:165`). Semua script E2E gagal kalau ada satu saja masalah di luar daftar 404 yang diharapkan (`scripts/lib/e2e.mjs:102`).
- `e2e-all` menjalankan 11 langkah (`scripts/e2e-all.mjs:9-21`).

Probe 2026-11-28 di mesin ini (Chrome 158.0.8127.88, GPU NVIDIA RTX 3060 Mobile + AMD Radeon Vega), halaman `about:blank`:

| Flag Chrome | WebGL2 | Renderer | `page.problems` |
| --- | --- | --- | --- |
| default `launchChrome` | ya | ANGLE Vulkan SwiftShader | 4× `log.warning: Automatic fallback to software WebGL has been deprecated…`, satu per context |
| `--enable-unsafe-swiftshader` | ya | SwiftShader | nol |
| `--use-angle=swiftshader --enable-unsafe-swiftshader` | ya | SwiftShader | nol |
| `--enable-gpu` | ya | ANGLE AMD Radeon (radeonsi renoir), OpenGL ES 3.2 | nol |
| `--disable-gpu --disable-software-rasterizer` | tidak (`getContext` → `null`, event `webglcontextcreationerror`) | - | nol |

Yang ikut terbukti:

- `failIfMajorPerformanceCaveat: true` tetap memberi context di SwiftShader, jadi tidak bisa dipakai untuk mendeteksi software rendering;
- `typeof WebGL2RenderingContext` tetap `true` walau context gagal dibuat;
- `loseContext()` lalu `restoreContext()` berjalan tanpa warning bila memakai `--enable-unsafe-swiftshader`;
- `navigator.gpu` tidak ada di headless, dan `navigator.webdriver` bernilai `false`.

**So what:** kalau app membuat WebGL context begitu saja, **seluruh suite E2E hari ini langsung merah**. Itu sebabnya E2E default akan berjalan flat. Rinciannya di dokumen 04 §6 dan §7.

## 2. Peta momen emosi

Intinya: 3D hanya layak dipakai di momen yang membuat pemain bertanya "apa yang terjadi" atau "siapa sekarang". Setiap baris di bawah punya kembaran teks DOM, sehingga tidak ada informasi yang hanya ada di 3D.

| Momen | Kapan (state atau beat) | Yang perlu diketahui pemain | 2D hari ini | Tambahan 3D | Kenapa memudahkan |
| --- | --- | --- | --- | --- | --- |
| Menunggu (tension) | duel `in_session`; meja `declared` / `locked` / `called` | Siapa yang masih harus bertindak | pip "Your move" / "Thinking" / "Ready", bingkai spotlight terracotta | Kolam cahaya lampu gantung pindah ke kursi yang masih berutang aksi. Kartu lawan meluncur telungkup saat ia siap | Cahaya terbaca dari sudut mata tanpa membaca pip |
| Bluffing | meja `declare`, `lock` | Klaimku publik, lock-ku rahasia | kartu `claim` dan `lock` di pod | Klaim diletakkan terbuka, lock ditelungkupkan di sebelahnya, di sisi meja milikmu | Dua konsep aturan menjadi dua gestur fisik: terbuka vs telungkup |
| Tuduhan (call) | `phase_open` CALL, 30 s | Percaya atau tuduh klaim lawan | banner "Liar or not?" | Ruang meredup satu langkah palet, lampu memusat ke kartu klaim lawan, kamera maju pelan | Mata dibawa ke satu-satunya informasi untuk memutuskan |
| Vonis LIAR! | `call_verdict` | Siapa menuduh siapa, benar atau salah, berapa chip | banner "LIAR!" ink terbalik, shake felt 240 ms | Tribunal: palet turun 3 langkah ke merah tua, kamera whip ke yang dituduh, satu jolt meja, chip penalti terbang | Arah tuduhan dan pembayar terlihat secara spasial |
| Reveal | `cards_flip`, `stamps`, `stake_transfer` | Siapa jujur, siapa bluff, siapa menang hand | flip, stempel HONEST/BLUFF, chip mengalir + cue `+4` | Shot dari atas memperlihatkan empat kartu. Stake 4 = empat chip yang terbang satu per satu | Hitungan menjadi benda yang bisa dihitung |
| Benturan clash | 9 beat `clashScript` | Kenapa move itu menang | sprite memotong, menghantam, menyegel, memantul | Voxel dari sprite yang sama, hit-stop koma, gelombang kejut di meja, lentera berayun lalu diam | Bobot dan sebab-akibat lebih terasa. Pelajarannya tetap sama |
| Menang / kalah | `verdict`, `reward`, meja `finished` | Hasil dan apa yang didapat | stempel hanko, "+10 RPSC received" | Sisi pemenang lebih terang, yang kalah turun ke ash. Koin voxel mendarat **hanya setelah** reward benar-benar diterima (R-38) | Hasil terbaca seketika, dan reward tidak pernah diklaim lebih awal |
| Rematch | `[data-rematch]` incoming / waiting | Siapa yang harus menjawab tawaran | tombol di slot tetap, pip "Wants a rematch", chime | Meja disapu bersih dalam satu beat. Lampu menyorot kursi yang harus menjawab | "Sekarang giliranmu menjawab" konsisten dengan arti spotlight |

## 3. Kurasi ide

Intinya: sepuluh ide lolos uji "apa yang dilayani". Delapan ide ditolak, dan alasannya ditulis supaya tidak muncul lagi tanpa sengaja.

### 3.1 Ide terpilih

| # | Ide | Yang dilihat pemain | Melayani | Kembaran DOM | Fase |
| --- | --- | --- | --- | --- | --- |
| 1 | Panggung pixel-3D bertinta yang terkunci palet | Ruang meja Jepang dalam art pixel 2 CSS px, outline sumi, dither. Tema Parchment = senja, Slate = malam | Identitas satu game: HUD dan dunia berbicara bahasa pixel yang sama, dan pipeline tidak bisa mengeluarkan warna di luar token | seluruh HUD tetap DOM | 1-2 |
| 2 | Lampu sorot "utang aksi" | Kolam cahaya di atas kursi yang masih harus bertindak | Menjawab "siapa sekarang" tanpa membaca | pip Your move / Thinking / Ready | 3, 5 |
| 3 | Kartu dan chip fisik | Klaim terbuka, lock telungkup, chip terbang per unit sesuai `playHand` | Aturan dan hitungan menjadi benda yang bisa diikuti | kartu ringkas di pod, cue `+N`, `[data-chips]` | 5 |
| 4 | Clash voxel 3D dengan hit-stop koma | Sprite 16×16 yang sama dalam bentuk voxel. Tebasan membelah, batu menghantam, kertas menyegel, seri memantul | Tetap mengajarkan kenapa move menang, dengan bobot fisik | `.verdict`, caption, `data-clash-*` | 4 |
| 5 | Tribunal "LIAR!" | Palet turun 3 langkah ke `--mat-terracotta-shade`, whip ke yang dituduh, satu jolt | Puncak emosi dan arah tuduhan tidak mungkin terlewat | banner `call_verdict`, live region `[data-role="table-beat"]` | 5 |
| 6 | Kamera sutradara | Shot per fase, push-in saat "Liar or not?", FOV punch saat hit-stop. Breathing dan parallax hanya di Full | Mata dibawa ke tempat keputusan. Kamera tidak pernah bergerak saat angka sedang dibaca | tidak perlu (presentasi) | 3-5 |
| 7 | Dupa sebagai jam fase | Senkō memendek 10 langkah, dengan bara ochre di 10 detik terakhir | Rasa waktu dari sudut mata | PhaseMeter tetap ada | 5 |
| 8 | Ruang yang mendengar | Lentera berdenyut pada pukulan taiko di `SCORE`, flare lampu sinkron cue clash | Suara dan gambar terasa satu kejadian | audio sendiri (ADR 014) | 4, 6 |
| 9 | Diegesis dari DOM | Hover/focus tombol move mengangkat bidak yang cocok. Focus "Call the bluff" memberi rim light ke kartu klaim lawan | Interaksi terasa menyentuh dunia, sementara keyboard, pembaca layar, dan E2E tetap utuh | tombol DOM itu sendiri | 3, 5 |
| 10 | Fallback = UI 2D hari ini | Context gagal atau hilang, software renderer, forced colors, Save-Data, dan E2E: langsung `data-stage="flat"` | Game selalu bisa dimainkan, dan suite E2E tetap hijau | seluruh UI v2 | 1 |

Pemetaan ke lima pilar brief:

| Pilar | Ide |
| --- | --- |
| Hybrid spatial UX | 1, 9, 10 |
| Tactile arena dan diegetic lighting | 2, 3, 5, 7 |
| Camera choreography | 6 |
| Shader, VFX, post-processing | 1, 4, 5 |
| Audio-reactive | 8 |

### 3.2 Permintaan brief yang diadaptasi (bukan ditolak)

| Permintaan | Bentuk di rancangan | Alasan |
| --- | --- | --- |
| Selective bloom | Halo dither 1 sampai 2 art pixel di sekitar piksel emisif (lentera, bara, bintang benturan) | Bloom halus menghasilkan warna di luar palet, dan hasil akhirnya terlihat neon (ditolak `ui-design.md` §1) |
| Chromatic aberration | Kento slip: lapisan tinta dan lapisan warna bergeser 1 art pixel selama 60 ms, seperti registrasi cetak kayu yang meleset | CA memisahkan kanal RGB sehingga muncul warna baru. Kento slip tetap memakai warna palet dan berakar pada teknik ukiyo-e |
| Lampu "merah tua" saat LIAR! | `--mat-terracotta-shade` (#8E4C36), hanya selama beat `call_verdict` (≤ 1080 ms), saat tidak ada aksi utama di layar | Satu-satunya "merah tua" di palet. Batas waktunya menjaga aturan "satu aksen". Alternatifnya ink saja, seperti banner 2D hari ini; user bisa memveto |
| Parallax kursor/gyro | Parallax mouse ≤ 1,5° di Full. Tanpa gyro | Gyro di iOS butuh izin `DeviceOrientationEvent`, dan gerak perangkat mudah memicu mabuk gerak |
| Partikel api dan serpihan kertas | `InstancedMesh` voxel 1 art pixel dengan seed yang sama seperti 2D, paling banyak 24 voxel per clash | Murah dan deterministik. Satu partikel 2D (sprite 3×3 atau 5×5) menjadi beberapa voxel, jadi 10 partikel 2D setara sekitar 24 voxel. Panggung tetap terbaca |
| pmndrs/postprocessing | Belum dipakai di v1. Satu compositor `ShaderMaterial` sendiri | Bagian 4.6 |

### 3.3 Ide yang ditolak

| Ide | Kenapa ditolak |
| --- | --- |
| Teks, angka, atau HUD dirender di WebGL | Tidak terbaca pembaca layar dan E2E, tidak ikut zoom 200%, dan kontrasnya tidak terukur |
| Interaksi hanya lewat raycast (klik objek 3D) | Tanpa keyboard dan tanpa nama aksesibel, hit area sulit di 320 px, dan E2E harus menebak koordinat. Kalau suatu hari perlu objek yang bisa diklik, polanya adalah tombol DOM proxy (dokumen 02 §8) |
| Physics engine (cannon, rapier) | Hasil fisika tidak deterministik antar layar dan tidak bisa diuji di Vitest. Lintasan ber-seed sudah cukup |
| Pipeline aset `.glb` atau Blender | Melanggar §5 (tanpa aset eksternal), butuh pencatatan lisensi, dan memperbesar bundle. Voxel dari sprite yang disetujui memberi identitas yang sama dengan HUD |
| Bloom dan chromatic aberration halus | Menghasilkan warna di luar palet (R-29) dan tampilan neon |
| Parallax gyro | Izin iOS dan risiko vestibular. Mouse saja sudah cukup |
| Confetti, kelopak sakura, kanji, torii, ninja | Klise budaya tanpa tujuan. Larangan "tanpa kanji" adalah keputusan user (`docs/rematch-clash-audio/03-japanese-clash-choreography.md` §1) |
| WebGPU / `WebGPURenderer` | `navigator.gpu` tidak ada di Chrome headless mesin ini, jadi E2E tidak bisa menguji jalur yang sama dengan pemain. WebGL2 sudah cukup untuk scene sekecil ini |

## 4. Keputusan stack

Intinya: Three.js vanilla r187 dengan satu controller (`StageRuntime`) dan modul-modul murni. Tanpa React Three Fiber, dan tanpa pmndrs/postprocessing di v1.

### 4.1 Kriteria

1. Cocok dengan pola module-level yang sudah ada (store, sequencer, director).
2. Satu renderer dan satu canvas yang hidup lama, lintas ronde dan layar.
3. Default library tidak melawan pipeline pixel (antialias, tone mapping, dpr).
4. Tidak mengunci upgrade dependency lain.
5. Bundle kecil dan lazy.
6. Logika bisa diuji di Vitest node tanpa WebGL.
7. Mudah dipelajari dan ditelusuri oleh satu developer junior.
8. Helper ekosistem yang benar-benar dibutuhkan.

### 4.2 Vanilla Three.js vs React Three Fiber

| Kriteria | Vanilla three r187 + `StageRuntime` | R3F 9.8.2 + drei 10.7.9 |
| --- | --- | --- |
| 1. Pola module-level | Sama persis dengan `installDirector()`: berlangganan ke `subscribeClash`, `subscribeMatch`, dan seterusnya | State eksternal harus dibaca imperatif di `useFrame`. Halaman pitfalls R3F sendiri menyarankan begitu ("don't, mutate inside useFrame") |
| 2. Canvas persisten | Satu `WebGLRenderer` dibuat lazy dan tidak pernah dibuat ulang per ronde | Auto-dispose saat unmount adalah keunggulan utama R3F, tetapi layar di proyek ini tidak pernah di-unmount (`hidden`), jadi keunggulan itu tidak terpakai |
| 3. Default | Kita yang memilih: `antialias: false`, `NoToneMapping`, ukuran buffer sendiri | Default Canvas `antialias=true, alpha=true`, ACESFilmic, dpr `[1, 2]`. Semuanya harus ditimpa (`flat`, `linear`, `gl`, `dpr`) |
| 4. Kunci versi | Hanya `three` | peer `react >=19 <19.4` dan `react-dom >=19 <19.4`. Upgrade React ke 19.4 harus menunggu rilis R3F |
| 5. Bundle | three yang di-tree-shake, dalam satu chunk lazy | three + reconciler R3F + bagian drei yang dipakai |
| 6. Uji tanpa browser | Kamera, koreografi, palet, voxel, dan policy adalah fungsi TS biasa | Komponen butuh `@react-three/test-renderer` |
| 7. Belajar | Satu file controller yang bisa dibaca dari atas ke bawah | Dua mental model sekaligus (React reconciler + three) |
| 8. Helper | Yang dibutuhkan ada di three: `InstancedMesh`, `ExtrudeGeometry`, `LatheGeometry`, `mergeGeometries` (addons) | Kekuatan drei (`Html`, `Text`, `useGLTF`, `Environment`) justru tidak dipakai, karena teks tetap DOM dan tidak ada glTF |

### 4.3 Keputusan

- **Pakai Three.js vanilla.** Arsitekturnya:
  - modul murni untuk policy, palet, voxel, kamera, dan koreografi;
  - satu `StageRuntime` di chunk lazy;
  - satu React host tipis (`StageSlot`) yang hanya menyediakan elemen slot.
- **R3F tetap opsi masa depan** kalau scene berubah menjadi pohon besar yang digerakkan data, misalnya banyak meja sekaligus. Saat itu, keputusan ini ditinjau ulang lewat ADR baru.

### 4.4 Library

| Package | Versi | Dipakai untuk |
| --- | --- | --- |
| `three` | `0.187.0` (exact, rilis 2026-10-30) | renderer, geometri, material, InstancedMesh, render target |
| `@types/three` | `0.187.0` (dev) | tipe |
| `three/addons/utils/BufferGeometryUtils.js` | ikut `three` | `mergeGeometries` untuk room kit |

Sengaja tidak dipakai:

| Package | Alasan |
| --- | --- |
| `@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing` | bagian 4.2 |
| `postprocessing` 6.39.6 | bagian 4.6 |
| GSAP, Framer Motion | Visual Sequencer sudah ada. ADR 010 menolak library animasi |
| Library physics | bagian 3.3 |

Versi `three` di-pin exact karena:

- three tidak memakai semver (setiap rilis bisa mengubah perilaku);
- peer library lain yang mungkin dipakai nanti, misalnya postprocessing `>=0.168 <0.188`, selalu tertinggal satu rilis.

### 4.5 API three yang dipakai dan yang dihindari

| Dipakai | Kenapa |
| --- | --- |
| `WebGLRenderer` (WebGL2 saja sejak r163) | Tersedia di semua target dan di SwiftShader |
| `renderer.setAnimationLoop(fn \| null)` | Dianjurkan dokumentasi resmi. `null` menghentikan loop saat diam |
| `Timer` + `timer.connect(document)` | `Clock` deprecated sejak r183. Dengan Page Visibility, tab yang tersembunyi tidak menghasilkan delta raksasa |
| `renderer.compileAsync(scene, camera)` | Memakai `KHR_parallel_shader_compile`. Shader dipanaskan sebelum clash pertama, jadi tidak ada patah-patah |
| `ShaderMaterial` (GLSL3) | Satu `StageMaterial` dengan model cahaya sendiri, dan satu compositor (dokumen 03) |
| `InstancedMesh` + `setMatrixAt` / `setColorAt` / `needsUpdate` | Chip (40), partikel (≤ 32), debu (≤ 128) |
| `WebGLRenderTarget` + `DepthTexture` | G-buffer resolusi seni |
| `DataTexture` (`NearestFilter`, `NoColorSpace`) | Indeks ramp dan wajah kartu dari sprite |
| `renderer.info.memory`, `renderer.info.render`, `renderer.info.programs` | Audit kebocoran dan anggaran draw call |

| Dihindari | Kenapa |
| --- | --- |
| `PCFSoftShadowMap` | Deprecated sejak r182 dan mencetak warning, padahal warning menggagalkan E2E. Bayangan memakai planar shadow sendiri |
| `THREE.Clock` | Deprecated sejak r183 |
| Nama ColorManagement lama (`fromWorkingColorSpace`, `toWorkingColorSpace`) | Diganti di r177. r187 menghapus kode deprecated r177 |
| `Object3D.dispose()` (baru di r186) | Isinya belum terdokumentasi (`// VERIFY`). Dispose tetap lewat `ResourceScope` sendiri (dokumen 04 §4) |
| `MeshStandardMaterial` dan material PBR lain | Rancangan ini tidak memakai PBR. Pantulan dan nilai tone tidak ada artinya ketika output dipaksa ke palet |

### 4.6 Kenapa tanpa pmndrs/postprocessing di v1

- **Resolusinya kecil.** Scene dirender di resolusi seni: frame 760×240 CSS px pada art pixel 2 CSS px hanya 380×120 = 45.600 pixel. Keunggulan utama `EffectPass` adalah menggabungkan banyak efek menjadi satu shader untuk menghemat fill rate di resolusi penuh. Di resolusi ini, satu compositor buatan sendiri sudah sama efisiennya.
- **Tidak perlu HDR.** Output dipaksa ke palet, jadi `HalfFloatType`, `ToneMappingEffect`, dan tone mapping tidak punya peran.
- **Versinya mengunci.** Peer `three >= 0.168.0 < 0.188.0` berarti setiap upgrade three menunggu rilis postprocessing. Baris v7 masih beta.
- **Kapan ditinjau ulang:** kalau tier high suatu saat butuh bloom mipmap atau DOF yang memang terlihat di resolusi seni. Saat itu yang dipakai adalah `postprocessing` versi yang peer-nya cocok, lewat ADR tersendiri.

## 5. Sumber

Context7 MCP tidak tersedia di sesi ini, jadi riset memakai dokumentasi resmi dan registry npm pada 2026-11-28.

| Sumber | Yang diambil |
| --- | --- |
| Registry npm (`npm view`) | `three` 0.187.0, `@types/three` 0.187.0, `postprocessing` 6.39.6 (peer three `>= 0.168.0 < 0.188.0`), `@react-three/fiber` 9.8.2 (peer react `>=19 <19.4`), `@react-three/drei` 10.7.9, `@react-three/postprocessing` 3.2.2 |
| [three.js releases r186](https://github.com/mrdoob/three.js/releases/tag/r186), [r187](https://github.com/mrdoob/three.js/releases/tag/r187), [Migration Guide](https://github.com/mrdoob/three.js/wiki/Migration-Guide) | Clock deprecated r183 (Timer di core sejak r179), PCFSoftShadowMap deprecated r182, rename ColorManagement r177, minified build dihapus dan `Object3D.dispose()` ditambah di r186, perbaikan disposal di r187 |
| [WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html), [InstancedMesh](https://threejs.org/docs/pages/InstancedMesh.html), [Timer](https://threejs.org/docs/pages/Timer.html), [MeshToonMaterial](https://threejs.org/docs/pages/MeshToonMaterial.html) | Default konstruktor, `setAnimationLoop`, `compileAsync`, `info`, `dispose`, `forceContextLoss`, perilaku bounding sphere InstancedMesh, `Timer.connect`, gradient map NearestFilter |
| [pmndrs/postprocessing README](https://github.com/pmndrs/postprocessing), [Custom Effects](https://github.com/pmndrs/postprocessing/wiki/Custom-Effects), [v6.39.6](https://github.com/pmndrs/postprocessing/releases/tag/v6.39.6) | Setup renderer yang dianjurkan, penggabungan efek, tone mapping di akhir, signature `mainImage`/`mainUv` |
| [R3F pitfalls](https://r3f.docs.pmnd.rs/advanced/pitfalls), [scaling performance](https://r3f.docs.pmnd.rs/advanced/scaling-performance), [Canvas](https://r3f.docs.pmnd.rs/api/canvas), [objects](https://r3f.docs.pmnd.rs/api/objects), [events](https://r3f.docs.pmnd.rs/api/events) | Default Canvas, frameloop demand, auto-dispose, `fallback`, `eventSource` |
| [MDN WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices), [webglcontextlost](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/webglcontextlost_event), [WEBGL_lose_context](https://developer.mozilla.org/en-US/docs/Web/API/WEBGL_lose_context), [image-rendering](https://developer.mozilla.org/en-US/docs/Web/CSS/image-rendering) | Biaya `getError`, kompilasi paralel, ukuran canvas, context loss, perilaku `pixelated` (nearest sampai kelipatan bulat, lalu halus) |
| [Chromium: Using Chromium with SwiftShader](https://chromium.googlesource.com/chromium/src/+/da170c2267b2201954efe1c8fa5d2d89ab09f7bf/docs/gpu/swiftshader.md), [blink-dev: Intent to Remove SwiftShader Fallback](https://groups.google.com/a/chromium.org/g/blink-dev/c/yhFguWS_3pM) | Fallback otomatis deprecated, opt-in `--enable-unsafe-swiftshader` |
