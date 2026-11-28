# 03 · Shader, VFX, dan gaya visual

> **Status:** rancangan, 2026-11-28. Belum ada shader, mesh, atau aset baru.
>
> - **Hari ini:** clash dan meja dipentaskan dengan sprite SVG dan keyframes CSS `steps()` (ADR 010, ADR 013).
> - **Rancangan:**
>   - dunia 3D yang digambar dengan grid pixel dan palet yang sama dengan HUD;
>   - bidak voxel dari sprite yang sudah disetujui;
>   - satu compositor untuk outline, dither, dan efek benturan.
> - **Bacaan pertama:** bagian 1 (bahasa visual), 2 (palet), 3 (pipeline), dan 7 (clash 3D). Bagian 5, 6, dan 9 untuk saat implementasi.

## Kamus kecil

| Istilah | Arti |
| --- | --- |
| G-buffer | Render target pertama. Isinya bukan warna, tetapi data per pixel: ramp, tingkat cahaya, flag, dan ID objek. |
| compositor | Shader layar penuh yang mengubah G-buffer menjadi warna palet, lalu menambah outline dan efek. |
| blit | Pass terakhir yang memperbesar gambar resolusi seni ke ukuran canvas dengan skala bulat. |
| bokashi | Teknik gradasi di cetak kayu Jepang. Di sini artinya dither Bayer antara dua langkah ramp. |
| sumi | Tinta hitam kaligrafi. Di sini outline 1 art pixel berwarna `--mat-outline`. |
| kento | Tanda registrasi di cetak kayu. "Kento slip" berarti lapisan tinta dan warna bergeser 1 pixel sesaat. |
| halo | Pengganti bloom: lingkaran dither 1 sampai 2 art pixel di sekitar pixel yang memancarkan cahaya. |
| palette state | Peta ramp ke ramp yang sedang aktif: normal, tribunal (3 langkah), sisi kalah, sisi menang. |
| emissive | Pixel yang menyala sendiri, misalnya lentera atau bara dupa. |
| pillow | Profil kedalaman voxel yang lebih tebal di tengah dan tipis di tepi, sehingga batu terlihat bulat. |
| greedy meshing | Menggabungkan sisi voxel yang sebidang dan sewarna menjadi satu persegi panjang, supaya segitiganya sedikit. |
| blob shadow | Bayangan elips sederhana di bawah objek, dihitung di shader meja. |
| koma | Pose objek diganti 12 kali per detik ("on twos"), sementara kamera tetap 60 fps. |

## 1. Bahasa visual: pixel-3D bertinta

Intinya: dunia 3D memakai grid pixel dan palet yang sama dengan HUD, sehingga keduanya terbaca sebagai satu game.

| Keputusan | Nilai | Alasan (R-31) |
| --- | --- | --- |
| Ukuran art pixel | usulan 2 CSS px di semua lebar; Fase 2 memilih 2 atau 3 lewat galeri | Pixel stage harus sebesar pixel sprite HUD. Pip memakai skala 2×, sprite move 3×. Dengan 3 CSS px, slot setinggi 144 px hanya punya 48 baris pixel, terlalu sedikit untuk ruang, lentera, dan meja |
| Palet | hanya warna `tokens.css`, dipaksa compositor | R-29 dijamin oleh konstruksi, dan kontras HUD tetap terukur karena tidak ada warna baru di bawahnya |
| Outline | 1 art pixel `--mat-outline` di tepi setiap objek. Bidak milikmu memakai terracotta | Mengikuti aturan sprite "outline selalu gelap" dan bingkai terracotta `.move-button.is-selected`. Silhouette terbaca di 320 px |
| Gradasi | dither Bayer 4×4 di antara langkah ramp | Ada gradasi cahaya tanpa warna baru, dan ia berakar pada bokashi cetak kayu |
| Gerak objek | koma 12 fps | Ritme bertangga yang sama dengan `steps()` di 2D. Pose tetap terbaca, dan pixel tidak berkilauan saat objek bergerak pelan |
| Tema | Parchment = senja (shoji terang dari luar). Slate = malam (lentera dan lampu gantung menjadi sumber cahaya) | Kedua tema adalah tema utama (R-34) dan masing-masing punya suasana sendiri |

**Motif identitas:** palette swap (`ui-design.md` §1) kini berlaku untuk ruangan juga. Tribunal, sisi kalah, dan sisi menang semuanya palette swap.

Dial tidak berubah:

- **ENERGY 2:** palet tetap pudar; energi datang dari timing dan kamera, bukan dari warna terang.
- **RHYTHM 2.**
- **MOTION 3** untuk permukaan gameplay, ditambah aturan Stage 3D (dokumen 02 §10).

## 2. Ramp palet dari token

Intinya: ramp dirakit saat runtime dari custom property CSS, seperti `lib/motion.ts` membaca durasi. Satu-satunya sumber warna tetap `apps/client/src/styles/tokens.css`.

### 2.1 Ramp material

Ramp material sama di kedua tema, seperti sprite.

| Ramp | Gelap → terang | Dipakai untuk |
| --- | --- | --- |
| `ink` | `--mat-outline` #2E2A25 | outline sumi, celah terdalam |
| `stone` | `--mat-stone-shade` #7A7366 · `--mat-stone` #A9A193 · `--mat-stone-hi` #CFC8B8 | bidak rock, kōro (wadah dupa) |
| `paper` | `--mat-paper-line` #A39883 · `--mat-paper` #F3EEE1 | bidak paper, kartu, shoji, lentera, ofuda |
| `steel` | `--mat-ash-shade` #6B655B · `--mat-ash` #9E978A · `--mat-steel` #DAD4C6 | bilah gunting, percik logam |
| `terracotta` | `--mat-terracotta-shade` #8E4C36 · `--mat-terracotta` #C8826A | gagang gunting, chip meja, aksen milikmu, tribunal |
| `sage` | `--mat-sage-shade` #5F7558 · `--mat-sage` #A3B49A | skin moss/leaf/garden, rim kartu HONEST |
| `ochre` | `--mat-ochre-shade` #8A6A26 · `--mat-ochre` #D6B36A · `--mat-ochre-hi` #EBD49A | koin, bara dupa saat urgent, skin emas, rim kartu BLUFF |
| `ash` | `--mat-ash-shade` #6B655B · `--mat-ash` #9E978A | bidak dan sisi yang kalah |

### 2.2 Ramp ruangan

Ramp ruangan mengikuti tema. Isinya token netral tema, diurutkan dari luminance terendah.

| Langkah | Parchment | Slate |
| --- | --- | --- |
| 1 (gelap) | `--edge` #7E745F | `--shadow` #15181C |
| 2 | `--shadow` #B9AE96 | `--bg` #1F2329 |
| 3 | `--line` #C9BEA6 | `--sunken` #23272D |
| 4 | `--bg` #DCD3BF | `--surface` #282D34 |
| 5 | `--sunken` #E2DAC6 | `--raised` #30363E |
| 6 | `--surface` #E9E2D0 | `--line` #3A414A |
| 7 (terang) | `--raised` #F1ECDF | `--edge` #7C8591 |

- Lantai, dinding, dan meja memakai bagian ramp ini.
- Lak meja memakai tiga langkah tergelap. Tatami memakai langkah tengah.
- Kertas shoji memakai ramp `paper` yang diterangi langit di Parchment dan gelap di Slate.

**So what:** ruangan dibuat dari permukaan UI itu sendiri. Kartu dan pod DOM yang menindih slot tetap terlihat menyatu dengan dunia di belakangnya.

### 2.3 Aturan teknis palet

- **Pembacaan saat runtime:** `getComputedStyle(document.documentElement)` membaca token, lalu ramp ditulis ke satu `DataTexture` kecil (ramp × langkah, `NearestFilter`, `NoColorSpace`).
  - Pergantian tema (`applyTheme`, media query) cukup memperbarui texture itu. Tidak ada mesh yang dibangun ulang.
- **Hex di-parse sendiri** menjadi float sRGB (`r / 255`). Compositor menulis nilai itu apa adanya, sehingga warna pixel di layar sama persis dengan hex token.
  - Jebakan yang dihindari: `new THREE.Color('#C8826A')` mengubah warna ke linear working space saat ColorManagement aktif. Kalau ditulis mentah, warnanya akan salah.
  - Data palet tidak pernah lewat `THREE.Color` (`// VERIFY` lewat palette audit Fase 1).
- **Tidak ada latar hitam kosong.** Clear color adalah langkah ruangan tergelap, dan ruangan selalu mengelilingi objek.

### 2.4 Semantik warna di 3D

Prinsipnya: **cahaya = petunjuk, warna = makna.**

| Warna | Arti di DOM hari ini | Boleh di 3D | Tidak boleh |
| --- | --- | --- | --- |
| terracotta | aksi utama, move yang dipilih, spotlight (`--role-spotlight`) | outline bidak milikmu; chip (sprite `CHIP` terracotta yang sudah disetujui 2026-11-27); tribunal `--mat-terracotta-shade` ≤ 1080 ms | lampu ambient, dinding, debu |
| sage | menang, online, ready, klaim jujur | rim kartu HONEST di beat `stamps`, skin sage | lingkungan |
| ochre | koin, seri, undangan, bluff, urgent | koin voxel, bara dupa di 10 detik terakhir, rim kartu BLUFF, skin emas | kayu meja, cahaya lentera |
| ash | kalah, offline | bidak dan sisi yang kalah setelah `impact` / `verdict` | lingkungan normal |
| netral tema | permukaan | lantai, dinding, meja | - |
| paper, stone, steel | material sprite | bidak, kartu, shoji, lentera | - |

Cahaya lentera berwarna paper, bukan ochre, supaya ochre tetap berarti koin dan urgent.

## 3. Pipeline render

Intinya: satu pass scene dan satu pass compositor di resolusi seni, lalu satu blit di resolusi canvas.

```text
Scene (StageMaterial) ──► G-buffer RT, resolusi seni, RGBA8 + DepthTexture
                          R: ramp id · G: tingkat cahaya · B: flag · A: ID objek
                                         │
Compositor (ShaderMaterial, resolusi seni) ──► final RT (hanya warna palet) ──► Blit (ukuran canvas, nearest, skala bulat k) ──► canvas
   1. offset UV shockwave (kalau ada cincin aktif)
   2. outline sumi: ID atau depth berbeda dengan tetangga kanan/bawah → ink (terracotta untuk milikmu)
   3. ramp: tingkat cahaya → langkah ramp, dengan dither Bayer 4×4
   4. palette state: normal, tribunal 1-3, sisi kalah ke ash, sisi menang +1
   5. halo: tetangga emissive dalam 2 px → paper dengan cakupan dither 50%
   6. kento slip (60 ms saat impact): lapisan outline dibaca +1 px, warna −1 px
   7. kilatan lokal (60 ms saat impact): dalam radius → paper dengan cakupan dither 60%
```

### 3.1 G-buffer

- **Target:**
  - `WebGLRenderTarget` ukuran resolusi seni, `NearestFilter`, tanpa mipmap, `colorSpace = NoColorSpace`;
  - `DepthTexture` untuk deteksi tepi.
- **Kanal:**
  - **R:** ramp id 0 sampai 31.
  - **G:** tingkat cahaya 0 sampai 1, sudah termasuk bias peran sprite dan blob shadow.
  - **B:** flag bit:
    - 1 emissive;
    - 2 milikmu (outline terracotta);
    - 4 kalah (dipetakan ke ash);
    - 8 rim light;
    - 16 tanpa outline (debu, serpih);
    - 32 sisi kamu;
    - 64 sisi lawan.
  - **A:** ID objek 1 sampai 255 (0 = latar), untuk outline.
- **Shader scene** tidak memuat chunk tone mapping atau colorspace, sehingga data tertulis mentah.

### 3.2 Compositor dan blit

- **Compositor:**
  - `ShaderMaterial` GLSL3 dengan satu segitiga layar penuh;
  - uniform: G-buffer, depth, texture palet, palette state, dan parameter efek (pusat dan radius cincin, pusat kilatan, status kento, langkah waktu);
  - output ke final RT (RGBA8, `NoColorSpace`).
- **Blit:** membaca final RT dengan nearest pada skala bulat `k` dan offset letterbox, lalu menulis ke canvas. Matematika `k` ada di dokumen 04 §2.
- **Kenapa tidak `image-rendering: pixelated`:** MDN menyebut nilai itu hanya memakai nearest-neighbor sampai kelipatan bulat terdekat, lalu menghaluskan sisanya. Dengan DPR pecahan (misalnya 1,25), tepi pixel akan kabur.
- **Palette audit:** hook dev membaca final RT dengan `renderer.readRenderTargetPixels`, lalu membuat histogram. `e2e-stage` memeriksa bahwa setiap warna ada di palet (dokumen 04 §7).

## 4. Model cahaya: `StageMaterial`

Intinya: satu shader untuk semua objek scene. Cahaya dihitung sebagai satu angka tingkat terang, sedangkan warna datang dari ramp dan tidak pernah "diterangi".

```text
level = ambient
      + langit · max(0, n·arahLangit) · ao
      + lampu · kerucut(pos) · max(0, n·L) · redaman
      + lentera · max(0, n·L) · redaman
      + bias peran (f 0, s −0,25, h +0,25)
      − blob shadow
      − kabut jarak (kecil, membuat shoji jauh sedikit lebih gelap)
```

| Input | Sumber |
| --- | --- |
| atribut vertex | `position`, `normal` (flat), `aRamp`, `aBias`, `aAo` (AO yang di-bake di room kit) |
| atribut instance | `instanceMatrix`, `aInstanceRamp`, `aInstanceFlags` (chip, partikel, debu) |
| uniform per objek | `objectId`, `flags` |
| uniform scene | ambient dan langit (per tema), lampu gantung (posisi, arah, cos dalam dan luar, intensitas), lentera (posisi, radius, intensitas termasuk denyut), cahaya sisi (pengali kamu dan lawan), maksimal 8 blob shadow (pusat, radius), langkah koma |

- **Bayangan:** blob shadow analitik, paling banyak 8 elips di uniform, digambar di shader meja.
  - Tanpa shadow map. Dengan begitu `PCFSoftShadowMap` (deprecated r182, mencetak warning) tidak pernah tersentuh.
  - Planar shadow adalah opsi tier high (`// VERIFY` biaya dan hasilnya di Fase 6).
- **Tidak dipakai:** PBR, environment map, dan tone mapping.

## 5. Voxel dari sprite

Intinya: sprite 16×16 yang sama menjadi bidak 3D. Skin dan frame clash ikut tersedia tanpa gambar baru.

### 5.1 Langkah

Fungsi murni TypeScript, sehingga bisa dites di Vitest node.

1. **Peran ke material.**
   - Peran `o/f/s/h` dipetakan ke hex dengan membaca `--px-o/f/s/h` dari elemen probe tersembunyi yang membawa kelas palet. Contoh: `.px-sprite.px-scissors` memberi `f` terracotta, `s` terracotta-shade, `h` steel (`apps/client/src/styles/pixel-art.css:22-26`).
   - Hex itu dicari di ramp material, dan hasilnya ramp id + langkah.
2. **Kedalaman per pixel**, dari material, bukan dari peran:
   - kertas, baja, dan kartu: 1 voxel;
   - gagang terracotta dan koin ochre: 2 voxel;
   - batu: pillow, yaitu 1 + min(3, ⌊jarak ke tepi / 1,5⌋);
   - pixel outline mengambil kedalaman terbesar tetangganya, sehingga silhouette membungkus.
   - Semua kedalaman simetris di sekitar bidang z = 0.
3. **Mesh.**
   - Sisi voxel hanya dibuat di tempat tetangganya lebih dangkal.
   - Sisi yang sebidang dan se-ramp digabung dengan greedy meshing.
   - Anggaran 1500 segitiga per bidak.
4. **Atribut dan cache:** `position`, `normal`, `aRamp`, `aBias`. Satu `BufferGeometry` per pasangan (sprite, kelas palet), disimpan di LRU berisi paling banyak 32 entri dan dipakai bersama oleh semua instance.

### 5.2 Yang ikut tersedia

| Sumber | Hasil 3D |
| --- | --- |
| `ROCK`, `PAPER`, `SCISSORS` (`apps/client/src/components/pixel-art/sprites.ts:6`, `:25`, `:44`) | tiga bidak dasar |
| 6 skin palette swap | geometri sama dengan ramp lain (entri cache sendiri) |
| `GEODE`, `PLANE`, `CLAW` | voxel dari sprite mereka sendiri. Tanpa frame clash turunan, cukup overlay, sama dengan aturan 2D (`docs/rematch-clash-audio/03-japanese-clash-choreography.md` §6.5) |
| `PAPER_CUT_A/B`, `SCISSORS_CLOSED`, `SCISSORS_BROKEN`, `ROCK_SEALED`, `OFUDA` | frame clash. Dua potongan kertas adalah dua sprite potongan itu sendiri |
| `CARD_BACK` (12×16), `LOCK` (10×12), `CHIP` (12×12), koin | punggung kartu, gembok, chip, koin |

### 5.3 Tes

- Jumlah voxel = pixel buram × kedalaman.
- Bounding box 16 × 16 × kedalaman terbesar.
- Tidak ada sisi internal (setiap sisi menghadap sel kosong atau sel yang lebih dangkal).
- Hasil deterministik (hash snapshot).
- Anggaran segitiga terpenuhi.

## 6. Room kit prosedural

Intinya: setiap mesh lingkungan berasal dari builder dengan proporsi yang tercatat. Tidak ada objek yang melayang di ruang kosong.

Skala: 1 unit = 1 cm. Bidak 16 voxel setinggi 12 cm, jadi 1 voxel = 0,75 cm.

| Builder | Geometri three | Proporsi | Ramp | Catatan |
| --- | --- | --- | --- | --- |
| Lantai tatami | `BufferGeometry` sendiri (quad per tikar) | 182 × 91 cm, pola 2 tikar, tepi heri 3 cm | ruangan langkah 3-5; heri langkah 1 | anyaman lewat garis selang-seling di shader (±1 langkah), periode 1 cm |
| Dinding shoji | balok kumiko dari `ExtrudeGeometry` profil persegi ber-chamfer 1 voxel, digabung `mergeGeometries` | panel 90 × 180 cm, grid kumiko 3 × 6, rangka 3 cm | panel `paper`, rangka ruangan langkah 1-2 | Parchment: panel diterangi langit; Slate: panel gelap |
| Meja rendah (zataku) | `ExtrudeGeometry` dari `Shape` persegi bulat (radius 4 cm, bevel 0,8 cm); kaki trapesium | daun 120 × 75 × 4 cm, tinggi 33 cm | ruangan langkah 1-3 (lak), tepi langkah 1 | panggung bidak dan kartu |
| Bantal duduk (zabuton) | `ExtrudeGeometry` persegi bulat dengan bevel 3 cm | 55 × 59 × 8 cm | ruangan langkah 4-6 | menandai kursi; tanpa warna peran |
| Lentera (chōchin) | `LatheGeometry` dari profil tong (radius tengah 12 cm, ujung 7 cm, tinggi 36 cm, 24 segmen), tutup lathe, tali | | `paper` emissive dari dalam, rusuk tiap 3 cm (−1 langkah) | tanpa aksara (keputusan user); berayun sebagai bandul teredam |
| Lampu gantung | `LatheGeometry` kap kerucut kertas | diameter 30 cm, 90 cm di atas meja | `paper` | asal kolam cahaya "utang aksi" |
| Wadah dupa (kōro) + senkō | `LatheGeometry` mangkuk 10 cm; batang radius 0,3 cm, panjang 14 cm | 10 langkah batang terlihat | `stone`; batang `paper` langkah 1; bara `ochre` emissive | jam fase (bagian 8) |
| Kartu | `ExtrudeGeometry` persegi bulat | 6 × 8 × 0,3 cm | wajah = `DataTexture` indeks ramp dari sprite | flip 4 koma |
| Chip | `LatheGeometry` (diameter 3 cm, tebal 0,4 cm, cincin takik) | | `terracotta` + takik `paper` | `InstancedMesh` 40 (20 + 20) |

- Bagian ruangan yang statis digabung menjadi paling banyak 6 geometri per ramp, sehingga draw call sedikit.
- AO di-bake per vertex di sudut dan di bawah meja.

## 7. Koreografi 3D clash

Intinya:

- sembilan beat dan durasinya tetap dari `clashScript` (`apps/client/src/match/clashScript.ts:63`);
- tata bahasa perspektifnya sama dengan 2D: kamu di kiri, pemenang bergerak ke yang kalah, milikmu berbingkai terracotta, dan yang kalah berubah ash mulai `impact`;
- 3D hanya menambah kedalaman dan bobot.

### 7.1 Timeline bersama

Angka di bawah untuk motion normal.

| Beat | t (ms) | Yang terjadi di 3D | Kamera (dokumen 02 §6.1) |
| --- | --- | --- | --- |
| `faceoff` | 0-280 | Dua kartu `CARD_BACK` berdiri di ujung meja masing-masing | `clash_faceoff` |
| `reveal` | 280-600 | Kartu berputar 180° dalam 4 koma (lawan +60 ms). Di 90° mesh diganti bidak voxel | diam |
| `ma` | 600-720 | Diam total, termasuk debu dan lentera | diam |
| `charge` | 720-960 | Penyerang melesat 4 koma ke yang kalah; goresan tinta (speedlines) di belakangnya | `clash_charge` |
| `impact` | 960-1060 | Hit-stop: waktu objek berhenti; FOV punch; kento slip 60 ms; kilatan 60 ms (kecuali seal); lampu +30% | `clash_impact` |
| `effect` | 1060-1620 | Efek khas per jenis (7.2) | shake sesuai trauma |
| `settle` | 1620-1860 (+ hold) | Serpihan diam di meja; yang kalah ke ash | `clash_settle` |
| `verdict` | 1860-2180 | Sisi pemenang +1 langkah, sisi kalah −1; stempel tetap DOM | diam |
| `reward` | 2180-2420 | Koin voxel mendarat di sisimu, hanya saat `reward.status === 'received'` (bisa setelah clash selesai) | diam |

### 7.2 Per jenis

| Jenis | Penyerang | Yang diserang | FX | Shake / kilatan |
| --- | --- | --- | --- | --- |
| `slash` (gunting > kertas) | berganti ke `SCISSORS_CLOSED` saat `impact` | diganti mesh `PAPER_CUT_A` dan `PAPER_CUT_B`; keduanya berpisah di garis diagonal, berputar, dan jatuh ke meja dalam 6 koma | pita tebasan (bagian 7.3); 12 sampai 18 voxel serpih kertas melayang lalu diam | trauma 0,35; kilatan 60 ms |
| `smash` (batu > gunting) | melompat 12 cm lalu turun di atas gunting (4 koma) | diganti `SCISSORS_BROKEN`, terpental 16 voxel dalam 4 koma | shockwave 3 langkah (ukuran `RING_1..3`); 8 percik `steel`/`ochre-hi`; 6 serpih `stone`; lentera berayun 6° lalu diam dalam < 3 s; debu terhambur | trauma 0,6; kilatan 60 ms |
| `seal` (kertas > batu) | melayang dengan 2 ayunan (tanpa speedlines); di awal `effect` terbelah menjadi dua pita `OFUDA` | batu diganti `ROCK_SEALED` di 1400 ms | pita membungkus batu: vertex shader menekuk strip mengikuti silinder pembungkus, 3 koma per pita, pita kedua +120 ms; cincin tekanan ke dalam 1220-1540 ms | tanpa shake, tanpa kilatan |
| `recoil` (seri) | kedua bidak melesat ke tengah (3 koma), beku 120 ms, lalu memantul mundur 12 cm dengan pantulan 2 cm | sama | cincin di tengah; 6 partikel sesuai material (serpih batu, serpih kertas, percik baja) | trauma 0,35; kilatan 60 ms |

### 7.3 VFX khusus

- **Pita tebasan:**
  - strip 8 segmen mengikuti diagonal yang sama dengan sprite `SLASH` (kiri atas ke kanan bawah);
  - shader: alpha dari koordinat pita dengan tepi kuas sumi (noise ber-seed), ramp `steel` dengan tepi ink;
  - pudar dalam 3 langkah sampai 1300 ms.
- **Shockwave:**
  - cincin di compositor yang berpusat di titik benturan hasil proyeksi;
  - radius tumbuh dalam 3 langkah;
  - sampel di pita cincin digeser ±1 art pixel, sehingga hasilnya tetap warna palet;
  - paling banyak 2 cincin sekaligus.
- **Partikel:**
  - `InstancedMesh` voxel 1 art pixel, lintasan balistik dengan waktu koma;
  - pool 32, paling banyak 24 per clash;
  - semua acak dari `seedFrom("<sessionId>#<round>")` + mulberry32 (`clashScript.ts:117`), seed yang sama dengan partikel 2D.

### 7.4 Mode

- **Reduced:** semua pose langsung di frame akhir (gambar diam akhir sama dengan 2D); tanpa shake, punch, kento, kilatan, dan partikel terbang.
- **Instant:** sama, dengan hold 0.
- **Calm:** beat tetap utuh; hanya ambient yang mati.

## 8. VFX meja (Liar's Table)

Intinya: chip dihitung secara fisik dan mengikuti `playHand` langkah demi langkah. Angka akhirnya selalu `chipsAfter` dari wasit.

Contoh nyata dari `docs/ui-ux-overhaul/03-liars-table-choreography.md` §4: hand 3, aturan Standard, chip sebelum hand kamu 24 dan lawan 16.

| Kejadian | Kamu | Lawan |
| --- | --- | --- |
| Klaim | rock | paper |
| Lock | rock (jujur) | scissors (bluff) |
| Call | menuduh lawan | menuduh kamu |

| t (ms) | Beat | 3D | Chip DOM (kamu / lawan) |
| --- | --- | --- | --- |
| 0 | `reveal_start` | whip ke `table_reveal` (atas meja) | 24 / 16 |
| 300 | `cards_flip` | kedua kartu lock berputar 4 koma, jarak 60 ms | 24 / 16 |
| 680 | `stamps` | rim kartu kamu `sage` (HONEST), rim kartu lawan `ochre` (BLUFF); stempel tetap DOM | 24 / 16 |
| 920 | `stake_transfer` | 4 chip terbang dari baki lawan ke bakimu, satu per 60 ms, lengkung 3 koma, lampu berdetak saat mendarat | 28 / 12 |
| 1400 | `call_verdict` (kamu menuduh) | tribunal 3 langkah; whip ke kartu klaim lawan; jolt (call pertama di hand ini); 4 chip penalti terbang dari lawan ke kamu | 32 / 8 |
| 2400 | `call_verdict` (lawan menuduh, salah) | tribunal tetap; whip ke kartu klaimmu; tanpa shake kedua; 4 chip dari lawan ke kamu | 36 / 4 |
| 3400 | `hand_settled` | palet pulih 3 langkah; kamera kembali ke POV; kartu bergeser ke tumpukan buang | 36 / 4 |

- **Chip:**
  - satu `InstancedMesh` berisi 40 instance, satu draw call;
  - setiap chip punya pemilik dan posisi baki, dan transfer memindahkan instance;
  - lengkung dihitung fungsi murni `(awal, akhir, tinggi) → pose` di langkah koma.
- **Pembayar tidak pernah di bawah 0.** Jumlah chip yang terbang adalah jumlah yang benar-benar dibayar di beat (`beat.amount`), bukan nilai nominal penalti.
- **Tribunal:** uniform palette state 0 → 1 → 2 → 3, masing-masing 60 ms dan bertangga, lalu kembali dengan cara yang sama. Gaya fade palet konsol 8-bit tanpa meniru palet konsol tertentu (R-30).
- **Dupa (jam fase):**
  - langkah = ⌈10 × sisa / total⌉, dengan sisa = `phaseDeadline − now` dan total 30 s (60 s saat menunggu duduk), sama dengan 10 segmen PhaseMeter;
  - bara `ochre-hi` saat sisa ≤ 10 s;
  - abu menumpuk per langkah;
  - tanpa asap, karena asap adalah loop.
- **Hand seri:** `stake_transfer` dengan amount 0 berarti tidak ada chip yang bergerak. Lampu gantung meredup satu langkah selama satu beat, menemani banner DOM "Draw: no chips move".

## 9. Audio-reactive

Intinya: tidak ada analisis FFT. Musiknya kita tulis sendiri (`SCORE`), dan cue clash kita ketahui dari script. Jadi reaksinya tepat dan deterministik.

### 9.1 Sumber waktu

- **API aditif di `AudioManager`:**

  ```ts
  musicClock(): {
    playing: boolean;
    startedAt: number;   // AudioContext seconds when the loop started
    now: number;         // ctx.currentTime
    layers: Record<MusicLayer, boolean>;
    level: number;       // effective music gain: 0 when muted or the slider is 0
  } | null
  ```

  `startedAt` diambil saat `bgm.ts` menjadwalkan sumber (`apps/client/src/audio/bgm.ts:61`, `ctx.currentTime + 0.05`; `// VERIFY` saat Fase 6).
- **Helper murni `drumHits(layer)`:** membaca `SCORE` (`apps/client/src/audio/music.ts:114`) dan mengembalikan offset ms untuk event `don` dan `ka` dalam loop 16 bar. Pola taiko layer duel ada di `music.ts:99`.

### 9.2 Reaksi

| Reaksi | Mode | Pemicu | Besar | Diskalakan oleh |
| --- | --- | --- | --- | --- |
| Denyut lentera | Full | setiap `don` / `ka` | +1 / +0,5 langkah, meluruh dalam 180 ms, di atas flicker ber-seed ±0,5 langkah | `level` × (duel 1, menu 0,5) |
| Hanyutan debu | Full | layer duel aktif | kecepatan × 1,1 | `level` |
| Flare lampu | Full + Calm | cue `impact-core` | +30%, meluruh selama `effect` | tidak (cahaya mengikuti kejadian, bukan suara) |
| Kilau bilah | Full + Calm | cue `slash-shing` | rim 1 koma di bilah | tidak |
| Debu terhambur | Full + Calm | cue `smash-clang` | burst 1 kali | tidak |
| Pendar kertas | Full + Calm | cue `seal-wrap` | +1 langkah di pita ofuda | tidak |
| Sisi pemenang | Full + Calm | stinger menang / kalah / seri | +1 / −1 langkah | tidak |

- **Muted = lentera diam**, karena tidak ada yang terdengar untuk diikuti. Flare benturan tetap muncul, karena ia bagian dari kejadian di meja.
- **Reduced motion:** semua reaksi di atas mati. Yang tersisa hanya gambar diam akhir.
- **Biaya:** satu pembacaan objek per frame, tanpa `getFloatTimeDomainData`.
- **Tab tersembunyi:** BGM memudar (aturan ADR 014) dan loop stage berhenti.

## 10. Larangan dan persetujuan

### 10.1 Anti primitive slop

- [ ] Tidak ada `BoxGeometry`, `SphereGeometry`, atau `TorusKnotGeometry` polos dengan material default. Setiap mesh berasal dari voxel sprite yang disetujui atau builder room kit di bagian 6.
- [ ] Tidak ada `MeshStandardMaterial` / `MeshBasicMaterial` default. Semua objek memakai `StageMaterial`, dan semua output lewat compositor.
- [ ] Tidak ada objek melayang di ruang kosong. Ruangan selalu mengelilingi objek, dan clear color adalah langkah ruangan tergelap.
- [ ] Tidak ada orb bercahaya, lens flare, god ray, kabut bloom, pinggiran chromatic aberration, atau blur DOF. Pixel art harus tetap tajam.
- [ ] Palette audit 100% di setiap demo galeri dan di kedua tema.

### 10.2 Anti klise

- **Tidak dipakai:**
  - aksara palsu atau acak (kanji, kana);
  - kelopak sakura, motif matahari terbit, torii;
  - ninja atau samurai, koi, siluet Fuji.
- **Rasa Jepang datang dari material dan teknik:**
  - washi, sumi, lak, anyaman tatami;
  - chōchin, kōro;
  - ofuda tanpa aksara;
  - bokashi dan kento.

### 10.3 Persetujuan aset (R-23)

- Aset 3D baru tampil di kartu galeri "Stage 3D" di `#__ui`, di kedua tema, lengkap dengan hasil palette audit:
  - room kit;
  - bidak voxel dan sembilan skin;
  - lentera, dupa, kartu, chip;
  - pita tebasan, ofuda, dan cincin.
- User menyetujui sebelum aset itu muncul di Arena. Ini sama dengan proses `CHIP`, `CARD_BACK`, dan `LOCK` di F3 dan sprite clash di Fase 6.
- Ukuran art pixel (2 atau 3 CSS px) diputuskan di persetujuan yang sama.
