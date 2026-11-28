# 04 · Arah audio dan sistemnya

> **Status:** rancangan, 2026-11-28. Hari ini RPS Arena tidak punya suara sama sekali: tidak ada library audio, file audio, atau AudioContext.
>
> - **Rancangan:** satu `AudioManager` di client, SFX untuk setiap aksi penting, dan BGM dua lapis yang berulang tanpa sambungan terdengar. Semua suara disintesis dengan kode (tanpa file), lalu di-bake sekali setelah klik pertama.
> - **Bacaan pertama:** bagian 1 (identitas), 2 (kenapa prosedural), dan 4 (peta event ke suara). Bagian 3 dan 9 untuk saat implementasi.
> - **Tidak berubah:** server dan AGS. Audio sepenuhnya Zona 1.

## Kamus kecil

| Istilah | Arti |
| --- | --- |
| AudioContext | Objek Web Audio yang memutar semua suara di satu tab. Satu per tab. |
| node / graph | Unit pemroses suara (sumber, gain, filter) yang disambung menjadi graph. |
| bus | Gain bersama untuk satu kelompok suara: bus SFX, bus BGM, master. |
| dBFS | Desibel relatif terhadap batas digital. 0 dBFS = paling keras sebelum pecah; −6 dBFS kira-kira setengah amplitudo. |
| peak / RMS | Puncak sesaat dan rata-rata energi sebuah suara. |
| ducking | Menurunkan BGM sebentar supaya SFX penting terdengar menonjol. |
| bake | Merender suara menjadi sampel sekali di awal, lalu memutar hasilnya berkali-kali. |
| round-robin | Bergiliran memutar beberapa varian suara yang sama supaya tidak terdengar mesin. |
| cent | Seperseratus semitone. ±35 cent adalah beda nada yang tipis. |
| stinger | Frasa musik pendek yang menandai hasil: menang, kalah, seri. |
| seam loop | Titik sambung saat BGM kembali ke awal. |
| Karplus-Strong | Cara mensintesis senar dipetik dari derau pendek yang diulang dan diredam. Cocok untuk koto. |
| modal synthesis | Bel atau logam dibuat dari beberapa nada sinus yang meluruh, dengan rasio frekuensi tidak bulat. |
| impulse response (IR) | "Sidik jari" ruangan untuk reverb. Di sini dibuat dari derau yang meluruh. |
| voice | Satu suara yang sedang berbunyi. |

## 1. Identitas suara

Intinya: perkusi dan petikan Jepang yang dirender dengan kehangatan 8-bit, pelan, dan tidak tajam, sama seperti palet visual yang pudar.

### 1.1 Palet instrumen

| Instrumen | Peran | Cara disintesis | Dipakai di |
| --- | --- | --- | --- |
| Taiko "don" (pusat) dan "ka" (tepi) | Benturan, tegangan, ritme duel | Membran: sinus dengan nada turun cepat + derau terfilter untuk kulit | impact, smash, riser, layer duel |
| Hyoshigi (dua balok kayu yang dipukulkan) | Sinyal mulai, seperti pembuka panggung kabuki | Dua klik derau bandpass + resonansi kayu pendek | match found, awal ronde, faceoff |
| Koto | Melodi, motif, stinger | Karplus-Strong | BGM, stinger, chime |
| Tiupan ala shakuhachi | Pad lembut di BGM, jarang | Sinus dan triangle dengan vibrato yang datang terlambat + derau napas | BGM layer menu |
| Bel rin | Notifikasi | Modal: 4 parsial inharmonis, peluruhan panjang | tawaran rematch |
| Bass chip | Penghubung ke identitas 8-bit | Gelombang pulse dihitung di DSP, lalu lowpass | BGM |
| Balok kayu (ala mokugyo) | UI | Klik pendek + badan kayu | hover, klik |
| Logam | Tebasan, denting, benturan seri | Modal: parsial inharmonis meluruh cepat | slash, smash, deflect |

### 1.2 Tangga nada dan motif tanda tangan

- **Yo** (D E G A B) untuk menu dan suasana tenang.
- **In** (D Eb G A Bb) untuk aksen tegang di layer duel dan stinger kalah.
- **Motif tanda tangan** pada koto: D4, E4, A4, G4, E4 (ritme: 1/8, 1/8, 1/4, 1/8, 1/4 bertitik; satu birama 4/4 di 92 BPM, sekitar 2,6 detik). Motif ini muncul di:
  - BGM bagian A;
  - stinger menang (motif, lalu D5);
  - stinger kalah (varian tangga in yang turun);
  - chime rematch (dua nada pertama, D4 dan E4, sangat pelan di bawah rin).

Satu motif yang berulang di banyak tempat membuat game ini punya "logo suara" yang bisa dikenali.

### 1.3 Yang tidak dipakai

- Gong crash dan riff "oriental" parodi.
- Bip sinus tunggal dari `OscillatorNode` mentah.
- Suara untuk error: error sudah menyebut penyebab dan langkah berikutnya, dan bunyi hukuman hanya membuat pemain jengkel.
- BGM di layar judul. Musik mulai setelah sign in.

### 1.4 Aturan anti lelah

- BGM duduk rendah: fader default 50%, lowpass 6,5 kHz di bus BGM.
- Tidak ada hi-hat rapat 1/16 yang terus-menerus.
- Bagian B lebih jarang daripada bagian A, supaya telinga punya ruang bernapas.
- Panjang loop sekitar 42 detik, supaya pengulangannya tidak cepat terasa.

## 2. Evaluasi strategi aset

Intinya: semua suara disintesis dengan kode TypeScript dan di-bake di browser. Antarmukanya disiapkan supaya satu cue bisa diganti rekaman berlisensi kelak.

| Kriteria | A · Aset terkurasi (rekaman CC0) | B · Prosedural, di-bake saat runtime | C · Hybrid |
| --- | --- | --- | --- |
| Cocok dengan 8-bit muted | Rekaman asli cenderung terlalu "nyata" untuk sprite 16 px | Timbre dirancang untuk palet ini | Bergantung campurannya |
| Lisensi dan asal-usul | Setiap file perlu dicatat (sumber, lisensi, editan) | Tidak ada pihak ketiga | Hanya untuk file yang dipakai |
| Risiko 404 | Ada (path salah, file lupa di-commit) | Nol, tidak ada request | Hanya slot file |
| Ukuran bundle | Ratusan KB sampai beberapa MB | Beberapa KB kode | Bergantung |
| Memori runtime | Buffer hasil decode | Buffer hasil bake (BGM sekitar 7,4 MB, diukur di Fase 9) | Sama |
| Batas kualitas | Tinggi untuk suara realistis | Sedang sampai tinggi, bergantung desain layer | Tertinggi |
| Kecepatan iterasi | Edit di DAW, ekspor ulang | Ubah satu parameter, muat ulang | Campuran |
| Bisa diuji | Hanya keberadaan file | Deterministik, bisa diuji Vitest di Node | Sebagian |
| Sama di semua browser | Bergantung codec | Sampel identik di mana pun | Sebagian |

**Rekomendasi: B, dengan antarmuka siap C.**

- Sejalan dengan pixel art proyek ini ("tanpa aset eksternal", `ui-design.md` §5).
- Nol request jaringan berarti tidak mungkin ada `404 Not Found` untuk audio.
- Setiap suara adalah fungsi murni `(parameter, sampleRate, seed) → Float32Array`. Hasilnya identik di Chrome, Firefox, Safari, dan Vitest.
- Risiko utamanya adalah suara yang terdengar murahan. Mitigasinya:
  - setiap cue terdiri dari 2 sampai 4 layer (transien, badan, ekor), bukan satu nada;
  - satu IR ruangan dipakai bersama, sehingga semua suara terdengar berada di ruang yang sama;
  - pemrosesan bus (lowpass hangat, limiter) menyatukan karakter;
  - gerbang persetujuan dengar oleh user di Sound board `#__ui` (Fase 9), mirip persetujuan sprite (R-23);
  - loudness diukur dari buffer, bukan diperkirakan.

Kenapa tidak `OfflineAudioContext`: API itu merender graph Web Audio "as fast as it can", tetapi tidak tersedia di Vitest (Node). DSP murni bisa diuji tanpa browser dan hasilnya sama di semua tempat. Reverb tetap memakai `ConvolverNode` saat runtime.

**Slot hybrid untuk nanti:**

```ts
export type SoundSource =
  | { kind: 'dsp'; render: (sampleRate: number, seed: number) => Float32Array[] }
  // A curated file, imported with Vite's ?url so the bundler resolves it: a missing file fails the import at build time
  // instead of turning into a 404 in the player's console.
  | { kind: 'file'; url: string };
```

Rangkaian ini memulai dengan nol file. Kalau kelak satu cue diganti rekaman, file itu masuk lewat `import slash from './files/slash.ogg?url'`, dan asal-usulnya dicatat di `apps/client/src/audio/ASSETS.md` (sumber, lisensi, pembuat, editan).

## 3. Arsitektur

### 3.1 Modul di `apps/client/src/audio/`

| Berkas | Tanggung jawab |
| --- | --- |
| `audioManager.ts` | Singleton modul: siklus hidup context, bus, unlock, visibility, HMR dispose, batas voice, `play(cue)`, `duck(...)`, snapshot untuk Debug Drawer |
| `settings.ts` | Store pengaturan `{ v: 1, muted, music, effects }` di localStorage `rps:audio`, dengan try/catch seperti `theme.ts` |
| `synth/` | Primitif DSP murni: `prng.ts` (mulberry32), `noise.ts`, `envelope.ts`, `filters.ts` (one-pole, biquad), `karplus.ts`, `drum.ts`, `modal.ts`, `saturate.ts`, `room.ts` (IR), `measure.ts` (peak, RMS) |
| `cues.ts` | Resep setiap cue: daftar layer, parameter, dan 2 sampai 3 seed varian |
| `bank.ts` | Bake cue menjadi `AudioBuffer` secara lazy di waktu idle, cache, dan catat waktu bake |
| `music.ts` | Data partitur BGM dan renderer per layer, termasuk lipatan seam loop |
| `bgm.ts` | Pemutar BGM: satu source per layer, `loop`, mulai di `when` yang sama, gain per layer, jaminan satu instans |
| `director.ts` | Satu-satunya tempat yang memetakan event game ke suara: berlangganan ke match store, `clashSequencer`, view rematch, dan listener UI `data-sfx` |
| `useAudio.ts` | Hook React (`useSyncExternalStore`) untuk HUD, kartu Account, dan Debug Drawer |

Komponen UI tidak pernah memegang objek audio. Mereka hanya membaca `useAudio()` dan memanggil aksi pengaturan. Ini sejalan dengan aturan "komponen UI tidak memanggil SDK langsung".

### 3.2 Graph

```text
sumber cue (AudioBufferSourceNode, detune) ─► gain cue ─┬──────────────────► bus SFX ─────────┐
                                                        └► kirim room ─► ConvolverNode (IR) ──┤
                                                                                              ├─► master
sumber layer BGM (loop) ─► gain layer ─► bus BGM ─► lowpass 6,5 kHz ─► duck ──────────────────┘
master (mute + level) ─► lowpass hangat 7 kHz ─► limiter (DynamicsCompressor) ─► destination
```

Nilai awal yang diukur dan disetel di Sound board: kirim room −18 dB, limiter threshold −6 dB, ratio 4, attack 3 ms, release 250 ms.

### 3.3 Siklus hidup dan autoplay policy

Intinya: tidak ada AudioContext sebelum pemain berinteraksi. Dengan begitu peringatan autoplay Chrome tidak pernah muncul, dan E2E yang menghitung warning sebagai gagal (dokumen 01 bagian 6) tetap hijau.

| State | Arti | Masuk dari |
| --- | --- | --- |
| `locked` | Belum ada context | awal halaman |
| `unlocking` | Context sedang dibuat atau di-resume dari dalam gesture | event aktivasi pertama |
| `running` | Suara bisa diputar | `resume()` atau konstruksi berhasil |
| `suspended` | Browser atau OS menghentikan context | `statechange` |
| `interrupted` | Dihentikan dari luar app (contoh MDN: iOS Safari) | `statechange` |
| `closed` | Ditutup (HMR dispose) | `close()` |

Aturan unlock:

1. Tidak ada `new AudioContext()` saat modul dimuat, saat render React, atau di dalam Effect.
2. Listener capture di `window` untuk `pointerdown`, `pointerup`, `keydown`, dan `click`. Menurut MDN, event pemicu aktivasi adalah `keydown` (kecuali Esc), `mousedown`, `pointerdown` dengan mouse, `pointerup` selain mouse, dan `touchend`. Di dalam handler: abaikan event yang tidak `isTrusted` dan tombol Escape; buat context dengan `latencyHint: 'interactive'` kalau belum ada, atau `resume()` kalau belum `running`. Listener dilepas setelah `running`.
3. Autoplay Web Audio memakai sticky activation. Kalau `navigator.userActivation?.hasBeenActive` bernilai true (misalnya setelah HMR), manager boleh membuat context tanpa menunggu klik berikutnya. API ini hanya dipakai bila tersedia.
4. `navigator.getAutoplayPolicy?.('audiocontext')` masih experimental. Nilai `allowed` membolehkan unlock tanpa gesture, dan nilai lain mengikuti aturan 2.
5. `statechange`: `suspended` atau `interrupted` memasang ulang listener aturan 2; `running` melanjutkan BGM.
6. Setelah `running`, bake berjalan di waktu idle (`requestIdleCallback`, dengan fallback `setTimeout`): SFX dulu, lalu dua layer BGM. BGM mulai dengan fade-in 1,5 detik setelah selesai di-bake dan pemain sudah sign in.
7. `visibilitychange` ke hidden: gain BGM turun ke 0 dalam 300 ms, sementara source tetap berputar diam supaya kedua layer tetap sefase. SFX tetap berbunyi, sehingga chime rematch terdengar walau tab sedang di belakang. Kembali visible: fade-in 600 ms.
8. Sign out: BGM fade out lalu berhenti. Context tetap hidup.
9. HMR di dev: `if (import.meta.hot) import.meta.hot.dispose(() => manager.close())`. Mengedit modul audio tidak meninggalkan context lama yang masih memutar BGM kedua.
10. StrictMode: director berlangganan di level modul (pola `state/player.ts` yang berlangganan ke match store), bukan di Effect. Siklus setup dan cleanup tambahan di dev tidak memutar apa pun dua kali.
11. `pnpm play`: opsi `--audio both|1|2|none` (default `1`). Jendela yang tidak dipilih dibuka dengan `--mute-audio` lewat `launchChrome({ extraArgs })`, sehingga developer hanya mendengar satu perspektif (G-9).
12. E2E: `launchChrome` menambahkan `--mute-audio` secara default, jadi skrip E2E tidak berbunyi di speaker. `e2e-audio` menambahkan flag autoplay yang sedang diuji (dokumen 01 bagian 7.2).

### 3.4 Jaminan satu BGM

- `bgm.ensurePlaying()` idempotent: kalau source sudah ada, tidak terjadi apa-apa. Kalau belum, dibuat tepat satu source per layer, dan semuanya mulai di `when` yang sama.
- Play Again dan pergantian ronde tidak pernah menyentuh source BGM. Yang berubah hanya gain layer (`setLayer('duel', true | false)`).
- Debug Drawer menampilkan score-row "BGM instances". Nilainya harus `1` setelah berapa pun rematch, dan E2E membacanya.

### 3.5 Pengaturan

- `localStorage` key `rps:audio`: `{ "v": 1, "muted": false, "music": 0.5, "effects": 0.8 }`.
- Dibaca sekali saat start dan ditulis saat berubah, keduanya di dalam try/catch. Nilai yang rusak kembali ke default, dan angka di-clamp ke 0 sampai 1.
- Mute membuat gain master 0 tanpa men-suspend context, sehingga state tetap terbaca dan unmute langsung bekerja. Unmute memutar `ui-click` sebagai konfirmasi.

## 4. Peta event ke cue

Intinya: setiap aksi penting punya suara yang dirancang untuk aksi itu. Semuanya dipetakan di satu tempat, `audio/director.ts`.

Level adalah gain awal cue sebelum fader. Semua angka disetel ulang dan diukur di Sound board.

| # | Event | Pemicu di kode | Cue | Resep layer | Durasi | Level | Variasi | Ducking BGM |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Hover kontrol gameplay | `pointerover` delegasi pada `[data-sfx="hover"]` (tombol move, "Play again", "Accept rematch"); hanya `pointerType` mouse; paling sering 1 per 70 ms | `ui-hover` | klik derau bandpass 2,2 kHz (6 ms) + badan sinus 880 Hz meluruh 35 ms | 60 ms | −26 dB | ±35 cent, 3 varian | tidak |
| 2 | Klik tombol | `click` delegasi pada `.px-btn` dan `.move-button`, kecuali `data-sfx="none"` | `ui-click` | ketukan kayu: sinus 420 Hz + parsial 1,2 kHz meluruh 90 ms + transien derau 3 ms | 120 ms | −20 dB | ±35 cent, 3 varian | tidak |
| 3 | Match ditemukan, ronde dimulai (termasuk ronde rematch) | match store masuk `in_session` dengan `matchKey` baru | `hyoshigi-double` | dua klak kayu berjarak 140 ms: derau bandpass 1,8 kHz Q 6 + badan resonan 1,1 kHz meluruh 70 ms; klak kedua sedikit lebih terang | 300 ms | −12 dB | ±20 cent, 2 varian | −4 dB, 300 ms |
| 4 | Move dikunci | `playMove` berhasil (`myMove` terisi) | `move-lock` | ketukan kayu rendah 300 Hz + kait logam kecil (parsial 2,4 dan 3,9 kHz, meluruh 60 ms) | 150 ms | −16 dB | ±30 cent | tidak |
| 5 | Lawan sudah memilih | `opponentMoved` false → true | `opponent-ready` | taiko "ka": derau bandpass 3 kHz + badan 600 Hz meluruh 50 ms | 90 ms | −20 dB | ±25 cent | tidak |
| 6 | Clash: faceoff | beat `faceoff` | `hyoshigi-double` (varian lembut) | sama dengan #3 | 300 ms | −16 dB | 2 varian | mulai duck clash |
| 7 | Clash: reveal | beat `reveal` | `card-flip` ×2 | desir kertas: derau bandpass 3,5 kHz dengan modulasi amplitudo cepat | 80 ms | −18 dB | 3 varian | duck clash |
| 8 | Tegangan sebelum hasil | beat `reveal` (280 sampai 600 ms) | `taiko-riser` | 6 pukulan taiko yang makin rapat (jarak 80, 65, 55, 45, 40, 35 ms) + derau naik dengan lowpass 400 → 2500 Hz; berhenti tepat di 600 ms supaya beat `ma` hening | 320 ms | −14 dB | tidak | duck clash |
| 9 | Clash: charge | beat `charge` | `charge-whoosh` | derau bandpass menyapu 600 → 3000 Hz dengan amplitudo membesar; varian segel lebih lembut (lowpass 1,5 kHz) | 240 ms | −16 dB | 2 varian | duck clash |
| 10 | Clash: benturan | beat `impact` | `impact-core` | dentum sub: sinus 110 → 45 Hz dalam 180 ms + derau lowpass 1,2 kHz 40 ms + kirim room | 300 ms | −8 dB | ±15 cent | duck clash |
| 11 | Gunting > kertas | beat `effect`, kind `slash` | `slash-shing` | sapuan derau bandpass 9 → 2,5 kHz (140 ms) + dering logam (parsial 1,9 / 3,4 / 5,1 kHz, meluruh 300 ms) + robekan kertas: derau 2,5 kHz yang terputus-putus 8 sampai 15 ms selama 200 ms | 500 ms | −10 dB | 2 varian | duck clash |
| 12 | Batu > gunting | beat `effect`, kind `smash` | `smash-clang` | taiko "don" (sinus 70 → 52 Hz, 450 ms) + denting logam (parsial 520 / 1280 / 2130 / 3010 Hz, meluruh 500 ms) + puing: 6 klik derau 2 sampai 6 kHz (5 ms) dalam 300 ms | 700 ms | −8 dB | 2 varian | duck clash |
| 13 | Kertas > batu | beat `effect`, kind `seal` | `seal-wrap` | desir udara bandpass 300 → 1500 Hz (300 ms) + gesekan kertas 200 ms + ketuk segel (kayu 160 Hz, lowpass 800 Hz) tepat saat `ROCK_SEALED` muncul + kilau rin samar | 800 ms | −12 dB | 2 varian | duck clash |
| 14 | Seri | beat `effect`, kind `recoil` | `clash-deflect` | dua pukulan logam berjarak 15 ms, kiri dan kanan (pan −0,4 / +0,4), parsial 880 / 1660 / 2490 Hz meluruh 250 ms + desir dorongan balik 200 ms; warna sesuai material (rock ketukan batu, paper tamparan kertas, scissors dering baja) | 450 ms | −10 dB | 3 varian material | duck clash |
| 15 | Menang | beat `verdict`, verdict `win` | `win-stinger` | motif koto dipadatkan ke 0,9 s lalu D5, + taiko "don" + shaker lembut | 1,2 s | −10 dB | tidak (motif tetap) | −12 dB, lepas 600 ms |
| 16 | Kalah | beat `verdict`, verdict `lose` | `lose-stinger` | koto tangga in turun (A4, G4, Eb4, D4), lebih lembut, ditutup taiko "don" teredam. Tidak mengejek | 1,2 s | −12 dB | tidak | −12 dB |
| 17 | Seri | beat `verdict`, verdict `draw` | `draw-stinger` | dua nada koto D4 + A4 (kuint terbuka) dibiarkan berdering + satu klak hyoshigi | 0,9 s | −12 dB | tidak | −12 dB |
| 18 | Hadiah diterima | `reward.status` menjadi `received` (`state/playerStore.ts`) | `coin-chime` | bel kecil dua parsial (D6, A6) meluruh 400 ms | 0,5 s | −16 dB | ±20 cent | tidak |
| 19 | Tawaran rematch masuk | `rematchControl` masuk `incoming` dan tawaran itu terlihat (setelah clash selesai atau di-skip, dokumen 02 bagian 8.2) | `rematch-rin` | bel rin (rasio parsial 1, 2,71, 5,02, 8,16 dari A5) meluruh 1,8 s + D4 dan E4 koto di −24 dB. Tetap berbunyi walau tab di belakang | 1,8 s | −12 dB | tidak | −6 dB, 400 ms |
| 20 | Rematch ditolak, kedaluwarsa, atau lawan pergi | `rematchControl` masuk `declined`, `expired`, atau `left` | `rematch-closed` | bel rendah lembut D3, modal, meluruh 900 ms. Informatif, bukan hukuman | 0,9 s | −20 dB | tidak | tidak |

Duck clash: −9 dB dari 280 ms sampai 600 ms setelah beat `verdict` dimulai. Stinger menimpanya dengan −12 dB.

Mode reduced motion tidak membisukan audio. Clash reduced hanya memutar `impact-core` dan stinger, karena beat lain berdurasi 0. Kalau clash langsung ke frame akhir (Arena tersembunyi atau tab di belakang, dokumen 03 bagian 4.4), hanya stinger yang diputar.

### 4.1 Layer BGM

| Layer | Kapan terdengar | Isi |
| --- | --- | --- |
| `bgm-menu` | `idle`, `queueing`, `resolved`, dan layar lain | Arpeggio koto tangga yo, bass chip, pad tiupan |
| `bgm-duel` | ditambahkan di atas menu saat `in_session` | Pola taiko don/ka, tik ala shime di bagian B, nada lewat tangga in |

Layer duel masuk dalam 1,2 detik saat ronde dimulai, dan keluar dalam 1,5 detik saat hasil keluar. Kedua layer berputar terus dan sefase. Yang berganti hanya gain-nya.

## 5. BGM

### 5.1 Spesifikasi

| Bagian | Nilai |
| --- | --- |
| Tempo dan birama | 92 BPM, 4/4 |
| Panjang | 16 birama = 41,74 detik |
| Struktur | A (birama 1-8): motif di birama 1-2, jawaban di 3-4, variasi di 5-8. B (birama 9-16): lebih jarang, bass dan pad, potongan motif; layer duel menambah nada lewat Eb |
| Harmoni | Drone D dengan kuint A, warna G dan E |
| Format bake | mono, 22,05 kHz, Float32. Bandwidth musik yang di-lowpass 6,5 kHz tidak perlu sample rate lebih tinggi |
| Memori | sekitar 41,74 × 22050 × 4 byte = 3,7 MB per layer, 7,4 MB untuk dua layer (diukur di Fase 9) |

### 5.2 Seam tanpa sambungan

1. Render 16 birama ditambah ekor 2 detik.
2. Tambahkan ekor ke 2 detik pertama (overlap-add), sehingga gema dari akhir loop menyambung ke awal.
3. Putar dengan `AudioBufferSourceNode.loop = true`, `loopStart = 0`, dan `loopEnd = duration`. Pengulangan ini akurat per sampel, tanpa timer JavaScript.
4. Uji unit: selisih sampel di titik sambung kecil, dan RMS 50 ms pertama dan terakhir berbeda kurang dari 1 dB.

### 5.3 Waktu bake

Waktu bake diukur di Sound board, bukan ditebak. Kalau satu potongan idle lebih dari 50 ms (ambang long task), bake dipecah per birama atau dipindah ke Worker (`new Worker(new URL('./bake.worker.ts', import.meta.url), { type: 'module' })`).

### 5.4 Catatan implementasi Fase 9 (2026-11-28)

**Hasil ukur** (Chrome headless, dari sampel hasil bake):

| Layer | RMS | Peak | Total bake | Birama terlambat | Memori |
| --- | --- | --- | --- | --- | --- |
| menu | −25,0 dBFS | −11,2 dBFS | 192 ms | 38,3 ms | 3,51 MB |
| duel | −28,0 dBFS | −9,2 dBFS | 55 ms | 22,2 ms | 3,51 MB |

- Gabungan kedua layer sekitar −23 dBFS (diuji di `music.test.ts`, rentang −27 sampai −21).
- Satu birama paling lama 38,3 ms, di bawah ambang 50 ms, jadi Worker tidak dibuat.
- Memori BGM 7,02 MB (perkiraan awal di §2: 7,4 MB).

**Uji seam diubah.** Tes "RMS 50 ms pertama dan terakhir berbeda kurang dari 1 dB" (§5.2 poin 4) tidak dipakai, karena birama 1 diawali petikan koto. Onset itu wajar di setiap birama, tetapi membuat 50 ms pertama selalu jauh lebih keras daripada ekor birama 16. Yang diuji sekarang:
- dengungan yang menembus titik loop bergerak tidak lebih besar dari gerak sinyal di 100 ms sebelumnya (terukur: menu 0,0002 vs 0,0008, duel 0,0013 vs 0,0050);
- 200 ms pertama tidak putus (RMS paling rendah 12 dB di bawah rata-rata layer).

**19 cue untuk 20 baris tabel §4.**
- Baris 6 (hyoshigi lembut) memakai `hyoshigi-double` dengan `levelDb: -16`.
- Varian material seri (`clash-deflect` `rock`/`paper`/`scissors`) dan charge segel (`charge-whoosh` `seal`) dipilih lewat nama.

**Room:** IR derau meluruh 1,2 s, stereo. Setiap cue punya kirim room sendiri (`roomDb`), dan suara UI tetap kering.

### 5.5 Catatan implementasi Fase 10 (2026-11-28)

- **Director murni** (`audio/director.ts`) dipasang sekali dari `main.tsx` lewat `audio/installDirector.ts`, hanya untuk app. Galeri `#__ui` tidak ikut, sehingga klik di Sound board tidak menumpuk `ui-click`.
- **Cue clash mengikuti beat yang tampil.**
  - Sequencer tidak mengumumkan beat berdurasi 0, jadi director memutar semua cue yang jatuh tempo sampai `atMs` beat yang sedang tampil.
  - Di mode reduced, yang terdengar hanya `impact-core` saat settle, lalu stinger di frame akhir.
  - Skip dan clash yang langsung ke frame akhir (Arena tersembunyi atau tab di belakang) hanya memutar stinger.
- **Terukur di duel nyata.** Jarak antar-cue mengikuti script: charge→impact 240 ms, impact→effect 100 ms, effect→stinger ±800 ms; `coin-chime` ±490 ms setelah stinger.
- **"Last cue" setelah Skip.** Debug Drawer menampilkan `ui-click`, karena klik yang sama sampai ke listener `document` setelah handler React memutar stinger. Urutan Skip → stinger sekali diuji di `director.test.ts`.
- **Chime rematch** menunggu clash berhenti memblokir, lalu berbunyi sekali per tawaran, juga dari tab di belakang.
- **Layer musik** yang diminta sebelum klik pertama disimpan manager, lalu diterapkan saat pemutar dibuat.

## 6. Ducking dan variasi

- Ducking pada `duck.gain`: `cancelScheduledValues(t)`, lalu `setValueAtTime(nilaiSekarang, t)`, lalu `setTargetAtTime(target, t, attack / 3)`. Pelepasan memakai `setTargetAtTime(1, tLepas, release / 3)`. `cancelAndHoldAtTime` tidak dipakai karena ketersediaannya terbatas (MDN).
- Duck yang tumpang tindih disimpan dalam tumpukan kecil. Yang aktif selalu yang paling dalam, dan pelepasan dihitung ulang.
- Variasi per putar: detune acak ±35 cent dan gain ±1,5 dB dari PRNG, plus round-robin di antara 2 sampai 3 varian hasil bake dengan seed derau berbeda. Variasi tidak berlaku untuk motif dan stinger, karena nadanya harus tetap di tangga nada.
- Cue yang sama dipicu ulang dalam 40 ms dibuang. Paling banyak 12 voice SFX bersamaan; voice tertua berprioritas rendah dihentikan lebih dulu.

## 7. Target loudness (diukur, bukan klaim)

| Target | Cara mengukur | Ditampilkan di |
| --- | --- | --- |
| Peak setiap SFX ≤ −3 dBFS | `synth/measure.ts` pada buffer hasil bake | Sound board, laporan Fase 9 |
| Peak stinger ≤ −3 dBFS | sama | sama |
| RMS BGM sebelum fader sekitar −24 dBFS | RMS seluruh loop | sama |
| Tidak ada clipping setelah limiter | peak master selama clash, diukur dengan `AnalyserNode` di galeri | sama |

Angka di laporan hanya angka yang benar-benar diukur. Yang belum diukur ditulis "tidak diukur" (R-36, R-40).

## 8. Kontrol suara di UI

### 8.1 Status bar dan kartu Account

| Lebar | Di status bar | Pengaturan lengkap |
| --- | --- | --- |
| ≥ 600 px | Tombol "Mute" (ikon `SPEAKER` / `SPEAKER_OFF`) + tombol "Sound settings" yang membuka popover | popover dan kartu "Sound" di Account |
| < 600 px | Tombol "Mute" saja (ikon, label tersembunyi untuk pembaca layar) | kartu "Sound" di Account |

- **Mute** adalah toggle dengan label tetap dan `aria-pressed` (`ui-design.md` §7). Satu klik membisukan atau menyalakan, sehingga "quick mute" benar-benar satu ketukan di semua lebar.
- **Popover "Sound settings"** memakai atribut native `popover="auto"` dan `popoverTarget` (React 19.3 dan `@types/react` 19.3.0 mendukungnya). Popover bersifat non-modal dan berada di top layer, jadi Arena tidak tertutup. Isinya:
  - range "Music" dan "Effects" (0 sampai 100, langkah 10) dengan `<label>` yang terlihat dan teks nilai "50%";
  - tombol "Test sound" yang memutar `hyoshigi-double`;
  - saat masih `locked`: "Sound starts after your first click."
- **Kartu "Sound" di Account** berisi kontrol yang sama, sehingga pemain ponsel tetap bisa mengatur volume.
- **Sprite baru** `SPEAKER` dan `SPEAKER_OFF` disetujui di `#__ui` (R-23). Bentuknya berbeda (gelombang suara dan tanda silang), tidak hanya warnanya, mengikuti preseden `SIGNAL_ONLINE` / `SIGNAL_OFFLINE`.
- **Batas tinggi status bar 56 px dan lebar 320 px.** Fase 8 mengukur overflow di 320 px. Kalau overflow, fallback-nya berurutan: gap 4 px di bawah 360 px, lalu tombol Mute pindah ke header kartu Arena di bawah 360 px.

**Catatan implementasi Fase 8 (2026-11-28):** fallback overflow di atas terpakai.
- Dengan "Sound settings" di samping tombol Log, status bar meluber 24–61 px di lebar 768, dan Mute berlabel membuat nama pemain terlipat menjadi dua baris (bar 57 px).
- Karena itu tombol "Sound settings" baru tampil mulai 960 px (layout rail, tempat Log pindah ke rail), dan Mute hanya berupa ikon di bawah 960 px.
- Terukur sesudahnya: 56 px tanpa overflow di 320, 375, 768, 960, dan 1280 pada kedua tema.
- Aturan "cue saat unlock": cue yang diminta oleh klik yang sama dengan klik pembuka audio ("Test sound", unmute) disimpan, lalu diputar begitu context `running`.

### 8.2 Keyboard dan aksesibilitas

- Semua kontrol adalah `<button>` dan `<input type="range">` native, dengan cincin fokus `--ink`.
- Popover: Escape menutup, klik di luar menutup, fokus pindah ke range pertama saat dibuka dan kembali ke tombol pemicu saat ditutup (`onToggle`).
- Range memakai `aria-valuetext="50%"`.
- Gerak: popover tidak beranimasi, karena shell tetap MOTION 1.
- Forced colors: track dan thumb memakai warna sistem.
- Suara tidak pernah membawa arti sendirian. Setiap kejadian yang berbunyi juga terlihat dan tertulis di layar.

### 8.3 Copy

"Mute", "Sound settings", "Music", "Effects", "Test sound", "Sound starts after your first click.", dan judul kartu "Sound".

## 9. Uji dan verifikasi

### 9.1 Unit (Vitest, tanpa browser)

- **DSP:** seed yang sama menghasilkan sampel yang sama; tidak ada NaN atau Infinity; panjang buffer benar; peak di bawah target.
- **Seam loop:** syarat bagian 5.2 poin 4.
- **Anti bip tunggal:** setiap resep di `cues.ts` punya paling sedikit 2 layer.
- **Pengaturan:** parse, clamp, dan localStorage yang melempar error.
- **AudioManager dengan fake AudioContext:**
  - tidak ada context sebelum event aktivasi;
  - unlock idempotent;
  - `ensurePlaying` lima kali tetap membuat source sekali;
  - ducking menjadwalkan panggilan `AudioParam` yang benar;
  - batas voice dan rate limit hover;
  - hidden dan visible;
  - HMR dispose menutup context.
- **Director:** tabel event ke cue di bagian 4, termasuk beat clash dan state rematch.

### 9.2 E2E

- `scripts/e2e-audio.mjs` (baru, test user 3, headless, `--mute-audio`, flag autoplay yang sedang dibuktikan):
  1. layar judul dimuat tanpa satu pun warning atau error (`page.problems` kosong);
  2. setelah klik sign in, score-row "Audio" bernilai `running`;
  3. "BGM instances" bernilai `1`;
  4. Mute mengubah "Muted" menjadi `yes`, dan nilainya bertahan setelah sign out lalu sign in;
  5. nol request jaringan ke file audio (`page.network` tanpa `.ogg`, `.mp3`, `.wav`, atau `/audio/`);
  6. console bersih sampai akhir.
- `scripts/e2e-rematch.mjs`: "BGM instances" tetap `1` di kedua layar setelah dua kali rematch.
- Score-row Debug Drawer baru: "Audio", "Muted", "Music", "Effects", "BGM instances", dan "Last cue".

### 9.3 Manual

- Sound board di `#__ui` (Fase 9): semua cue dan varian, dua layer BGM yang bisa dinyalakan satu per satu, demo ducking, serta tabel peak, RMS, dan waktu bake yang terukur. User mendengar dan menyetujui sebelum director memakai suara-suara itu.
- `pnpm play --audio 1`: satu sesi bermain dua jendela dengan satu perspektif yang terdengar.

## 10. Yang sengaja tidak dilakukan

- Tidak ada suara sebelum interaksi pertama.
- Tidak ada suara untuk error.
- Tidak ada hover sound di luar kontrol gameplay.
- Tidak ada BGM di layar judul.
- Tidak ada file audio di rangkaian ini.
- Tidak ada AudioWorklet, karena bake di DSP murni sudah cukup.
- Tidak ada `cancelAndHoldAtTime`.
