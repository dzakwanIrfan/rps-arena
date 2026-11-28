# 04 · Performa, memori, dan keamanan E2E

> **Status:** rancangan, 2026-11-28. Satu-satunya yang sudah dijalankan adalah probe WebGL di Chrome headless (dokumen 01 §1.6).
>
> - **Hari ini:** tidak ada WebGL. E2E hijau dengan 11 langkah `e2e-all`.
> - **Rancangan:**
>   - anggaran performa;
>   - siklus hidup renderer dan dispose;
>   - kebijakan fallback;
>   - rencana E2E yang menjaga suite lama tetap hijau.
> - **Bacaan pertama:** bagian 5 (context loss), 6 (kebijakan kapabilitas), dan 7 (E2E). Bagian 2 dan 3 untuk saat implementasi.

## Kamus kecil

| Istilah | Arti |
| --- | --- |
| draw call | Satu perintah gambar ke GPU. Semakin sedikit, semakin ringan. |
| program | Shader yang sudah dikompilasi. Setiap kombinasi material baru bisa memicu kompilasi yang bikin patah-patah. |
| DPR | `devicePixelRatio`: jumlah pixel perangkat per CSS px. |
| `device-pixel-content-box` | Mode ResizeObserver yang memberi ukuran elemen dalam pixel perangkat yang tepat. |
| quality tier | Tingkat isi stage (high, medium, low, flat), disesuaikan dengan kemampuan perangkat. |
| governor | Pengukur waktu frame yang menurunkan tier kalau frame mulai lambat. |
| p95 | Waktu frame yang tidak dilampaui oleh 95% frame. |
| `ResourceScope` | Pencatat semua objek GPU yang dibuat, supaya semuanya bisa di-dispose sekaligus. |
| pool | Objek yang dipakai ulang, misalnya 40 chip, bukan dibuat dan dibuang setiap ronde. |
| LRU | Cache yang membuang entri yang paling lama tidak dipakai saat penuh. |
| preflight | Pengecekan kemampuan WebGL saat idle setelah sign in, sebelum slot gameplay pertama tampil. |
| override | Nilai `globalThis.__RPS_STAGE__` yang disuntik `launchChrome` untuk memaksa mode stage. |
| palette audit | Cek bahwa setiap pixel stage adalah warna palet. |
| leak test | Memutar ulang demo berkali-kali dan memastikan memori kembali ke angka awal. |

## 1. Anggaran

Intinya: angka di bawah adalah **target**. Yang belum diukur ditulis "tidak diukur", dan tidak boleh dilaporkan sebagai hasil (R-36, R-40).

Kolom "Hari ini" diukur di Fase 6 (2026-11-29) dengan `node scripts/measure-stage.mjs --runs 3 --chunk`: 1280×800 dan 375×667, SwiftShader dan `--enable-gpu` (AMD Radeon, radeonsi), throttle CPU 1× dan 4×, median p95 dari 3 run, beban 9 demo clash + reveal meja. DPR emulasi 1.

| Item | Anggaran | Cara ukur | Hari ini |
| --- | --- | --- | --- |
| Draw call per frame | ≤ 60 | `renderer.info.render.calls` dengan `info.autoReset = false` dan `info.reset()` per frame, karena satu frame terdiri dari beberapa pass | 26 (frame tersibuk, duel + meja) |
| Segitiga per frame | ≤ 50.000 | `renderer.info.render.triangles` | 22.010 |
| Program shader | ≤ 8 | `renderer.info.programs.length` | 6 |
| Texture | ≤ 16 | `renderer.info.memory.textures` | 4 |
| Geometri | ≤ 64 (ruangan ≤ 6, LRU voxel ≤ 32, sisanya kartu, chip, dan FX) | `renderer.info.memory.geometries` | 32 untuk duel + meja; 69 di galeri yang juga membangun scene room, pieces, dan props (khusus dev) |
| Fill resolusi seni | ≤ 0,06 MP | ukuran G-buffer | 0,050 MP di 1280 (444×112), 0,011 MP di 375 (151×72) |
| Fill blit | ≤ 2 MP (DPR cap 2) | ukuran canvas | 0,20 MP di 1280 (888×224, k 2, DPR 1); DPR 2 dihitung di bagian 2 |
| JS per frame | ≤ 2 ms (koreografi, instancing, anchor) | `performance.now()` di sekitar fungsi frame; trace CDP | p95 1,0 ms (1×); 2,7–4,0 ms dengan throttle 4× |
| Waktu frame | p95 ≤ 16,7 ms di laptop ini dengan `--enable-gpu`; p95 ≤ 33 ms dengan CPU throttle 4× | protokol bagian 8.2 | p95 16,7 ms (GPU dan SwiftShader, 1×); 33,3–33,4 ms dengan throttle 4×, yaitu tepat dua vsync, 0,3–0,4 ms di atas angka anggaran (dicatat sebagai batas) |
| Chunk stage | ≤ 180 KB gzip | `vite build` + ukuran gzip chunk | 156,5 KB gzip (602,4 KB minified) |
| Stage siap | ≤ 300 ms setelah slot pertama tampil (preflight sudah berjalan saat idle) | timestamp di stage store | 271–278 ms (median, dari klik galeri sampai `running`, dev server) |
| Idle Calm | 0 frame baru saat tidak ada beat | score-row "Frames" | 0 frame (`e2e-stage`) |
| Ambient Full | ≤ 30 fps saat tidak ada beat | score-row "Frames" per detik | sekitar 21 fps (43 frame dalam 2 s, `e2e-stage`) |

## 2. Matematika pixel scale

Intinya: satu art pixel selalu menjadi `k` pixel buffer, dan `k` selalu bilangan bulat. Dengan begitu tepi pixel tetap tajam di DPR berapa pun.

```text
ART_CSS = 2                                     // ukuran art pixel dalam CSS px (Fase 2 bisa memilih 3)
dprEff  = min(devicePixelRatio, 2)              // aturan brief: DPR dibatasi 2
device  = ukuran slot dari ResizeObserver 'device-pixel-content-box',
          disesuaikan ke dprEff (fallback: round(contentRect × dprEff))
k       = max(1, round(ART_CSS × dprEff))       // pixel buffer per art pixel
art     = floor(device / k)                     // ukuran G-buffer dan final RT
pad     = device − art × k                      // letterbox (≤ k − 1), dibagi dua sisi
canvas.width/height = device;  ukuran CSS canvas = ukuran slot
```

Contoh (lebar slot mengikuti padding kartu Arena; angka final diukur di Fase 3):

| Viewport | DPR | Contoh slot (CSS) | dprEff | k | Buffer | Art (G-buffer) | Pixel seni | Catatan |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 320×568 | 2 | 256×144 | 2 | 4 | 512×288 | 128×72 | 9.216 | ponsel kecil |
| 375×667 | 3 | 311×144 | 2 | 4 | 622×288 | 155×72 (pad 2) | 11.160 | browser memperbesar buffer 2× ke layar 3× (1,5×), jadi tepi sedikit lembut. Opsi tier high: dprEff 3, k 6 |
| 1280×800 | 1 | 760×224 | 1 | 2 | 760×224 | 380×112 | 42.560 | laptop |
| 1280×800, zoom 125% | 1,25 | 608×224 | 1,25 | 3 | 760×280 | 253×93 (pad 1, 1) | 23.529 | art pixel = 2,4 CSS px, tetap tajam |
| 1920×1080 | 2 | 960×224 | 2 | 4 | 1920×448 | 480×112 | 53.760 | monitor besar |

- **Dukungan browser:** ResizeObserver `device-pixel-content-box` memberi ukuran pixel perangkat yang tepat di Chromium dan Firefox. Di Safari dipakai fallback `contentRect × dprEff` yang dibulatkan (`// VERIFY` dukungan Safari).
- **DPR berubah** (jendela pindah monitor, zoom): listener `matchMedia('(resolution: …dppx)')` menghitung ulang `k`.
- **Render target** hanya dibuat ulang kalau ukuran art berubah. RT lama di-dispose dulu. Perubahan ukuran dikumpulkan per animation frame.

## 3. Quality tier dan governor

Intinya: tier mengatur isi stage, bukan resolusinya. Resolusi seni sudah kecil di semua tier.

| Tier | Kapan dipilih | Isi |
| --- | --- | --- |
| high | renderer hardware, `hardwareConcurrency ≥ 8`, dan p95 < 12 ms di 2 detik render pertama | debu 128, halo, blob shadow 8, planar shadow (opsi), denyut lentera, ambient 30 fps |
| medium | default renderer hardware | debu 64, halo, blob shadow 6, denyut lentera |
| low | p95 > 20 ms selama 3 s, atau `navigator.deviceMemory ≤ 2` | tanpa debu dan halo, blob shadow 4, ambient mati (seperti Calm) |
| flat | aturan `decideStageMode` (bagian 6), atau p95 > 33 ms selama 3 s di tier low | UI 2D |

Governor:

- Waktu frame dicatat selama ada render aktif, dalam jendela 120 frame.
- Tier turun kalau p95 melewati ambang selama 3 detik.
- Tier hanya naik di batas ronde atau hand, supaya tidak bolak-balik di tengah permainan.
- Tier tercatat di score-row "Stage tier".

### 3.1 Render on demand dan pause

- **Loop** (`renderer.setAnimationLoop(fn)`) berjalan hanya selama salah satu kondisi ini benar:
  - ada track aktif;
  - kamera sedang bergerak;
  - ada partikel hidup;
  - ambient Full sedang menyala.
  
  Selain itu `setAnimationLoop(null)`. Setiap perubahan state merender tepat satu frame.
- **Pause** saat:
  - layar bukan Arena (`screenFromHash`, pola `watched()` di `apps/client/src/match/clashSequencer.ts:36`);
  - slot di luar viewport (IntersectionObserver);
  - `document.hidden` (`Timer.connect(document)` mencegah delta raksasa saat kembali).

### 3.2 Pemanasan shader

- Preflight membangun semua material, memanggil `renderer.compileAsync(scene, camera)` (`KHR_parallel_shader_compile`), lalu sekali merender setiap material VFX ke target 1×1.
- Clash pertama tidak menunggu kompilasi.
- Lamanya dicatat di score-row "Warm-up".

## 4. Siklus hidup dan dispose

Intinya: satu renderer hidup selama pemain signed in. Ronde baru memakai ulang pool. Semua yang dibuat tercatat, dan semuanya di-dispose saat teardown.

### 4.1 `ResourceScope`

```ts
const scope = createResourceScope();
const geometry = scope.track(new BufferGeometry());   // geometry, material, texture, render target
scope.live();      // { geometries, materials, textures, targets }
scope.dispose();   // dispose() on everything tracked, newest first; live() is all zero afterwards
```

- Setiap objek three yang memegang resource GPU dibuat lewat `scope.track()`.
- Aturan review: tidak ada `new …Geometry`, `new …Material`, `new …Texture`, atau `new WebGLRenderTarget` di luar builder yang menerima scope.
- **Uji di Vitest node:** objek three memancarkan event `dispose` saat `dispose()` dipanggil, sehingga tes cukup menghitung event itu, tanpa WebGL.
- `Object3D.dispose()` (baru di r186) tidak diandalkan sampai isinya terdokumentasi (`// VERIFY`).

### 4.2 Pool

| Pool | Ukuran | Diisi | Dikembalikan |
| --- | --- | --- | --- |
| Chip | 40 (`InstancedMesh`) | meja mulai | meja selesai (`count = 0`, tidak di-dispose) |
| Partikel | 32 | clash | beat `settle` |
| Debu | 128 (sesuai tier) | stage mulai | tidak pernah (dipakai ulang) |
| Pita tebasan, ofuda, cincin | masing-masing 2 | clash | beat `settle` |
| Kartu | 4 mesh | stage mulai | tidak pernah |

LRU voxel berisi paling banyak 32 entri dengan kunci `"<sprite>|<kelas palet>"`. Entri yang dibuang langsung men-dispose geometrinya. Skin kedua pemain dan semua frame clash muat di dalamnya.

### 4.3 Pemicu

| Pemicu | Aksi |
| --- | --- |
| Sign out | `stage.dispose()`: `scope.dispose()`, `renderer.dispose()`, canvas dilepas. Sign in berikutnya membuat yang baru |
| HMR dispose | sama, mengikuti pola `apps/client/src/audio/installDirector.ts` |
| Setelan "3D stage" dimatikan | dispose, lalu flat |
| Context hilang dua kali | dispose, flat sampai reload |
| Play Again, rematch, hand berikutnya | **tidak** dispose: track di-reset, pool dikembalikan |
| Ganti tema | hanya texture palet yang diperbarui |
| Resize | RT dibuat ulang hanya bila ukuran art berubah |

### 4.4 Loop, timer, dan listener

- Hanya ada satu pemilik loop (`setAnimationLoop`). Tidak ada `requestAnimationFrame` liar.
- Timer memakai `setTimer` yang di-inject, seperti `DirectorDeps` (`apps/client/src/audio/director.ts:47-56`), sehingga tes bisa memakai fake timer.
- Saat teardown:
  - `Timer.disconnect()` dan `Timer.dispose()`;
  - `disconnect()` untuk ResizeObserver dan IntersectionObserver;
  - semua listener DOM yang didelegasikan dilepas lewat satu daftar.

## 5. Context loss

Intinya: kehilangan context tidak boleh menghentikan permainan. DOM sudah ada, jadi cukup pindah ke flat.

1. **`webglcontextlost`:**
   - panggil `event.preventDefault()` supaya restore mungkin terjadi;
   - stage state menjadi `lost`;
   - **di frame yang sama**, `.arena[data-stage="flat"][data-stage-reason="context-lost"]`, dan permainan berlanjut di 2D.
2. **`webglcontextrestored`:**
   - three menginisialisasi ulang state-nya (`// VERIFY` di Fase 1). Data CPU kita tetap utuh, karena typed array tidak pernah dibuang setelah upload;
   - texture palet di-upload ulang (`needsUpdate`), lalu `compileAsync`;
   - kembali ke 3D **di batas ronde atau hand berikutnya**, tidak di tengah beat.
3. **Kehilangan kedua** di sesi yang sama: dispose, lalu flat sampai reload.

Pengujian memakai `WEBGL_lose_context.loseContext()` lalu `restoreContext()` lewat hook dev. Probe sudah membuktikan keduanya berjalan tanpa warning dengan `--enable-unsafe-swiftshader` (dokumen 01 §1.6).

## 6. Kebijakan kapabilitas

Intinya: satu fungsi murni memutuskan mode stage dari input yang di-inject. Setiap baris tabel keputusan punya unit test.

```ts
interface StageEnv {
  search: string;                         // location.search: ?stage=flat|3d
  override: '3d' | 'flat' | null;         // globalThis.__RPS_STAGE__, injected by launchChrome
  setting: { enabled: boolean };          // rps:stage
  forcedColors: boolean;                  // matchMedia('(forced-colors: active)')
  saveData: boolean;                      // navigator.connection?.saveData
  rollout: Record<'duel' | 'table', boolean>;
  surface: 'duel' | 'table';
  probe: null | { ok: false; why: 'no-webgl2' } | { ok: true; renderer: string };
  lostCount: number;
}
declare function decideStageMode(env: StageEnv): { mode: '3d' | 'flat'; reason: StageReason };
```

Urutan barisnya ada di dokumen 02 §4.1. Hasil probe dibaca sebagai berikut:

| Hasil probe | Tafsiran | Dasar |
| --- | --- | --- |
| `getContext('webgl2')` `null` + `webglcontextcreationerror` | `no-webgl2` | probe `--disable-gpu --disable-software-rasterizer`: nol warning |
| renderer cocok `/swiftshader\|llvmpipe\|software\|basic render/i` | `software-renderer` (kecuali dipaksa URL atau override) | probe default dan `--enable-unsafe-swiftshader` |
| renderer lain (misalnya `ANGLE (AMD, AMD Radeon Graphics …)`) | `auto` → 3d | probe `--enable-gpu` |
| `failIfMajorPerformanceCaveat` | **tidak dipakai** | tetap memberi context di SwiftShader |
| `typeof WebGL2RenderingContext` | **tidak cukup** | tetap `true` walau context gagal |

### 6.1 Preflight

1. Saat idle setelah sign in (`requestIdleCallback`, dengan fallback `setTimeout`), jalankan `import('./stage/runtime')`.
2. Buat renderer dengan:
   - `antialias: false`, `depth: false`, `stencil: false`. Canvas tidak butuh depth, karena scene digambar ke RT yang punya depth sendiri;
   - `powerPreference: 'high-performance'`;
   - `alpha: true` dan compositor menulis alpha 1,0. MDN menulis "Avoid alpha:false, which can be expensive" (`// VERIFY` dengan pengukuran);
   - listener `webglcontextcreationerror`.
3. Baca `UNMASKED_RENDERER_WEBGL`, lalu jalankan `decideStageMode`.
4. Kalau hasilnya flat, panggil `renderer.dispose()` lalu lepas referensinya.
5. Keputusan ini berlaku untuk sesi tersebut, dan baru dipakai di batas ronde berikutnya.

Pemain tanpa GPU akan melihat warning SwiftShader di console mereka sendiri. Itu tidak berbahaya. E2E tidak pernah sampai ke langkah ini kecuali memang diminta (bagian 7).

## 7. Rencana E2E

Intinya: suite lama berjalan flat dan tidak pernah memuat three. Jalur 3D diuji terpisah di galeri `#__ui`, tanpa akun dan tanpa biaya.

### 7.1 `launchChrome({ stage })` di `scripts/lib/cdp.mjs`

| Nilai | Yang dilakukan | Dipakai oleh |
| --- | --- | --- |
| `'flat'` (default) | `Page.addScriptToEvaluateOnNewDocument({ source: "globalThis.__RPS_STAGE__ = 'flat'" })` tepat setelah `Page.connect`, sebelum navigasi apa pun. App tidak pernah mengimpor three dan tidak pernah membuat context | 11 langkah `e2e-all` hari ini |
| `'3d'` | menyuntik `'3d'` dan menambah `--enable-unsafe-swiftshader` | `e2e-stage`, dan E2E gameplay dengan `--stage 3d` |
| `'auto'` | tidak menyuntik apa pun (kebijakan produksi) | uji kebijakan di `e2e-stage` (dengan `--enable-unsafe-swiftshader`) |
| `gpu: true` (tambahan) | menambah `--enable-gpu` (jalur hardware, probe D) | pengukuran performa |

Script menerima flag `--stage flat|3d|auto`, sejajar dengan `--reduced-motion`.

### 7.2 `scripts/e2e-stage.mjs` (baru, di galeri `#__ui`, tanpa sign in)

| # | Cek | Lulus bila |
| --- | --- | --- |
| 1 | override flat | tidak ada `.stage-slot` yang running; daftar network tidak berisi chunk stage atau three |
| 2 | auto + `--enable-unsafe-swiftshader` | `data-stage-reason="software-renderer"`, flat, nol masalah console |
| 3 | override 3d | `data-stage-state="running"`; leluhur canvas `aria-hidden`; `pointer-events` terhitung `none`; "Frames" > 0 |
| 4 | 9 demo clash | setiap demo mencapai `data-clash="done"`; urutan `data-stage-shot` sesuai daftar; `data-stage-busy="false"` di akhir; durasi 2420 ± 100 ms |
| 5 | demo reveal | chip DOM 24/16 → 28/12 → 32/8 → 36/4; urutan shot `table_reveal`, `table_tribunal_them`, `table_tribunal_you`, `table_settle` |
| 6 | palette audit | histogram final RT setiap demo ⊆ palet, di Parchment dan Slate |
| 7 | reduced motion (`reducedMotion: true`) | semua `data-stage-transition="cut"`; jumlah shake 0; stage motion `calm`; clash ≤ hold 300 ms |
| 8 | Calm idle | selama 2 s tanpa beat, "Frames" tidak bertambah |
| 9 | context loss | `loseContext()` → flat dalam 1 frame (`context-lost`); `restoreContext()` → 3d di demo berikutnya; loss kedua → tetap flat |
| 10 | leak | 20 replay clash + 5 replay reveal: `info.memory` dan `programs.length` sama dengan baseline setelah replay pertama; `scope.live()` konstan; heap JS naik < 2 MB setelah `HeapProfiler.collectGarbage` |
| 11 | aksesibilitas | jumlah elemen yang bisa difokus di Arena sama antara flat dan 3d; stage tidak memindah fokus |
| 12 | keamanan | `sceneSummary()` tidak memuat move atau skin lawan sebelum `resolved` atau reveal |
| 13 | console | nol masalah di `page.problems` |

### 7.3 E2E gameplay dengan `--stage 3d` (di checkpoint)

| Script | Mulai fase | Yang dibuktikan |
| --- | --- | --- |
| `e2e-duel --stage 3d` | 3 | tombol move tetap bisa diklik di layout 3D; uji kebocoran lulus |
| `e2e-rematch --stage 3d`, `--stage 3d --reduced-motion` | 4 | Play again di mode 3D; tidak ada stage atau BGM ganda; `waitStageIdle` |
| `e2e-skins --stage 3d` | 4 | kelas palet skin lawan tetap di `.clash-actor--them .clash-actor__face svg`; skin tidak terlihat sebelum resolve |
| `e2e-table --stage 3d` | 5 | meja 3D; berbiaya (tiga app Extend + NoSQL); saldo test user 2 harus ≥ 20 RPSC |

### 7.4 `e2e-all` dan `pnpm play`

- **`e2e-all`:** 11 langkah lama tidak berubah dan tetap flat. Ditambah satu langkah baru, "3D stage on the gallery (no account)" (`e2e-stage.mjs`).
- **`pnpm play`:** default `auto`. Jendela Chrome yang terlihat memakai GPU asli. Opsi `--stage flat|3d` tersedia untuk membandingkan.

## 8. Tes unit dan protokol ukur

### 8.1 Modul murni yang dites di Vitest node

Semua tes di bawah berjalan tanpa WebGL.

| Modul | Yang dites |
| --- | --- |
| kebijakan kapabilitas | setiap baris tabel dokumen 02 §4.1, dan tafsiran string renderer |
| setelan | parse, default, dan data rusak (pola `audio/settings.ts`) |
| palet | parse hex, perakitan ramp, urutan luminance, dan perubahan tema |
| pixel scale | contoh-contoh di bagian 2 |
| voxelizer | jumlah voxel, sisi tanpa yang internal, determinisme, anggaran segitiga |
| room kit | jumlah vertex dan bounding box. Kelas geometri three berjalan di Node |
| kamera | spring tiba dalam T, shot per beat, dan interupsi Skip |
| koreografi | pose di waktu t untuk setiap jenis; benturan tepat di 960 ms; kuantisasi koma 12 fps |
| chip | jumlah instance yang terbang = `beat.amount`; pembayar tidak pernah negatif |
| audio-reactive | `drumHits` dari `SCORE`, skala `level`, muted = 0 |
| `ResourceScope` | semua event `dispose` terpancar dan `live()` menjadi nol |
| stage director | deps di-inject, pola `audio/director.test.ts` |
| keamanan | `sceneSummary()` sebelum resolve tidak memuat move lawan |

### 8.2 Protokol ukur

- **Alat:** CDP `Tracing` atau `Performance.getMetrics`, `Emulation.setCPUThrottlingRate({ rate: 4 })`.
- **Viewport:** 1280×800 dan 375×667.
- **Jalur GPU:** `--enable-gpu` (Radeon di mesin ini) dan SwiftShader.
- **Hasil:** tiga run, median dari p95.
- **Pelaporan:** angka hanya ditulis setelah diukur dengan protokol ini. Sebelum itu tulis "tidak diukur" (R-36, R-40).
