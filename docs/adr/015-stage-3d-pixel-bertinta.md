# ADR 015: Stage 3D pixel bertinta dengan Three.js

- Tanggal: 2026-11-29 · Phase: 15 (Fase 1) · Status: diterima

## Konteks

User meminta Three.js supaya permainan terasa lebih imersif: ruang meja, cahaya diegetik, kamera, dan VFX. Permintaan itu tidak boleh mengorbankan UI/UX maupun suite E2E. Ada empat batasan:

- Rancangannya ditulis di `docs/threejs-immersion/01-05` (Fase 0, disetujui user).
- Aturan desain yang mengikat: palet terkunci (R-29), gerak §4a, tanpa aset eksternal (§5), dan kontrak E2E berbasis DOM (§10).
- ADR 013 menolak canvas karena tidak terlihat oleh E2E dan pembaca layar.
- Probe 2026-11-28: dengan flag `launchChrome` default, Chrome headless mencatat warning SwiftShader untuk setiap context WebGL, dan semua script E2E gagal pada warning apa pun.

## Keputusan

1. **Three.js vanilla, `three@0.187.0` exact**, dengan satu `StageRuntime` di chunk lazy (`apps/client/src/stage/runtime/`).
   - Tanpa React Three Fiber, karena peer-nya `react <19.4`, default-nya (antialias, ACES, dpr) melawan pipeline ini, dan pola proyek sudah module-level.
   - Tanpa pmndrs/postprocessing di v1, karena resolusi seni sangat kecil, output palet tidak butuh HDR, dan peer-nya `three <0.188`.
   - Perbandingan lengkapnya ada di dokumen 01 §4.
2. **Pixel-3D bertinta** (keputusan user):
   - scene dirender ke G-buffer resolusi seni;
   - compositor memetakan setiap pixel ke ramp token (dither Bayer 4×4, outline sumi);
   - blit sendiri memperbesar dengan skala bulat `k`;
   - palet dibaca dari CSS token dan di-parse sendiri, tidak lewat `THREE.Color`.
3. **DOM tetap sumber kebenaran.**
   - Canvas `aria-hidden`, `pointer-events: none`, tanpa raycasting.
   - Fallback adalah UI 2D hari ini, dan `.arena[data-stage][data-stage-reason]` memberi tahu mode serta alasannya.
4. **Keputusan mode** ada di fungsi murni `decideStageMode`, dengan urutan URL, override E2E, setelan, forced colors, Save-Data, rollout, probe WebGL2, renderer software, lalu context hilang dua kali.
   - Context dibuat oleh `stage/probe.ts` sebelum three diunduh. Jadi renderer software atau context yang gagal tidak memicu console error three dan tidak menghabiskan chunk.
5. **Rollout per permukaan** (`stage/rollout.ts`): duel setelah Fase 4, meja setelah Fase 5. Di Fase 1 pemain tetap flat.
6. **E2E:** `launchChrome({ stage = 'flat' })` menyuntik override sebelum script app berjalan.
   - `'3d'` memakai `--use-angle=swiftshader --enable-unsafe-swiftshader`. SwiftShader otomatis mencatat "GPU stall due to ReadPixels" (probe 2026-11-29).
   - Jalur 3D diuji di galeri oleh `scripts/e2e-stage.mjs`, tanpa akun.
7. **Amandemen gerak §4b `ui-design.md`:** ambient seperti parallax mouse ≤ 1,5°, breathing, dan reaksi BGM hanya boleh di setelan Full. Setelan Calm menjadi kontrol pause (WCAG 2.2.2), dan reduced motion memaksa Calm.

Alternatif yang ditolak:

- **React Three Fiber:** lihat poin 1.
- **WebGPU:** `navigator.gpu` tidak ada di Chrome headless, jadi E2E tidak bisa menguji jalur yang sama dengan pemain.
- **Aset `.glb`:** melanggar §5 dan butuh pencatatan lisensi.
- **Deteksi lewat `failIfMajorPerformanceCaveat` atau `typeof WebGL2RenderingContext`:** keduanya tidak membedakan SwiftShader dan tidak mendeteksi context yang gagal (probe).

## Konsekuensi

- **Lebih mudah:**
  - kebijakan, palet, skala pixel, setelan, dan pencatat resource diuji di Vitest tanpa WebGL;
  - palette audit membuktikan tidak ada warna di luar token;
  - suite E2E lama tidak pernah menyentuh WebGL.
- **Lebih sulit:**
  - galeri dan script butuh hook dev (`window.__rpsStageDebug`);
  - Vite harus mem-bundle `three` saat server start (`optimizeDeps.include`), karena kalau tidak, import dinamis pertama me-reload halaman di tengah run;
  - chunk stage terukur 537,11 KB minified dan 134,42 KB gzip (anggaran 180 KB).
- **Produksi:** tidak ada yang berubah di server, AMS, AGS, atau Extend. Stage murni Zona 1.
- **Sejak Fase 6 (2026-11-29):**
  - Tier kualitas (high, medium, low) mengatur isi stage, bukan resolusinya: debu 128/64/0, halo, blob shadow 8/6/4, dan ambient (low = seperti Calm).
  - Governor menurunkan tier setelah p95 waktu frame melewati ambang selama 3 detik, dan hanya menaikkannya di batas ronde atau hand. Di low yang tetap terlalu lambat, stage menjadi flat dengan alasan baru `slow` sampai reload.
  - Governor hanya aktif di kebijakan produksi (`auto`). Stage yang dipaksa (`?stage=3d`, override E2E) memakai tier tetap, supaya E2E di SwiftShader tetap deterministik.
  - Ruangan bereaksi pada musik tanpa analisis audio: `audio.musicClock()` (aditif) dan `drumHits()` dari `SCORE`. Lentera berdenyut pada taiko, dan debu hanyut lebih cepat saat layer duel. Keduanya hanya di Full; muted berarti lentera diam.
  - Flare lampu di benturan dan pendar ofuda saat seal mengikuti script clash, sehingga tetap ada di Calm.
  - Temuan dari pengukuran: runtime melaporkan info ke stage store di setiap frame, sehingga React me-render ulang Arena 60 kali per detik selama clash. Laporan dibatasi menjadi 4 per detik, dan p95 di throttle CPU 4× turun dari 50–67 ms ke sekitar 33 ms. Angka lengkapnya ada di `docs/threejs-immersion/04` §1 dan `docs/progress.md`.
