# 05 · Rencana implementasi bertahap

> **Status:** rencana, 2026-11-28. Fase 1 baru dimulai setelah user menyetujui dokumen 01 sampai 05 (Fase 0).
>
> - **Satu fase = satu checkpoint:** perubahan kecil yang fokus, tes dan E2E hijau, lalu laporan singkat di akhir. Tanpa Mentor Mode (`CLAUDE.md`).
> - **Fase yang berhenti untuk user:**
>   - Fase 2: persetujuan aset (R-23);
>   - Fase 4: review koreografi sebelum 3D menjadi default di duel klasik;
>   - Fase 5: izin biaya, karena `e2e-table` butuh tiga app Extend dan NoSQL menyala.
> - **Commit** mengikuti pola `feat(stage-pN): …` dan hanya dibuat kalau user memintanya.
> - **`docs/progress.md`:** rangkaian ini menjadi satu baris, **Phase 15 · Three.js stage (ADR 015, `docs/threejs-immersion/`)**, yang diperbarui di setiap checkpoint.

## 1. Ringkasan fase

| Fase | Nama | Yang terlihat pemain | Berhenti untuk user? | Risiko E2E |
| --- | --- | --- | --- | --- |
| 0 | Lima dokumen ini | tidak ada | ya (persetujuan rencana) | tidak ada |
| 1 | Core stage dan E2E fallback | tidak ada (flat untuk semua orang; 3D hanya lewat `?stage=3d` dan galeri) | tidak | tinggi (`launchChrome` berubah; satu warning pun menggagalkan suite) |
| 2 | Ruang dan aset voxel | tidak ada sampai disetujui | ya (R-23) | rendah |
| 3 | Kamera, director, setelan, duel `in_session` | kartu Account "Stage"; 3D duel masih di balik `?stage=3d` | tidak | sedang (layout 3D, kartu baru) |
| 4 | Clash 3D + VFX, lalu 3D default untuk duel klasik | duel 3D bagi pemain dengan GPU | ya (review koreografi) | sedang (kartu hasil di 3D, `e2e-skins`) |
| 5 | Liar's Table 3D | meja 3D | ya (izin biaya Extend) | tinggi (layout meja, live `e2e-table`) |
| 6 | Polish: audio-reactive, tier, pengukuran | ambient Full, tier otomatis | tidak | rendah |

Urutan dan ketergantungan:

```text
0 ─► 1 ─► 2 ─► 3 ─► 4 ─► 5 ─► 6
                    │
                    └─► 6a (musicClock + drumHits) boleh dikerjakan lebih awal, tanpa efek visual
```

Duel klasik dibangun sebelum Liar's Table (keputusan user 2026-11-28). Alasannya: duel bisa diverifikasi live tanpa biaya lewat `e2e-duel` dan `e2e-rematch` (wasit lokal), dan beat-nya sudah pasti (2420 ms).

## 2. Aturan yang berlaku di setiap fase

- **Pemeriksaan wajib:**
  - `pnpm typecheck`, `pnpm test`, `pnpm lint`;
  - `node scripts/e2e-all.mjs` dengan `pnpm dev` berjalan;
  - mulai Fase 1, juga `node scripts/e2e-stage.mjs`.
  
  Jangan mengedit file app saat E2E berjalan, karena HMR me-reload halaman dan reload berarti sign out.
- **Sebelum commit:** `pnpm scan:secrets`.
- **Kontrak E2E:** teks atau selector yang berubah dipindah bersama script-nya dalam commit yang sama (`.claude/rules/ui-design.md` §10).
- **Batas zona:**
  - tidak ada perubahan Admin Portal;
  - tidak ada permission IAM baru;
  - tidak ada perubahan server, AMS, AGS, atau Extend. Stage 3D murni Zona 1.
- **antislop DURING:** fase yang menyentuh UI, CSS, layout, atau copy ditutup laporan Delivery Gate (core + human, ui, layoutmobile, copywriting) dengan bukti per butir. R-35 berarti setiap kontrol yang disentuh diklik, dan hasilnya dicatat.
- **Gerbang anti slop 3D** (dokumen 03 §10), dicek di setiap fase yang relevan:
  - palette audit 100%;
  - tanpa primitive polos;
  - tanpa klise budaya;
  - tanpa warning console;
  - tanpa API deprecated (`PCFSoftShadowMap`, `Clock`, nama ColorManagement r177).
- **Copy:** Inggris, sentence case, tanpa em dash (`git grep -nP '\x{2014}'` kosong di file yang disentuh), dan CTA menyebut aksinya.
- **Angka:** hanya angka yang benar-benar diukur yang dilaporkan. Sisanya "tidak diukur" (R-36, R-40).
- **`docs/journal.md`** milik user dan tidak disentuh.

## 3. Rincian per fase

### Fase 1 · Core stage dan E2E fallback

**Tujuan:** fondasi yang terbukti aman.

- App tetap flat untuk semua pemain (`data-stage-reason="rollout"`).
- Jalur 3D hidup di galeri dan di `?stage=3d`.
- Tidak ada perubahan visual bagi pemain.

**Scope file:**

- `apps/client/package.json` + lockfile: `three@0.187.0` (exact) dan `@types/three@0.187.0` (dev).
- `docs/adr/015-stage-3d-pixel-bertinta.md` (baru).
- `.claude/rules/ui-design.md`: §1, §4b baru, §5, §10, dan §11 sesuai dokumen 02 §10. `docs/DESIGN.md` mendapat ringkasannya.
- `apps/client/src/stage/` (baru), semuanya dengan tes:
  - `capability.ts`, `settings.ts`, `palette.ts`, `pixelScale.ts`, `resources.ts`;
  - `rollout.ts`, `stageStore.ts`, `StageSlot.tsx` (+ `useStageSlot`), `installStage.ts`.
- `apps/client/src/stage/runtime/` (chunk lazy):
  - `StageRuntime.ts`;
  - `pipeline/gbuffer.ts`, `pipeline/compositor.ts` (+ GLSL), `pipeline/blit.ts`;
  - `scene/calibration.ts` (khusus galeri dev).
- `apps/client/src/main.tsx` (`installStage()` setelah `installDirector()`, khusus app).
- `apps/client/src/panels/MatchPanel.tsx`: atribut `.arena[data-stage][data-stage-reason]` dan score-row stage di `ArenaDebug`.
- `apps/client/src/dev/Gallery.tsx`: kartu "Stage 3D (dev)" berisi kalibrasi palet, mode dan alasannya, tombol lose/restore context, dan hasil palette audit.
- `scripts/lib/cdp.mjs` (opsi `stage`), `scripts/lib/e2e.mjs` (`waitStageIdle`), `scripts/e2e-stage.mjs` (baru), `scripts/e2e-all.mjs` (langkah baru), `scripts/play-two.mjs` (`--stage`).
- `docs/progress.md`.

**Detail implementasi:**

1. **ADR 015** ditulis dari dokumen 01 §4, 02 §1, §4, dan §10, serta 04 §6 dan §7.
2. **`decideStageMode`** murni dengan unit test per baris tabel (dokumen 02 §4.1 dan 04 §6).
3. **Setelan `rps:stage`** `{ v: 1, enabled, calm }`, dengan pola `audio/settings.ts`.
4. **`stageStore`:**
   - snapshot `{ mode, reason, state, tier, motion, artSize, frames, drawCalls, geometries, textures, programs, losses, frameP95 }`;
   - `subscribe` dan hook `useStage()`.
5. **`installStage()`:**
   - dipasang di level modul seperti `installDirector()`;
   - preflight saat idle setelah sign in, teardown saat sign out;
   - HMR dispose.
6. **`StageRuntime`:**
   - renderer dengan opsi dokumen 04 §6.1;
   - `Timer`, loop on demand, dan docking canvas;
   - ResizeObserver `device-pixel-content-box` dan IntersectionObserver;
   - handler context loss/restore, lalu `dispose()`;
   - `window.__rpsStageDebug` khusus dev: `audit()`, `loseContext()`, `restoreContext()`, `sceneSummary()`, `info()`.
7. **Pipeline:**
   - G-buffer + `DepthTexture`;
   - compositor: ramp + dither + outline saja di fase ini;
   - blit dengan skala bulat.
8. **Palet** dirakit dari token CSS, dengan listener pergantian tema.
9. **Scene kalibrasi** (khusus dev, diberi label): papan ramp dengan gradasi cahaya untuk memeriksa palet dan pixel scale. Scene ini bukan dekorasi dan tidak pernah tampil di Arena.
10. **E2E:**
    - opsi `stage` di `launchChrome` beserta flag-nya;
    - `e2e-stage` cek 1, 2, 3, 6 (kalibrasi), 9, 10 (baseline), dan 13 (dokumen 04 §7.2);
    - langkah baru di `e2e-all`.
11. **Ukur chunk stage** (`vite build` + gzip) dan catat angkanya. Anggarannya 180 KB.
12. **Probe `// VERIFY`:**
    - memindah canvas antar parent tidak menghapus context;
    - perilaku three setelah `webglcontextrestored`;
    - warna palet tetap tepat setelah pipeline (palette audit).

**Anti-Slop Checklist:**

- [ ] Tidak ada perubahan bagi pemain. Arena flat secara default, dan screenshot 320 dan 1280 di kedua tema sama dengan sebelumnya.
- [ ] Scene kalibrasi hanya di galeri dev dan diberi label. Tidak ada scene primitive yang dikirim ke pemain.
- [ ] Palette audit 100% di kalibrasi, di kedua tema.
- [ ] `git grep` bersih dari `PCFSoftShadowMap`, `new Clock`, `fromWorkingColorSpace`, dan `toWorkingColorSpace`.
- [ ] Slot `aria-hidden`, `pointer-events: none`, dan tidak ada elemen yang bisa difokus di dalamnya (R-39).
- [ ] Istilah developer hanya di Debug Drawer (`ui-design.md` §8).

**Definition of Done:**

- Tes unit baru lulus: policy, settings, palette, pixelScale, resources.
- `typecheck`, `test`, dan `lint` hijau.
- `e2e-all` hijau dengan 11 langkah lama dan 1 langkah baru, semuanya flat.
- `e2e-stage` (cek Fase 1) hijau dengan nol masalah console.
- Ukuran chunk tercatat di `docs/progress.md`. Kalau lebih dari 180 KB, dicatat sebagai utang beserta penyebabnya.
- ADR 015 dan amandemen `ui-design.md` masuk commit yang sama dengan kodenya (kalau user meminta commit).

### Fase 2 · Ruang dan aset voxel

**Tujuan:** semua aset 3D ada dan disetujui sebelum dipakai di Arena.

**Scope file:**

- `apps/client/src/stage/voxel.ts` + tes (murni).
- `apps/client/src/stage/runtime/materials/stageMaterial.ts` (+ GLSL, model cahaya dokumen 03 §4).
- `apps/client/src/stage/runtime/scene/`:
  - `room.ts` (tatami, shoji, zataku, zabuton);
  - `lamp.ts`, `lantern.ts`, `incense.ts`;
  - `pieces.ts` (bidak per skin dan frame clash);
  - `cards.ts`, `chips.ts`.
- `apps/client/src/dev/Gallery.tsx`: kartu "Stage 3D (pending approval)".
- `.claude/rules/ui-design.md` §5: baris aset 3D baru, ditulis setelah disetujui.

**Detail implementasi:**

1. Voxelizer dari dokumen 03 §5: peran ke ramp lewat probe kelas palet, profil kedalaman per material, greedy meshing, dan LRU 32.
2. Room kit dengan proporsi dokumen 03 §6; geometri statis digabung menjadi paling banyak 6.
3. Galeri menampilkan:
   - ruangan di kedua tema, di lebar 320, 768, dan 1280;
   - 3 bidak × 9 skin, dan semua frame clash;
   - lentera, dupa 10 langkah, kartu (punggung dan wajah), dan chip;
   - hasil palette audit;
   - toggle art pixel 2 atau 3 CSS px.

**Anti-Slop Checklist:**

- [ ] Setiap mesh berasal dari voxelizer atau builder room kit (dokumen 03 §10.1).
- [ ] Proporsi sesuai tabel dokumen 03 §6. Tidak ada objek yang melayang, dan ruangan selalu mengelilingi.
- [ ] Tanpa kanji, sakura, torii, atau klise lain (dokumen 03 §10.2).
- [ ] Warna mengikuti semantik dokumen 03 §2.4: lentera paper (bukan ochre), terracotta hanya untuk milikmu dan chip.
- [ ] Palette audit 100% di kedua tema.
- [ ] R-23: tidak ada aset yang muncul di Arena sebelum disetujui.

**Definition of Done:**

- Tes voxel dan room kit lulus. `e2e-all` dan `e2e-stage` hijau.
- Screenshot galeri di kedua tema (320, 768, 1280) dilampirkan di laporan.
- **Persetujuan user** untuk ruangan, bidak, skin, frame, properti, dan ukuran art pixel. Keputusannya dicatat di `docs/progress.md` dan di tabel §5 `ui-design.md`.

### Fase 3 · Kamera, director, setelan, dan duel `in_session`

**Tujuan:** dunia bereaksi terhadap permainan, dan pemain punya kontrol gerak. Duel klasik `in_session` tampil 3D di balik `?stage=3d`.

**Scope file:**

- `apps/client/src/stage/director.ts` + tes:
  - murni, dengan deps yang di-inject, pola `audio/director.ts`;
  - sumber: match view, clash cue dan stage, rematch, hover/focus/klik yang didelegasikan, status sign in.
- `apps/client/src/stage/camera/rig.ts` + tes (spring, impuls, ambient) dan `camera/shots.ts` + tes (state machine dokumen 02 §6).
- `apps/client/src/stage/runtime/anchors.ts` (dokumen 02 §8.2).
- `apps/client/src/panels/MatchPanel.tsx`: `<StageSlot slot="duel">` di luar `VerdictCard` (dokumen 02 §1, aturan 3).
- `apps/client/src/styles/stage.css` (baru):
  - plate ringkas;
  - tinggi slot per breakpoint, sebagai token tinggi di `tokens.css` (tanpa warna baru).
- `apps/client/src/panels/AccountPanel.tsx`: kartu "Stage" (dokumen 02 §4.3).
- `scripts/e2e-audio.mjs`: bagian setelan stage (user 3), toggle `aria-pressed` tersimpan setelah reload.
- `scripts/e2e-stage.mjs`: cek 7, 8, dan 11.

**Detail implementasi:**

1. Director memetakan event ke perintah stage. Setiap baris tabel dokumen 02 §7 dan §8.1 punya unit test.
2. Kamera: shot duel, spring dari token, dan impuls. Ambient (breathing, parallax mouse) hanya di Full.
3. **Duel `in_session`:**
   - kartu telungkup meluncur saat move terkunci;
   - lampu "utang aksi";
   - bidak naik saat hover/focus tombol move.
4. **Saat `resolved` di fase ini:** slot menyusut ke tinggi 0, dan clash 2D berjalan seperti sekarang. Clash 3D baru masuk di Fase 4. Tinggi slot dan `.clash-stage` sama (9rem di bawah 600 px), jadi pergeserannya kecil, dan fase ini masih di balik flag.

**Anti-Slop Checklist:**

- [ ] Toggle "3D stage" dan "Calm stage": label tetap + `aria-pressed`, state nonaktif dengan kalimat alasan, kursor sesuai aturan, fokus terlihat di kedua tema.
- [ ] Probe layout 320, 375, 768, 960, dan 1280 × 2 tema di mode 3D:
  - tanpa overflow;
  - tombol move terlihat tanpa scroll di 320×568;
  - tinggi zona kursi ≤ mode flat.
- [ ] Kamera diam di beat yang sedang dibaca. Parallax hanya untuk mouse dan hanya di Full. Reduced motion = cut.
- [ ] Satu titik fokus: ruangan tidak memakai aksen selain bidak milikmu, jadi tombol move tetap fokus utama.
- [ ] Copy: sentence case, tanpa em dash, tanpa istilah developer di luar drawer.

**Definition of Done:**

- Tes rig, shots, dan director lulus.
- `e2e-all`, `e2e-stage`, dan `e2e-duel --stage 3d` hijau. Uji kebocoran juga membaca `sceneSummary()`.
- `e2e-audio` hijau dengan bagian setelan stage.
- Laporan Delivery Gate.

### Fase 4 · Clash 3D + VFX

**Tujuan:** sembilan clash tampil di 3D dengan timeline yang sama. Setelah disetujui, 3D menjadi default untuk duel klasik.

**Scope file:**

- `apps/client/src/stage/choreo/tracks.ts` dan `choreo/clash3d.ts` + tes: pose per jenis, benturan di 960 ms, kuantisasi koma.
- `apps/client/src/stage/runtime/fx/`:
  - `slashRibbon.ts`;
  - `shockwave.ts` (cincin di compositor);
  - `particles.ts` (pool `InstancedMesh`);
  - `ofuda.ts`.
- Compositor ditambah halo, kento slip, kilatan lokal, dan palette state sisi menang/kalah.
- `apps/client/src/panels/MatchPanel.tsx` / `VerdictCard`:
  - di mode 3D, visual `.clash-stage` disembunyikan tetapi DOM-nya tetap;
  - slot terus tampil saat `resolved`;
  - koin voxel muncul saat reward diterima.
- `apps/client/src/dev/Gallery.tsx`: demo "Clash choreography" mendapat pilihan 2D/3D dengan script yang sama.
- `apps/client/src/stage/rollout.ts`: `duel: true` setelah disetujui.
- `match/clashSequencer.ts` tidak berubah. Stage membaca `getClashStage()` dan `getClashCue()`.

**Anti-Slop Checklist:**

- [ ] Setiap hasil benar-benar memotong, menghantam, membungkus, atau memantul. Bukan sekadar opacity atau scale.
- [ ] Tata bahasa perspektif sama dengan 2D: kamu di kiri, pemenang ke yang kalah, milikmu terracotta, yang kalah ash mulai `impact`.
- [ ] Shake ≤ 1 per ronde dihitung di kedua layer. Kilatan lokal 60 ms ≤ 1 per ronde, dan tanpa kilatan untuk seal (WCAG 2.3.1).
- [ ] Anggaran 2420 ms dan kontrol di 2180 ms terpenuhi. Skip menjadi cut.
- [ ] Palette audit 100% untuk 9 demo × 2 tema.
- [ ] Reduced motion: hanya gambar diam akhir, partikel 0.

**Definition of Done:**

- Tes lulus.
- `e2e-all` dan `e2e-stage` (cek 4, 6, 7, 10 dengan 20 replay, dan 12) hijau.
- `e2e-rematch --stage 3d` (normal dan `--reduced-motion`) dan `e2e-skins --stage 3d` hijau.
- Durasi clash terukur di Chrome (normal dan reduced) dan tercatat.
- **Persetujuan user** setelah menonton 9 demo (normal dan reduced) di `#__ui` dan satu duel live (`pnpm play`). Setelah itu `rollout.duel = true`, sehingga 3D menjadi default bagi pemain dengan GPU.

### Fase 5 · Liar's Table 3D

**Tujuan:** meja 3D dengan chip fisik, spotlight utang aksi, dupa, dan tribunal.

**Scope file:**

- `apps/client/src/table/tableSequencer.ts`: ekspor aditif `getTableStage` dan `subscribeTableStage`.
- `apps/client/src/stage/choreo/table3d.ts` + tes:
  - chip terbang per `beat.amount`, dengan contoh 24/16 → 36/4;
  - langkah tribunal;
  - langkah dupa.
- `apps/client/src/stage/runtime/scene/table.ts` (slot `table`). Compositor mendapat palette state tribunal.
- `apps/client/src/panels/TableView.tsx`:
  - slot di dalam `.table-center` (dokumen 02 §1, aturan 4);
  - plate ringkas lewat CSS;
  - `.table-felt--shake` dimatikan di mode 3D.
- Director: focus/hover "Call the bluff" dan "Let it stand".
- `apps/client/src/dev/Gallery.tsx`: demo "Reveal choreography" mendapat pilihan 2D/3D.
- `apps/client/src/stage/rollout.ts`: `table: true` setelah checkpoint.

**Anti-Slop Checklist:**

- [ ] Spotlight menjawab "siapa yang masih berutang aksi" (dokumen 02 §7). Tidak ada giliran palsu.
- [ ] Jumlah chip yang terbang = `beat.amount`. Angka pasti tetap di DOM.
- [ ] Tribunal memakai `--mat-terracotta-shade` hanya selama `call_verdict` (≤ 1080 ms), atau ink saja kalau user memveto.
- [ ] Lock lawan tidak pernah ada di scene sebelum reveal.
- [ ] Tinggi felt di mode 3D ≤ mode flat. Action Bar terlihat di 320×568.

**Definition of Done:**

- Tes lulus. `e2e-all` dan `e2e-stage` (cek 5) hijau.
- **Live `e2e-table --stage 3d`** normal dan `--reduced-motion --skip-cancel`, dijalankan setelah user mengizinkan biayanya. Syaratnya tiga app Extend dan NoSQL menyala, serta saldo test user 2 ≥ 20 RPSC.
- Hasilnya dicatat di `docs/progress.md`.

### Fase 6 · Polish: audio-reactive, tier, dan pengukuran

**Tujuan:** ruangan "mendengar" musik di Full, tier otomatis berjalan, dan semua anggaran diukur.

**Scope file:**

- `apps/client/src/audio/audioManager.ts`: `musicClock()` aditif.
- `apps/client/src/audio/music.ts`: ekspor murni `drumHits()` + tes.
- `apps/client/src/stage/audioReact.ts` + tes.
- Denyut lentera dan debu (Full), flare cue, dan governor tier.
- Planar shadow sebagai opsi tier high, hanya kalau masih di dalam anggaran.
- Pengukuran mengikuti dokumen 04 §8.2.
- Dokumen yang diperbarui: konsekuensi ADR 015, `ui-design.md` §11, dan `docs/progress.md`.

**Anti-Slop Checklist:**

- [ ] Ambient hanya di Full. Calm menghentikan semuanya, dan reduced motion = Calm.
- [ ] Muted berarti lentera diam. Tidak ada pembacaan FFT.
- [ ] Tidak ada gerak lebih dari 5 detik tanpa kontrol Calm. Tidak ada denyut tanpa akhir di luar stage.
- [ ] Hanya angka yang terukur yang dilaporkan.

**Definition of Done:**

- Tes lulus. Semua E2E hijau.
- Tabel p95 terukur tercatat: jalur GPU dan SwiftShader, dengan throttle 4×.
- Anggaran terpenuhi, atau sisanya tercatat sebagai utang beserta alasannya.
- Laporan Delivery Gate akhir.

## 4. Matriks risiko

| Risiko | Dampak | Mitigasi | Fase |
| --- | --- | --- | --- |
| Warning console WebGL di E2E | seluruh suite merah | stage flat default di `launchChrome`; `--enable-unsafe-swiftshader` untuk run 3D; tanpa API deprecated | 1 |
| Layout 3D mendorong tombol keluar layar di 320×568 | aksi utama tidak terlihat | aturan tinggi ≤ flat; probe 5 lebar × 2 tema | 3, 5 |
| Move atau skin lawan bocor lewat scene | cheat | stage hanya membaca data yang boleh tampil; cek negatif `sceneSummary()` | 3-5 |
| Memori GPU bocor saat rematch | lag atau crash | `ResourceScope`, pool, leak test 20 replay | 1, 4 |
| Context loss di ponsel | stage hilang | flat seketika; restore di batas ronde | 1 |
| Kompilasi shader patah-patah di clash pertama | macet di momen puncak | `compileAsync` + pemanasan di preflight | 1, 4 |
| Chunk three besar | sign in terasa lambat | lazy import saat idle; ukuran diukur | 1 |
| Upgrade three merusak shader | tampilan rusak | pin exact; palette audit di `e2e-stage` | semua |
| Ambient memicu mabuk gerak | aksesibilitas | Calm; reduced = Calm; batas sudut dan kecepatan (dokumen 02 §5.4) | 3, 6 |
| Warna palet bergeser karena color management | warna salah, kontras tidak terukur | hex di-parse sendiri; palette audit | 1 |
| Biaya live `e2e-table` | biaya cloud | uji utama lewat fixture galeri; live hanya di checkpoint Fase 5 dengan izin user | 5 |

## 5. Ide yang diparkir setelah Fase 6

| Ide | Alasan diparkir |
| --- | --- |
| Diorama diam di Arena idle | Shell dan layar non-gameplay adalah MOTION 1. Satu frame statis memang mungkin, tetapi manfaatnya kecil dibanding biaya chunk di layar pertama |
| Render di Worker (`OffscreenCanvas`) | Probe membuktikan `OffscreenCanvas` webgl2 tersedia di headless. Resolusi seni terlalu kecil untuk butuh ini |
| Evaluasi ulang R3F | Hanya kalau scene berubah menjadi banyak meja atau pohon besar yang digerakkan data |
| Parallax gyro | Ditolak (dokumen 01 §3.3) |
| Planar shadow (tier high) | Fase 6 mengukur ruang anggaran (draw call 26 dari 60, segitiga 22.010 dari 50.000), tetapi p95 di throttle 4× sudah di ambang 33 ms; bayangan blob analitik cukup untuk gaya pixel ini |
