# ADR 014: Audio prosedural di client

- Tanggal: 2026-11-28 · Phase: 14 (Fase 8) · Status: diterima

## Konteks

RPS Arena belum punya suara sama sekali. User meminta sistem audio yang ikonik: SFX untuk setiap aksi penting, BGM tanpa sambungan terdengar, ducking, variasi nada, serta mute dan volume yang tersimpan.

Ada tiga batasan:
- E2E menganggap setiap warning console sebagai kegagalan, termasuk warning autoplay Chrome;
- proyek ini tidak memakai aset eksternal (`ui-design.md` §5);
- audio sepenuhnya urusan Zona 1, jadi server dan AGS tidak berubah.

Rancangan lengkapnya ada di `docs/rematch-clash-audio/04`.

## Keputusan

1. **Semua suara disintesis dengan kode.** Setiap cue adalah fungsi murni `(resep, sampleRate, seed) → Float32Array` di `apps/client/src/audio/`:
   - primitif ada di `synth/`;
   - resep berlapis ada di `cues.ts`, minimal dua layer per cue;
   - semuanya di-bake sekali menjadi `AudioBuffer` (`bank.ts`).

   Hasilnya sama di setiap browser dan di Vitest, dan tidak ada request jaringan untuk audio.
2. **Slot hybrid untuk rekaman nanti** disiapkan dengan tipe `SoundSource` `{ kind: 'file', url }`. File masuk lewat `import x from './x.ogg?url'`, supaya file yang hilang menggagalkan build, bukan menjadi 404 di console. Asal-usul file dicatat di `audio/ASSETS.md`. Belum ada file yang dipakai.
3. **Satu `AudioManager` singleton modul** (`audioManager.ts`) memegang context, graph bus (SFX, room, BGM + lowpass + duck, master, lowpass hangat, limiter), batas 12 voice, pembuangan cue yang berulang dalam 40 ms, ducking dengan `setTargetAtTime`, dan snapshot. Komponen hanya memakai `useAudio()`; tidak ada komponen yang memegang node.
4. **Tidak ada AudioContext sebelum aktivasi.**
   - Listener capture memakai event aktivasi menurut MDN, hanya yang `isTrusted`, dan Escape diabaikan.
   - Bila browser melaporkan sticky activation (`navigator.userActivation`), laporan itu yang dipakai.
   - Setelah context `running`, listener dilepas. Status `suspended` atau `interrupted` memasang listener lagi.
   - Ketika HMR dispose, context ditutup.
5. **Pengaturan** `rps:audio` di localStorage (`{ v: 1, muted, music, effects }`), dengan try/catch dan clamp. Mute membuat gain master 0 tanpa menutup context, dan unmute dikonfirmasi dengan bunyi `ui-click`.
6. **Kontrol suara:**
   - Mute ada di status bar di semua lebar, berupa toggle dengan label tetap + `aria-pressed`, dan hanya ikon di bawah 960 px.
   - Popover native "Sound settings" mulai 960 px.
   - Kartu "Sound" di Account tersedia di semua lebar.
7. **Skrip:**
   - `launchChrome` memakai `--mute-audio` secara default;
   - `pnpm play --audio 1|2|both|none` (default 1);
   - `e2e-audio` sebagai test user 3.

Alternatif yang ditolak:
- **Rekaman CC0:** setiap file perlu dicatat lisensinya, ada risiko 404, bundle lebih besar, dan timbre rekaman terlalu "nyata" untuk sprite 16 px.
- **`OfflineAudioContext`:** tidak tersedia di Vitest.
- **AudioWorklet:** bake di DSP murni sudah cukup.
- **Library audio:** dependensi tambahan untuk graph yang kecil.

## Konsekuensi

- **Lebih mudah:**
  - suara bisa diuji tanpa browser (determinisme, peak ≤ −3 dBFS, jumlah layer);
  - nol request audio;
  - satu tempat untuk mute, ducking, dan batas voice.
- **Lebih sulit:**
  - kualitas suara bergantung pada desain resep. Mitigasinya: gerbang persetujuan dengar di Sound board (Fase 9);
  - waktu bake harus diukur. Di Fase 8 terukur 3,9–4,7 ms per cue untuk semua variannya.
- **Temuan probe (dokumen 01 §7.2):**
  - Chrome headless sudah menahan AudioContext sebelum gesture (`suspended`), dengan atau tanpa `--autoplay-policy=document-user-activation-required`;
  - membuat context saja belum memicu warning;
  - `start()` atau `resume()` sebelum gesture mencatat `log.warning` "The AudioContext was not allowed to start…", yang ditangkap `page.problems` dan menggagalkan E2E. Aturan unlock mencegahnya;
  - `navigator.getAutoplayPolicy` tidak tersedia di Chrome versi ini.
- **Produksi:** tidak ada yang berubah di AGS, AMS, atau Extend. Audio adalah fitur client murni.
