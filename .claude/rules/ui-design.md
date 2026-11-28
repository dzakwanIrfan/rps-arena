---
paths:
  - "apps/client/**"
---

# UI design system: RPS Arena v2 (8-bit retro muted)

Berlaku untuk semua pekerjaan UI di `apps/client`: komponen, CSS, layout, ikon, dan microcopy. Disetujui user pada 18 November 2026, menggantikan arah v1 "kartu skor wasit". Aturan skill antislop tetap berlaku di atas dokumen ini (lihat `CLAUDE.md`). Temuan yang melatarbelakangi perombakan ada di `UX_AUDIT.md`. Ringkasan untuk manusia ada di `docs/DESIGN.md`.

## 1. Arah

- **Design Read:** game client web untuk satu developer yang belajar AGS dengan dua akun uji. Bahasa visualnya layar handheld 8-bit yang pudar dan hangat.
- **Dial:** ENERGY 2 / RHYTHM 2. MOTION per permukaan (ADR 010): shell dan layar non-gameplay MOTION 1; permukaan gameplay (kartu Arena saat match berjalan atau selesai, termasuk Liar's Table) MOTION 3 menurut §4a; stage 3D (ADR 015) menurut §4b.
- **Motif identitas** di setiap layar:
  - bingkai pixel bertakik: border 3 px dengan sudut terpotong satu pixel;
  - palette swap: sprite yang sama berganti palet sesuai state.
- **Satu aksen:** terracotta, hanya untuk aksi utama tiap layar dan move yang sedang dipilih.
- **Larangan:** tidak meniru palet atau UI konsol tertentu (R-30), tidak memakai neon, dan tidak memakai hitam-putih murni.

## 2. Token warna

Kontras dihitung dengan `python3 ~/.claude/skills/antislop-human/contrast-check.py "<teks>" "<latar>"`.

| Token | Parchment (terang) | Slate (gelap) | Pakai | Kontras terukur |
| --- | --- | --- | --- | --- |
| `--bg` | #DCD3BF | #1F2329 | latar halaman | surface vs bg 1,15 / 1,14 |
| `--surface` | #E9E2D0 | #282D34 | kartu, status bar, nav | |
| `--raised` | #F1ECDF | #30363E | modal, kartu Arena | |
| `--sunken` | #E2DAC6 | #23272D | input, log, slot move | |
| `--line` | #C9BEA6 | #3A414A | pemisah dekoratif di dalam kartu | 1,43 / 1,34 (dekor) |
| `--edge` | #7E745F | #7C8591 | bingkai kartu dan kontrol | 3,57 / 3,71 vs surface; 3,10 / 4,22 vs bg |
| `--shadow` | #B9AE96 | #15181C | bayangan pixel keras | dekor |
| `--ink` | #35322C | #E2DACB | teks utama, cincin fokus | 9,89 / 9,98 di surface; 8,58 / 11,37 di bg |
| `--ink-muted` | #5E574A | #AEA694 | label, teks sekunder | 5,53 / 5,73 di surface; 4,80 / 6,52 di bg |
| `--terracotta` | #C8826A | #CF8C72 | isi tombol utama (aksen) | dengan `--on-terracotta`: 4,65 / 5,75 |
| `--terracotta-hover` | #D3927B | #DA9E86 | hover tombol utama | 5,54 / 6,93 |
| `--on-terracotta` | #2E2A25 | #1F2329 | teks di atas terracotta | |
| `--terracotta-ink` | #8E4C36 | #E0A189 | teks aksen | 5,02 / 6,35 di surface |
| `--sage` / `--on-sage` | #A3B49A / #2E2A25 | #93A68A / #1F2329 | menang, online | 6,48 / 6,06 |
| `--sage-ink` | #4A6043 | #A7BD9C | teks menang | 4,63 di bg / 6,87 di surface |
| `--ochre` / `--on-ochre` | #D6B36A / #2E2A25 | #D3B26B / #1F2329 | koin, seri, undangan | 7,13 / 7,78 |
| `--ochre-ink` | #735519 | #DCC07F | teks koin dan seri | 4,64 di bg / 7,85 di surface |
| `--ash` / `--on-ash` | #B7AE9E / #2E2A25 | #4F565F / #E2DACB | kalah, offline | 6,49 / 5,35 |
| `--ash-ink` | #5C564C | #B3ACA0 | teks kalah | 5,62 / 6,15 di surface |

Aturan:

- Nilai di tabel ini dan di `apps/client/src/styles/tokens.css` harus sama. Ubah keduanya dalam satu commit, lalu hitung ulang kontras.
- Ambang: teks normal ≥ 4,5:1, batas komponen dan indikator ≥ 3:1. Setiap pasangan baru dihitung dengan skrip, bukan diperkirakan.
- Teks berwarna (`--*-ink`) hanya diletakkan di atas `--surface` atau `--raised`. Pengecualian: `--sage-ink` dan `--ochre-ink` sudah terukur ≥ 4,5:1 di atas `--bg` di kedua tema.
- Pemisah antar-layer (`--bg`, `--surface`, `--raised`, `--sunken`, `--line`) sengaja berkontras rendah. Karena itu setiap kartu dan kontrol tetap punya bingkai `--edge`.
- Palet aktif (R-29):
  - netral: parchment/slate, ink, ash;
  - dua warna inti: sage dan ochre;
  - satu aksen: terracotta.

  Warna baru hanya boleh masuk lewat tabel ini.
- Peran gameplay (ADR 010) adalah alias token di atas, bukan warna baru. Komponen di `components/game/` memakai peran, bukan token dasar:

  | Token peran | Alias | Pakai | Teks pendamping wajib |
  | --- | --- | --- | --- |
  | `--role-spotlight` | `--terracotta-ink` | bingkai pod yang masih harus bertindak | pip "Your move" / "Thinking" |
  | `--role-ready` | `--sage-ink` | pod yang sudah bertindak; klaim jujur | pip "Ready"; stempel "HONEST" |
  | `--role-bluff` | `--ochre-ink` | klaim yang ternyata bohong | stempel "BLUFF" |
  | `--role-right-call` | `--sage-ink` | call yang benar | banner "Right call" |
  | `--role-wrong-call` | `--ash-ink` | call yang salah, pihak yang membayar | banner "Wrong call" |
  | `--role-urgent` | `--ochre-ink` | Phase Meter di 10 detik terakhir | angka detik |

  Kontrasnya sama dengan token yang dialiaskan. Pasangan baru (teks di atas segmen meter, misalnya) tetap dihitung dengan skrip.
- Menang, kalah, dan seri tidak pernah ditunjukkan dengan warna saja. Selalu ada teks ("You win", "You lose", "Draw") atau badge berlabel.
- Tema:
  - Parchment dan Slate. Default mengikuti `prefers-color-scheme`, dan toggle di layar Account menimpanya (`src/theme.ts`).
  - Kedua tema wajib diverifikasi (R-34).

## 3. Tipografi

Font di-self-host lewat `@fontsource` versi 5.3.0 (exact, OFL-1.1), sehingga tidak ada request ke Google.

| Token | Font | Pakai | Ukuran |
| --- | --- | --- | --- |
| `--font-display` | Press Start 2P | logo cadangan, judul layar, headline fase match, stempel verdict, angka skor | hanya 1 / 1,5 / 2 rem (grid 8 px font ini) |
| `--font-ui` | Silkscreen | tombol, label rail, badge, label field | 1 rem |
| `--font-text` | JetBrains Mono | teks panjang, user ID, nilai `.score-row`, log, label bar bawah | 0,75 rem (label bar bawah), 0,875 rem (data, log), 1 rem (teks) |

- Alasan JetBrains Mono (R-06): 0/O dan 1/l jelas untuk user ID 32 hex, terbaca di 14 px, dan dipilih user.
- Silkscreen dipakai untuk tombol karena lebih sempit daripada Press Start 2P, sehingga label tetap muat di 320 px.
- Font pixel hanya untuk teks pendek (sekitar 24 karakter ke bawah) dan minimal 1 rem. Kalimat selalu memakai `--font-text`.
- Jangan memakai `text-transform` pada teks yang dibaca E2E lewat `innerText` (bagian 10). Kalau perlu huruf besar, tulis langsung di string. Satu pengecualian yang sudah ada: `.move-button` boleh `capitalize`, karena E2E membacanya lewat `textContent`.
- Semua ukuran memakai rem agar zoom 200% tetap berfungsi. Line-height 1,5 untuk teks dan 1,25 untuk display.

## 4. Bentuk, bingkai, dan interaksi

- **Sudut:** `--radius: 0` untuk semua elemen. Proyek ini tidak memakai Tailwind; token ini padanan `rounded-none`.
- **Bingkai pixel:** `box-shadow` empat arah 3 px dengan `var(--edge)`.
  - Jarak antar-elemen yang berbingkai minimal 8 px, supaya bingkainya tidak bertumpuk.
  - Jangan memakai `clip-path` pada elemen yang bisa difokus, karena outline fokus ikut terpotong.
- **Elevasi:** bayangan keras `6px 6px 0 var(--shadow)` hanya untuk kartu Arena dan PixelModal (R-12).
- **Tombol:**
  - ledge 3 px di bawah tombol;
  - `:active` menggeser tombol 3 px ke bawah dan menghapus ledge, secara instan;
  - hover hanya mengganti warna isi;
  - disabled: opasitas 0,55, `cursor: not-allowed`, dan atribut `disabled`;
  - tinggi minimal 44 px (md) atau 56 px (lg).
- **Fokus:** `:focus-visible` memakai `outline: 3px solid var(--ink)` dengan `outline-offset: 4px` di semua elemen interaktif, di kedua tema.
- **Kursor:** pointer untuk kontrol aktif dan not-allowed untuk kontrol nonaktif, diatur di base layer (R-39).
- **Forced colors:** di `@media (forced-colors: active)`, bingkai box-shadow diganti `border: 3px solid CanvasText`.
- **Gerak shell (MOTION 1):**
  - yang boleh: perubahan warna saat hover/fokus (≤ 120 ms, di dalam `prefers-reduced-motion: no-preference`) dan geser saat ditekan;
  - yang dilarang: loop, animasi masuk, kedip, dan parallax.
  - Permukaan gameplay mengikuti §4a.

### 4a. Gerak gameplay (MOTION 3, ADR 010)

Berlaku di kartu Arena saat match berjalan atau selesai. Durasi hanya berasal dari token di `styles/tokens.css`. `lib/motion.ts` membacanya, dan Visual Sequencer (`components/game/sequencer.ts`) memutar beat sesuai durasi itu. Rinciannya ada di `docs/ui-ux-overhaul/02-theme-tokens-and-ui-kit.md` dan `03-liars-table-choreography.md`.

| Token | Nilai | Untuk |
| --- | --- | --- |
| `--dur-tap` | 80ms | umpan balik tekan |
| `--dur-beat` | 240ms | pip berganti, chip menetap, spotlight pindah |
| `--dur-flip` | 320ms | kartu berbalik |
| `--dur-travel` | 480ms | chip mengalir antar-pod |
| `--dur-banner` | 900ms | banner fase (batas atas sebelum kontrol aktif) |
| `--dur-hold` | 600ms (reduced: 300ms) | jeda sebelum vonis call |
| `--stagger` | 60ms | jarak antar-elemen dalam satu kelompok |
| `--ease-step` / `--ease-travel` | `steps(4, end)` / `steps(8, end)` | easing bertangga 8-bit |
| `--shake-amp` / `--shake-dur` | 3px / 240ms | shake vonis call |

- **Yang boleh, masing-masing dengan tujuan:**
  - banner fase: fase berganti dan apa yang diminta;
  - flip kartu: tersembunyi menjadi terbuka;
  - chip mengalir + floating cue: siapa membayar siapa dan berapa;
  - spotlight pindah: siapa yang masih harus bertindak;
  - stagger: kelompok dibaca berurutan;
  - shake: vonis call, paling banyak satu per hand;
  - stempel verdict: meja ditutup.
- **Yang dilarang:**
  - loop tanpa akhir; gerak lebih dari 5 detik wajib berhenti sendiri (R-39);
  - kedip lebih dari 3 kali per detik dan kilatan layar penuh;
  - parallax dan gerak terkait scroll;
  - gerak apa pun di shell;
  - gerak pada Action Bar selain umpan balik tekan, karena target klik tidak boleh berpindah;
  - shake di luar vonis call dan benturan clash (ADR 013: hanya elemen `.clash-stage`, paling banyak 1 per ronde);
  - kilatan di luar panggung clash (ADR 013: satu kilatan lokal 60 ms per ronde, opasitas paling tinggi 0,6).
- **Anggaran:** banner fase ≤ 900 ms dan sekuens reveal ≤ 4 detik sebelum kontrol aktif. Antrean di-flush kalau sisa fase di bawah 5 detik. Tombol "Skip" tersedia selama sekuens yang memblokir.
- **Mode:**
  - `prefers-reduced-motion: reduce` membuat semua durasi 0 kecuali hold 300 ms; tidak ada shake, flip, atau perjalanan chip;
  - `?motion=instant` membuat semuanya 0, untuk run lokal cepat.

  Urutan beat dan atribut tetap sama di semua mode.
- **Duel klasik (F6, diganti ADR 013):** kursi memakai kit yang sama (`panels/DuelSeats.tsx`: pod, kartu `pick`, spotlight pada siapa yang belum memilih). Hasil dipentaskan di panggung clash (`components/game/ClashStage.tsx`) yang diatur sequencer modul (`match/clashSequencer.ts`) dan `match/clashScript.ts`: faceoff, reveal, ma, charge, impact (hit-stop), effect, settle, verdict, reward dalam 2420 ms, kontrol kembali di 2180 ms, tombol "Skip" di slot 1 selama clash. Token tambahan: `--dur-faceoff` 280, `--dur-ma` 120, `--dur-charge` 240, `--dur-hitstop` 100, `--dur-effect` 560, `--dur-flash` 60, `--clash-verdict-hold` 0 (reduced: semuanya 0, hold 300). Rinciannya di `docs/rematch-clash-audio/03`.
- **Forced colors:** bingkai spotlight dan stempel memakai `border: 3px solid CanvasText`; perannya tetap terbaca dari teks.
- **`.score-row`:** label, titik pixel persegi (`linear-gradient`, bukan `border: dotted`), lalu nilai rata kanan.
- **Spasi:** 4 / 8 / 12 / 16 / 24 / 32 / 48 px.

### 4b. Stage 3D (ADR 015)

Berlaku untuk canvas 3D di slot gameplay (`.stage-slot`). Rinciannya ada di `docs/threejs-immersion/02` dan `03`. Sampai sebuah permukaan di-rollout (`apps/client/src/stage/rollout.ts`), pemain hanya melihat UI 2D di atas; stage hanya hidup di galeri `#__ui` dan lewat `?stage=3d`.

- **Lapisan:**
  - DOM tetap satu-satunya tempat teks, angka, dan kontrol;
  - canvas dekoratif (`aria-hidden`), `pointer-events: none`, tanpa raycasting, dan tanpa elemen yang bisa difokus di dalam slot;
  - tidak ada teks langsung di atas canvas tanpa surface token di belakangnya.
- **Palet:** setiap pixel stage adalah warna token (palette audit 100%). Cahaya adalah petunjuk, warna adalah makna (dokumen 03 §2.4).
- **Boleh:**
  - kamera per beat: push-in ≤ 10%, whip 240 ms, FOV punch ≤ 4° (clash: −3°, satu kali di impact);
  - satu trauma shake per ronde atau hand, yang menggantikan shake DOM di mode 3D;
  - kilatan lokal seperti ADR 013;
  - tribunal Liar's Table (Fase 5, disetujui user 2026-11-29): selama `call_verdict` saja, ramp ruangan turun 3 langkah (60 ms per langkah) ke `--mat-terracotta-shade` dan ink, lalu pulih dengan cara yang sama di `hand_settled`. Hanya ruangan yang berganti palet; kartu, chip, dan HUD tetap. Dengan reduced motion langsung berganti tanpa langkah;
  - ambient hanya di setelan Full: breathing ±0,15°, parallax mouse ≤ 1,5°, lentera, debu, reaksi BGM.
  - reaksi BGM (Fase 6) dibaca dari jam musik (`audio.musicClock()`, `drumHits()`), tanpa analisis FFT: lentera +1 / +0,5 langkah pada don / ka, meluruh dalam 180 ms; debu ×1,1 saat layer duel. Muted atau slider Music 0 berarti lentera diam;
  - flare lampu +30% di benturan (meluruh selama `--dur-effect`) dan pendar ofuda saat seal ikut kejadian di meja, bukan suara, jadi tetap ada di Calm. Reduced motion tidak punya keduanya.
- **Tier (Fase 6, dokumen 04 §3):** high / medium / low mengatur isi, bukan resolusi. Low mematikan debu, halo, dan ambient (seperti Calm). Governor hanya aktif di kebijakan produksi; di low yang tetap lambat, stage menjadi flat dengan alasan `slow` dan kalimat di kartu Account "Stage".
- **Kontrol:** setelan "Calm stage" adalah kontrol pause untuk semua gerak ambient (WCAG 2.2.2). Reduced motion memaksa Calm, dan perpindahan kamera menjadi cut.
- **Dilarang:**
  - gyro;
  - roll kamera lebih dari 0,15°;
  - gerak kamera selama beat yang sedang dibaca;
  - kilatan layar penuh;
  - lebih dari satu shake per ronde atau hand di kedua layer;
  - teks di WebGL;
  - canvas yang bisa diklik.
- **Fallback:** UI 2D hari ini (`.arena[data-stage="flat"]`). Stage menjadi flat saat context gagal atau hilang, renderer software, forced colors, Save-Data, setelan dimatikan, atau E2E.

## 5. Pixel art

- **Lokasi:** `apps/client/src/components/pixel-art/`. Tanpa aset eksternal, tanpa emoji, dan tanpa library ikon.
- **Format sprite:** data `rows` (satu karakter per pixel, `.` berarti transparan) yang dirender `PixelSprite` menjadi `<svg shape-rendering="crispEdges">`, selalu dengan `width` dan `height` (R-40).
- **Warna per peran:** `o` outline, `f` fill, `s` shade, `h` highlight, dibaca lewat `var(--px-o)`, `var(--px-f)`, dan seterusnya.
  - Maksimal 4 warna termasuk outline.
  - Tanpa gradien.
  - Semua nilai berasal dari token material di bawah. Kelas palet ada di `apps/client/src/styles/pixel-art.css`.
- **Material sprite:** satu sprite sheet yang sama untuk kedua tema, sehingga kertas tetap terang di tema Slate.
  - Outline selalu gelap.
  - Ikon selalu ditemani label teks, jadi material ini bukan pasangan teks dan tidak diukur 4,5:1.
  - Warna material lain tidak boleh dibuat di luar tabel ini.

  | Token | Nilai | Pakai |
  | --- | --- | --- |
  | `--mat-outline` | #2E2A25 | outline semua sprite |
  | `--mat-stone` / `-shade` / `-hi` | #A9A193 / #7A7366 / #CFC8B8 | rock |
  | `--mat-paper` / `--mat-paper-line` | #F3EEE1 / #A39883 | paper, kartu ID, gulungan Log |
  | `--mat-steel` | #DAD4C6 | bilah gunting |
  | `--mat-terracotta` / `-shade` | #C8826A / #8E4C36 | gagang gunting, isi logo |
  | `--mat-sage` / `-shade` | #A3B49A / #5F7558 | Friends, Progress, sinyal online, "ARENA" di logo |
  | `--mat-ochre` / `-shade` / `-hi` | #D6B36A / #8A6A26 / #EBD49A | koin, piala, Store, skin emas, highlight logo |
  | `--mat-ash` / `-shade` | #9E978A / #6B655B | move kalah, sinyal offline |
- **Skala:** bilangan bulat saja (1×, 2×, 3×).
- **State** berupa palette swap lewat kelas CSS, bukan sprite baru:
  - move: idle (palet asli), hover (isi lebih terang), selected (bingkai terracotta), win (bingkai sage + badge), lose (palet ash + badge), draw (bingkai ochre + badge);
  - skin (ADR 006): satu skin per move, digambar di `components/pixel-art/skins.ts`. Enam skin adalah palette swap, tiga punya sprite sendiri (16×16, tetap 4 peran warna). Semua warnanya material di atas.

    | SKU | Move | Gambar | Kelas palet |
    | --- | --- | --- | --- |
    | `skin-rock-gold` | rock | rock, ochre | `px-skin-gold` |
    | `skin-rock-moss` | rock | rock, sage | `px-skin-moss` |
    | `skin-rock-geode` | rock | sprite GEODE: tepi sage, rongga sage-shade | `px-skin-geode` |
    | `skin-paper-map` | paper | paper, ochre-hi | `px-skin-map` |
    | `skin-paper-leaf` | paper | paper, sage | `px-skin-leaf` |
    | `skin-paper-plane` | paper | sprite PLANE | `px-skin-plane` |
    | `skin-scissors-garden` | scissors | scissors, gagang sage | `px-skin-garden` |
    | `skin-scissors-gold` | scissors | scissors, ochre | `px-skin-gold-scissors` |
    | `skin-scissors-crab` | scissors | sprite CLAW, terracotta | `px-skin-crab` |

    Skin yang kalah tetap memakai palet ash (`px-lose`). SKU baru masuk lewat `ags-config.ts` (move-nya), `skins.ts` (gambarnya), dan seed di `scripts/ags-setup.mjs` (nama dan harga).
- **Aksesibilitas:** ikon dekoratif memakai `aria-hidden="true"`. Ikon yang membawa arti punya label teks di sebelahnya, atau `role="img"` + `<title>`.
- **Relevansi ikon (R-04):**

  | Ikon | Alasan |
  | --- | --- |
  | Rock, Paper, Scissors | benda yang dipilih pemain |
  | Pelat "VS" | layar duel |
  | Dua kepala | teman |
  | Batang naik | progres |
  | Kantong koin | toko |
  | Kepala dalam kartu ID | akun |
  | Gulungan catatan | Log |
  | Koin | RPSC |
  | Piala | rank |
  | Batang sinyal | koneksi Lobby |
  | Amplop | undangan |
  | Chip meja (`CHIP`, `px-chip`: terracotta, shade, takik paper; 12×12) | chip taruhan Liar's Table di Player Pod; sengaja beda dari koin RPSC ochre (disetujui user 2026-11-27) |
  | Punggung kartu (`CARD_BACK`, `px-card-back`: terracotta-shade, pola wajik terracotta, bingkai paper; 12×16) | klaim lawan yang sudah dikirim tetapi belum terbuka |
  | Gembok (`LOCK`, `px-lock`: steel, stone-shade, stone-hi; 10×12) | kursi itu sudah mengunci move, tanpa menunjukkan isinya |
  | Kertas terbelah (`PAPER_CUT_A`/`B`, palet move; 16×16) | clash: kertas yang ditebas gunting; garis potongnya searah tebasan (ADR 013, disetujui user 2026-11-28 untuk semua baris clash di bawah) |
  | Gunting merapat / patah (`SCISSORS_CLOSED`, `SCISSORS_BROKEN`, palet move; 16×16) | clash: gunting saat memotong, dan setelah dihantam batu |
  | Batu tersegel (`ROCK_SEALED`, palet move + `px-rock-sealed` agar pita tetap kertas; 16×16) | clash: batu yang dibungkus kertas |
  | Ofuda (`OFUDA`, `px-ofuda`: paper, coretan outline; 6×16) | clash: pita jimat kertas dengan coretan abstrak, tanpa aksara |
  | Tebasan (`SLASH`, `px-slash`: steel, paper; 20×20) | clash: garis tebasan di atas kertas |
  | Bintang benturan (`IMPACT_STAR`, `px-impact`: paper, ochre-hi; 12×12) | clash: titik tumbukan |
  | Cincin kejut (`RING_1..3`, `px-ring`: paper; 16, 24, 32) | clash: gelombang kejut keluar (hantaman) atau ke dalam (segel) |
  | Percik dan serpih (`SPARK_S/L`, `px-spark`: ochre-hi, steel; `SHARD`, `px-shard`: stone) | clash: percik logam dan serpih batu |
  | Sapuan kuas (`INK_SWASH`, `px-ink`: warna stempel; 48×6) | garis kuas di bawah stempel verdict |
  | Speaker (`SPEAKER`, `px-speaker`: stone-hi, gelombang sage; `SPEAKER_OFF`, `px-speaker-off`: ash, silang ash-shade; 12×12) | tombol Mute (ADR 014); bentuknya berubah (gelombang vs silang), tidak hanya warnanya, seperti sinyal online/offline. Disetujui user 2026-11-28 |
  | Monitor (`PLATFORM_DEVICE`, `px-platform-device`, stone) | sign-in Device ID: perangkat tempat guest tersimpan |
  | Gelembung chat (`PLATFORM_CHAT`, `px-platform-discord`, sage seperti Friends) | sign-in Discord: aplikasi chat. Gambar orisinal; logo merek pihak ketiga tidak digambar ulang atau diwarnai ulang |
  | Kartu ID (cadangan) | sign-in platform lain yang belum punya gambar |
  | Emblem "RPS" (`LOGO_EMBLEM`, `px-emblem`: terracotta, shade terracotta, huruf paper) | identitas game di tempat sempit: status bar ponsel dan tab browser. Favicon dibuat saat startup dari sprite yang sama (`pixel-art/favicon.ts`), dengan warna yang dibaca dari kelas `.px-emblem` |

- **Persetujuan:** logo dan ikon baru disetujui user lewat galeri dev `#__ui` sebelum dipakai di app (R-23).
- **Stage 3D (ADR 015):**
  - bidak 3D adalah voxel dari sprite yang sudah disetujui di tabel ini;
  - ruangan dibangun dengan kit prosedural (dokumen `docs/threejs-immersion/03` §6), tanpa aset eksternal dan tanpa `.glb`;
  - aset 3D baru disetujui lewat kartu galeri "Stage 3D" di `#__ui` sebelum muncul di Arena.

  Disetujui user 2026-11-29 (Fase 2, kartu "Stage 3D", kedua tema):

  | Aset | Sumber | Catatan |
  | --- | --- | --- |
  | Tatami, shoji + kumiko, zataku, dua zabuton | `stage/runtime/scene/room.ts`, proporsi di `stage/roomKit.ts` | ruangan memakai token netral tema; Parchment senja, Slate malam |
  | Lampu gantung, chōchin, kōro + senkō 10 langkah | `room.ts` | chōchin tanpa aksara; lentera dan bara emissive dengan halo dither |
  | Bidak voxel 3 move, 9 skin, 6 frame clash | `stage/voxel.ts`, `scene/pieces.ts` | dari sprite yang sudah disetujui; warna dari kelas palet CSS yang sama dengan 2D |
  | Kartu telungkup dan terbuka, chip, gembok, koin | `scene/showcase.ts` | chip `InstancedMesh`, tumpukan 5 |
  | Art pixel 2 CSS px | `stage/pixelScale.ts` `ART_CSS_PX` | 3 px ditolak: gagang gunting pecah, skin batu tidak terbedakan |

## 6. Layout dan navigasi

- **Layar judul** dipakai untuk signed-out, signing-in, `/callback`, dan error auth. Kartu 480 px di tengah layar. Isinya:
  - prinsipnya sesedikit mungkin teks: label tombol sudah menjelaskan dirinya, layar Account menjelaskan sisanya;
  - hero rata tengah: logo besar, tagline satu baris "One round. One rival. The server referees.", dan tiga sprite move (rock, paper, scissors) statis sebagai isi game itu sendiri;
  - baris status hanya terlihat saat proses ("Signing in…" / "Finish signing in in the Discord window.") atau sebagai `Notice` error; "Signed out" tetap ada untuk pembaca layar dan E2E (`.sr-only`);
  - tombol utama lebar penuh "Sign in with AccelByte";
  - pemisah "or", lalu dua alternatif secondary lebar penuh dengan ikon platform: "Sign in with Discord" (hanya bila `VITE_DISCORD_CLIENT_ID` terisi; ADR 008) dan "Play as guest" dengan keterangan "Guest progress stays in this browser." yang menempel 6 px di bawah tombolnya (`aria-describedby`);
  - tombol yang diklik berganti label selama prosesnya ("Opening AccelByte…", "Waiting for Discord…", "Starting as guest…"); jendela Discord yang ditutup kembali ke "Signed out" tanpa error;
  - catatan kecil "Reloading signs you out." di akhir bagian sign-in, 12 px di bawahnya;
  - form "Test account (dev only)" khusus build dev, terlipat di `<details>`; skrip E2E membukanya lewat `openDevSignIn()`.
  - Di bawah 400 px padding kartu dan tombol 12 px serta ikon platform 1x, karena font pixel tetap 1 rem.
- **Setelah login:**
  - status bar sticky, tinggi maksimal 56 px di bawah 600 px;
  - navigasi;
  - satu layar aktif.
- **Layar** dipetakan ke hash: `#arena` (default), `#friends`, `#progress`, `#store`, `#account`, `#log`.
  - Navigasi memakai `<nav>` + `<a href>` + `aria-current="page"`.
  - Fokus berpindah ke judul layar setelah navigasi.
- **Layar tidak di-unmount.** Semua layar tetap ter-mount, dan yang tidak aktif diberi `hidden`. Alasannya: state form, scroll log, efek pemuatan, dan pembacaan E2E bergantung pada hal itu.
- **Status bar** berisi:
  - `h1` berisi emblem persegi (`LOGO_EMBLEM`, selalu tampil) dan wordmark `LOGO_BAR` (disembunyikan di bawah 600 px), dengan teks tersembunyi "RPS Arena";
  - badge Lobby, badge Match (disembunyikan di layar Arena), badge Undangan (hanya bila ada), badge Wallet;
  - chip pemain dengan teks "Signed in as …";
  - kontrol suara (ADR 014): toggle "Mute" di semua lebar (ikon saja di bawah 960 px, kata tetap untuk pembaca layar), dan mulai 960 px tombol "Sound settings" yang membuka popover native (range Music dan Effects, "Test sound"); di bawah 960 px level suara ada di kartu "Sound" layar Account;
  - tombol "Log" khusus di bawah 960 px.

| Lebar | Susunan |
| --- | --- |
| 320-599 | satu kolom, gutter 16 px, bar bawah, status bar ringkas (ikon + angka) |
| 600-959 | satu kolom dengan lebar maksimal 640 px, bar bawah dengan label penuh |
| 960-1279 | rail kiri 200 px + konten maksimal 760 px |
| ≥ 1280 | rail + konten maksimal 960 px; Progress dua kolom |

- **Bar bawah** (di bawah 960 px):
  - lima item: Arena, Friends, Progress, Store, Account;
  - konten diberi `padding-bottom` setinggi bar ditambah `env(safe-area-inset-bottom)`.
- **Rail** (960 px ke atas): grup Play (Arena, Friends, Progress, Store), lalu Account, lalu pemisah, lalu Log.
- **Tray undangan** global di bawah status bar:
  - diumumkan lewat `role="status"`;
  - hitung mundur dari `member.updatedAt + inviteTimeout` (waktu status INVITED pemain itu; `createdAt` session salah untuk undangan party yang dikirim belakangan);
  - satu elemen `[data-session-id]` per undangan;
  - undangan dihapus saat kedaluwarsa.
- **Wilayah notice** memakai `aria-live="polite"`. Setiap notice bisa ditutup dan menyebut langkah berikutnya.
- **Syarat layout:**
  - tidak ada overflow horizontal di 320 px;
  - aksi utama layar judul dan Arena terlihat tanpa scroll di 320×568;
  - breakpoint diambil dari titik konten pecah, bukan dari daftar perangkat.

## 7. Komponen

- **Primitif** di `components/ui/`: PixelButton, PixelCard, PixelBadge, PixelModal, Field, Notice, RowList, ScoreRow. Panel wajib memakai primitif ini. Jangan menulis sendiri kerangka `section`/`h2`, `p.error`, daftar berjudul, atau toggle (D-01 sampai D-13 di `UX_AUDIT.md`).
- **Kit gameplay** di `components/game/` (ADR 010) menyusun primitif `components/ui/` dan tidak menggandakannya. Daftar komponen dan aturannya ada di `docs/ui-ux-overhaul/02-theme-tokens-and-ui-kit.md` §5. Komponen kit tidak memanggil store atau SDK; panel yang menghubungkannya.
- **Profil (ADR 011):**
  - `components/game/PixelAvatar.tsx`: avatar pixel dari sprite gratis yang sudah ada di atas latar material, `role="img"` dengan label; di samping nama ia `aria-hidden`.
  - `panels/profile/`: `PlayerCard` (avatar 4×, nama, gelar, negara, kode teman, preview pod), `LookEditor` (radio native berbentuk tile), `IdentityEditor` + `EditableRow` (edit inline, Escape batal, fokus kembali ke "Edit", batas edit dari namespace), `SecurityEditor` (password dan email, khusus akun full).
- **Tombol utama:** satu tombol `primary` per layar. Di layar Account, "Save look" menjadi primary hanya saat ada perubahan; tombol Save di baris identitas tetap secondary.
- **Toggle:** label tetap + `aria-pressed` (pola WAI-ARIA APG). Label tidak berubah mengikuti state.
- **PixelModal:**
  - `<dialog>` + `showModal()`, Escape menutup, fokus kembali ke pemicu;
  - hanya untuk pratinjau dan konfirmasi beli skin, keluar dari match yang berjalan, dan sign out saat antre atau dalam match.
- **State data:** setiap tampilan data punya state memuat, kosong, dan error yang menyebut penyebab dan langkah berikutnya (R-27).

## 8. Copy

- **Bahasa:** UI berbahasa Inggris, dengan istilah AGS yang sama seperti dokumentasi resmi. Dokumen belajar berbahasa Indonesia.
- **Gaya:**
  - tanpa em dash dan tanpa emoji;
  - sentence case;
  - CTA menyebut aksinya ("Find a Quick Match", "Buy · 50 RPSC").
- **Error** menyebut apa yang gagal dan langkah berikutnya. Pesan referee (`{ error, message }`) ditampilkan; path mentah dan status HTTP tidak dijadikan kalimat utama.
- **Petunjuk developer** (nama phase, Admin Portal, ruleset, payload, referee, AMS, Lobby, status HTTP, ID session) hanya ada di layar Log dan di Debug Drawer gameplay (ADR 010; Ctrl+Shift+D atau `?debug=1`, selalu ter-mount dengan `hidden`). HUD Arena memakai kalimat pemain: satu baris hint per fase, aturan lengkap di `<details>` "How this hand works", dan error meja dari `table/tableErrors.ts`.

## 9. Batas arsitektur

- **Akses data:** komponen tidak memanggil SDK. Data diambil lewat modul `src/ags/` dan store (`state/player.ts`, `match/matchStore.ts`, `ags/lobby.ts`, `ags/auth.ts`).
- **`src/ags/`** tetap utuh. Tambahan aditif yang disetujui:
  - `createdAt` dan `inviteTimeout` di `SessionView`;
  - `achievementDefinitions()` di `progression.ts`;
  - ADR 008: modul baru `account.ts` (identitas, aturan upgrade dari config IAM, pra-validasi, upgrade, `canUnlink`, unlink, Discord) dan `deviceId.ts`; katalog error upgrade `upgradeProblem` di `panels/account.ts`; `guestLogin()` dan `refreshAccount()` di `auth.ts`, serta `agsErrorCode()` dan `oauthErrorDescription()` di `errors.ts`. Store-nya `state/identity.ts`.
  - ADR 011: modul baru `profiles.ts` (look pemain lain, kode teman) dan store `state/looks.ts`; `profile.ts` diperluas (look, pengaturan game, private settings, picker); `account.ts` mendapat `loadEditRules`, `updateIdentity`, `checkDisplayName`, `fieldHints`, `changePassword`, `checkPassword`, `requestEmailChangeCode`, dan `changeEmail`; `users.ts` mendapat `rememberDisplayName`. Data dan validasinya ada di `packages/shared/src/profile.ts`.
  - ADR 009: modul baru `liarsTable.ts` (satu-satunya pemanggil Service Extension `rps-liars-table`, lewat `fetch` dengan token pemain), dan template `rps-table` di daftar duel `session.ts`. Store-nya `table/tableStore.ts`, aturan tampilannya `table/tableMachine.ts`.

  Fungsi, signature, dan pemanggilan SDK yang sudah ada tidak berubah, kecuali perubahan skin per move yang dicatat di ADR 006:
  - `commerce.ts`: `skinOffers()` (katalog `/skins`), `equippedSkinFor(move)`, dan `rememberLoadout()` menggantikan `equippedSkin` dan `rememberEquippedSkin`;
  - `progression.ts`: record `rps-settings` berbentuk `{ loadout }`; bentuk lama `{ equippedSkin }` dibaca sebagai loadout rock.
- **Kontrak backend** hanya bertambah secara aditif lewat ADR 006: `MatchResult.skins` (SKU per userId, terisi setelah resolve) dan error `skin_wrong_move`. `api.ts` hanya membaca body error.
- **Konfigurasi:** nama konfigurasi AGS tetap hanya ada di `packages/shared/src/ags-config.ts`. Besar hadiah diambil dari `RPS_WIN_REWARD` (`packages/shared/src/rules.ts`), bukan ditulis ulang.

## 10. Kontrak E2E

Daftar lengkapnya ada di `UX_AUDIT.md` bagian 9. Teks atau selector hanya boleh diubah bersama skripnya, dalam commit yang sama.

- **Dipertahankan:**
  - teks: "Signed in as", "Signed out", "Sign in with AccelByte", "Sign in (dev only)";
  - label `.score-row`, termasuk "Lobby", "User ID", "Token refreshes", "Backend /me", "Basic profile", "Game session", "Opponent";
  - atribut `data-*`;
  - `.move-button` dengan teks DOM huruf kecil;
  - `.verdict` dengan teks "You win" / "You lose" / "Draw";
  - `.presence` yang tetap memuat kata "queue" dan "menu";
  - `.segmented button` dan `.log li`;
  - `#friend-id`, `#dev-username`, `#dev-password`;
  - ADR 008 (`scripts/e2e-account.mjs`): tombol "Play as guest", "Unlink" (tidak ada untuk sign-in terakhir akun headless); baris sign-in `[data-platform]` berisi ikon platform, nama, dan `.signin__details` (nama akun, ID platform kecuali device, "This browser"/"Another browser", tanggal link); label `.score-row` "Account type" (`Headless (guest)` / `Full`), "Linked sign-ins", "Game user ID", "Game namespace", "Publisher user ID", "Publisher namespace"; `[data-platform]` di baris sign-in; judul kartu "Keep this account"; teks "Guest sign-in is not enabled".
- **Sudah berubah di UI v2** (skripnya ikut diperbarui):
  - "Dark theme: off/on" menjadi "Dark theme" + `aria-pressed`, di layar Account;
  - baris "Status" diganti headline `[data-role="match-status"]`;
  - saldo dibaca dari `[data-balance]` pada wallet. Loadout dibaca dari `data-loadout-rock`, `data-loadout-paper`, dan `data-loadout-scissors` pada kartu Store (menggantikan `data-equipped-sku`). Kartu skin: `.skin-card[data-sku][data-move]`, badge "owned" dan "equipped" (huruf kecil), tombol "Buy · N RPSC", toggle "Equip", filter `.store-filter button`;
  - "Buy" di kartu membuka pratinjau; pembelian lewat tombol "Buy · …" di dalam `dialog[open]`, lalu dialog menawarkan "Equip on <Move>";
  - kartu verdict: `[data-role="opponent-move"]` membawa `data-skin` (SKU skin lawan dari hasil wasit, atau kosong), dan caption menyebut nama skinnya;
  - ADR 007, server match AMS:
    - `[data-match-phase]` membawa `data-referee` (`backend` / `server` / `waiting` / `failed`, dan `table` untuk Liar's Table, ADR 009);
    - layar Log punya kartu `[data-match-server]` (`backend` / `ams`) dengan toggle "AMS dedicated server" dan baris skor "Current referee";
    - selama `waiting`, headline-nya "Connecting to the match server" dan kartu move nonaktif;
  - "Refresh token now", "Ask the backend who I am", tombol activity, dan "Simulate connection drop (dev only)" ada di layar Log;
  - klik di layar yang tidak aktif didahului helper `openScreen`; sign out lewat `clickSignOut`, yang menerima konfirmasi bila pemain masih antre atau dalam duel.
- **Liar's Table** (ADR 009): `.table-view[data-table-status][data-table-phase]`, deklarasi lawan di `[data-role="table-claim"][data-move]` (publik menurut aturan, setelah kedua pemain declare), pip hand `[data-hand]` di Hand Track (satu per hand yang sudah reveal; daftar kalimat ada di disclosure "Hand history" tanpa atribut itu), tombol "Play Liar's Table · 20 RPSC", "Take a seat · 20 RPSC", "Call the bluff", "Let it stand", "Leave the table", "Back to the Arena". Lock lawan tidak pernah dirender sebelum reveal.
- **UI/UX overhaul** (ADR 010, `docs/ui-ux-overhaul/04-phased-implementation-roadmap.md` §2) menambah kontrak secara bertahap:
  - mulai F2: score-row "Opponent" dan "Game session" pindah ke Debug Drawer, yang selalu ter-mount (`hidden`), sehingga `textContent` tetap terbaca;
  - sejak F3 (berlaku): `.table-view [data-seat="you"|"them"][data-chips][data-pod-status][data-spotlight]` di Player Pod menggantikan score-row "Your chips"; `[data-house-rule]` (plaque `<details>`) menggantikan score-row "House rule"; `[data-hand]` pindah ke pip Hand Track; kartu `[data-card-kind][data-face]` membawa `data-move` hanya saat terbuka, dan `data-role="table-claim"` hanya pada klaim lawan yang terbuka;
  - sejak F4 (berlaku): `.table-view[data-sequencer="idle"|"playing"][data-beat]` (presentasi; `data-table-status` dan `data-table-phase` tetap otoritatif dari store), region `[data-role="table-beat"]` (slot setinggi tetap di antara dua pod, `pointer-events: none`), tombol "Skip" menggantikan kontrol selama beat yang memblokir, dan helper `waitBeatsIdle` sebelum membaca klaim, chip akhir, dan verdict. Kartu hand yang sedang di-reveal tidak membawa `data-role="table-claim"` (role itu milik klaim publik hand yang sedang berjalan). `e2e-table` dijalankan dua kali: motion normal dan `--reduced-motion`.

  - sejak F6 (berlaku): selama duel klasik, kursi tampil sebagai `.duel-seats [data-seat]` dengan kartu `[data-card-kind="pick"]`. Tidak ada atribut `data-skin` di kursi (skin pick sendiri hanya menjadi kelas palet di svg), karena `e2e-skins` menganggap `data-skin` non-kosong sebelum resolve sebagai kebocoran. `.verdict`, `[data-role="opponent-move"][data-skin]`, dan caption `.verdict__move` tetap ter-render sejak frame pertama `resolved`.

  Uji kebocoran meja kemudian membaca `[data-role="match-status"]`, `[data-seat="them"]`, dan `[data-role="table-beat"]`, dan punya cek negatif bahwa selector itu menemukan elemen.
- **Profil** (ADR 011, `scripts/e2e-profile.mjs`, test user 3):
  - kartu pemain `[data-player-card]` dengan `[data-friend-code]`, `[data-role="profile-name"]`, `[data-role="profile-title"]`, dan avatar hero `.player-card__hero .px-avatar[data-avatar-icon][data-avatar-bg]`;
  - score-row "Display name", "User ID", "Account type", dan "Linked sign-ins" kini ada di disclosure "Account details" kartu itu (tetap terbaca lewat `textContent`);
  - editor `[data-look-editor]` dengan tile `.choice-grid--icons` / `.choice-grid--swatches`, `#look-title-select`, dan tombol "Save look";
  - baris `[data-edit-row="name|country|dob|language|timeZone"]` dengan tombol "Edit", "Save", dan "Cancel", field `#profile-display-name`, dan status `[data-name-check]`;
  - kartu `[data-security-editor]` dengan "Change password" / "Change email" dan field `#security-*`;
  - Friends: `#friend-id` kini berlabel "Friend code or user ID" dan menerima keduanya; teks tombol "Send friend request" tetap.
- **Rematch** (ADR 012, `scripts/e2e-rematch.mjs`, `docs/rematch-clash-audio/02` §8):
  - `.arena[data-match-round]` (ronde berjalan di session; kosong di luar duel) dan headline "Round N. Choose your move." mulai ronde 2;
  - Action Bar hasil `[data-rematch="idle|waiting|incoming|starting|disconnected|left|terminated|declined|expired|offline"]` dengan tombol tetap di slot yang sama: "Play again" / "Cancel rematch" / "Accept rematch", lalu "Find a Quick Match" atau "Decline", lalu "Leave the match". Tombol Liar's Table hanya di `idle`;
  - kalimat alasan di `[data-role="rematch-status"]` (`role="status"`, tanpa hitung mundur; hitung mundur di `.rematch-line__time`), pip `.verdict__pip` "Wants a rematch" di sisi lawan;
  - baris tray `[data-rematch-session]` (bukan `[data-session-id]`, yang dipakai `e2e-duel` untuk undangan) dan badge status bar "Rematch offer";
  - score-row Debug Drawer "Round", "Rematch", "Opponent presence"; kursi duel memakai pip "Disconnected" untuk lawan yang kursinya masih dipesan;
  - kartu hasil memakai `key` per ronde, jadi `[data-role="opponent-move"]` ronde sebelumnya hilang begitu ronde baru dimulai.
- **Clash** (ADR 013): `.clash-stage[data-clash="playing|done"][data-clash-kind="slash|smash|seal|recoil"][data-clash-winner="you|them|none"][data-clash-beat]` (dekoratif, `aria-hidden`); helper `waitClashIdle` dipanggil `playDuel` setelah verdict dibaca; tombol "Skip" (`[data-clash-controls="skip"]` saat ada kontrol rematch) menggantikan kontrol hasil selama clash. Caption hasil tidak lagi menggambar sprite (`.verdict__sprite`), karena panggung yang menggambarnya: skin lawan dibaca `e2e-skins` dari `.clash-actor--them .clash-actor__face svg` (kelas palet skin), sedangkan `data-skin` tetap di `[data-role="opponent-move"]`.
- **Audio** (ADR 014, `scripts/e2e-audio.mjs`, test user 3): score-row Debug Drawer "Audio" (`locked|unlocking|running|suspended|interrupted|closed`), "Muted" (`yes|no`), "Music", "Effects" (`50%`), "BGM instances", "Last cue", "Bake time"; toggle `.sound-mute` dengan label "Mute" + `aria-pressed`; `.statusbar__sound-settings` "Sound settings" membuka `.sound-popover` (fokus ke `#hud-music`, Escape menutup dan fokus kembali); kartu Account "Sound" dengan `#account-music`, `#account-effects`, tombol "Test sound". `launchChrome` memakai `--mute-audio` secara default. Sejak Fase 10 (director, `audio/director.ts`): `data-sfx="hover"` pada `.move-button`, "Play again", "Accept rematch" (Arena dan tray) memberi suara hover (hanya mouse); klik `.px-btn`/`.move-button` berbunyi kecuali `data-sfx="none"` (Mute, Test sound); "BGM instances" bernilai 1 setelah sign in dan setelah berapa pun rematch (`e2e-audio`, `e2e-rematch`).
- **Stage 3D** (ADR 015, `scripts/e2e-stage.mjs` di galeri `#__ui`, tanpa akun):
  - **Override E2E:** `launchChrome({ stage })` default `'flat'` menyuntik `globalThis.__RPS_STAGE__` sebelum script app berjalan, sehingga script lain tidak pernah memuat three.js atau membuat context WebGL.
    - Alasannya: dengan flag default, Chrome headless mencatat warning SwiftShader per context.
    - `'3d'` menambah `--use-angle=swiftshader --enable-unsafe-swiftshader`. Dengan SwiftShader otomatis, Chrome mencatat "GPU stall due to ReadPixels".
    - `'auto'` tidak menyuntik apa pun.
  - **Atribut:** `.arena[data-stage="3d|flat"][data-stage-reason]` dan `.stage-slot[data-stage-slot][data-stage-state][data-stage-shot][data-stage-transition="cut|spring|none"][data-stage-busy="true|false"]`. Slot duel `.stage-slot[data-stage-slot="duel"]` hanya ada di mode 3D untuk duel klasik, saat `in_session` dan `resolved` (Fase 4: clash 3D diputar di slot yang sama, di atas kartu hasil). Slot meja `[data-stage-slot="table"]` hanya ada di mode 3D di Liar's Table (Fase 5).
  - **Tombol move:** membawa `data-move` (aditif; label tetap huruf kecil). Director stage membacanya untuk hover/focus.
  - **Kartu Account "Stage":** `[data-stage-settings]` dengan toggle "3D stage" dan "Calm stage" (`aria-pressed`). Disembunyikan selama alasan stage `rollout`. Dengan reduced motion, Calm terkunci on dengan kalimat alasan. `e2e-audio` memeriksanya (user 3, stage dipaksa 3d).
  - **Plate 3D:** di mode 3D, kartu `[data-card-kind="pick"]` di kursi duel disembunyikan secara visual (pola `.sr-only`), tetapi tetap ada di DOM.
  - **Clash 3D (Fase 4):** di mode 3D, `.clash-stage` tidak dirender (`display: none`), tetapi tetap ada di DOM dengan semua atribut `data-clash*` dan kelas palet `.clash-actor--them`, jadi `waitClashIdle` dan `e2e-skins` tetap bekerja tanpa animasi CSS yang berjalan di belakang canvas. Slot duel memakai shot `clash_faceoff`, `clash_charge`, `clash_impact`, `clash_settle` (urutan itu); Skip dan clash yang tidak ditonton berakhir dengan cut ke `clash_settle`. Kartu hasil (frame dan isi) muncul bersama verdict. `sceneSummary()` menamai bidak clash `piece:<you|them>-<move>-<skin>-<frame>` dan pool partikel `fx:particles-<spark|shard|fleck>`, tanpa nama move, jadi uji kebocoran di `e2e-duel` tetap berlaku.
  - **Meja 3D (Fase 5):**
    - slot `.stage-slot[data-stage-slot="table"]` adalah anak `.table-center[data-role="table-beat"]`, di sel grid yang sama dengan banner. Banner tetap di atas surface-nya sendiri, di tepi atas slot. Slot `aria-hidden` dan tidak menambah teks, jadi live region membaca hal yang sama;
    - permukaan stage mengikuti referee: `table` selama session `rps-table`, `duel` selain itu. Di mode 3D, `.table-felt--shake` tidak berjalan (jolt kamera menggantikannya), dan pod meja menjadi plate ringkas (kartu DOM 40 px, satu baris mulai 600 px). Atribut pod dan kartu tidak berubah;
    - tombol "Call the bluff" dan "Let it stand" membawa `data-table-action="call|pass"` (aditif) untuk hover/focus director meja;
    - shot `table_establish`, `table_pov`, `table_claims`, `table_call`, `table_reveal`, `table_stake`, `table_tribunal_them`, `table_tribunal_you` (nama = sisi yang dituduh), `table_settle`, `table_finished`. Skip dan flush menjadi cut;
    - `sceneSummary()` menamai kartu `card:<you|them>-<claim|lock>-back` dan `card:<you|them>-<claim|lock>-<move>` (move hanya bila DOM juga menampilkannya: klaim lawan setelah keduanya declare, lock lawan hanya saat reveal), chip `chips:<kamu>-<lawan>`, koin `coin`.
  - **Demo meja galeri:** tombol `[data-table-demos]` "Waiting to sit", "Declare", "Lock", "Call", "Table won, paid out", "Play the reveal", dengan beat di `data-table-beat`. Meja galeri memakai `TableBoard` dengan slot `gallery-table`.
  - **Demo clash galeri:** 9 tombol ("Slash, you win" sampai "Draw, scissors"), "Skip", "Clash at normal speed", "Clash instantly"; beat demo di `[data-clash-demos][data-clash-beat]`. Klik lewat `el.click()` agar slot tidak ter-scroll keluar layar (stage berhenti menggambar saat slot tidak terlihat).
  - **Flag `--stage 3d`:** `e2e-duel`, `e2e-rematch` (juga dengan `--reduced-motion`), `e2e-skins`, `e2e-table` (Fase 5; berbiaya, butuh tiga app Extend dan NoSQL menyala).
  - **Kartu galeri:** `[data-stage-card][data-stage][data-stage-reason][data-stage-state]`.
  - **Score-row Debug Drawer:** "Stage", "Stage reason", "Stage state", "Stage tier" (`high|medium|low`, ditambah " (fixed)" untuk stage yang dipaksa), "Frame p95", "JS p95", "Stage motion", "Stage shot", "Art size", "Frames", "Draw calls", "Geometries", "Textures", "Programs", "Context losses", "Warm-up". Kartu galeri punya baris yang sama.
  - **Hook dev:** `window.__rpsStageDebug` (`audit`, `info` termasuk `pulse` dan `perf`, `sceneSummary`, `loseContext`, `restoreContext`, `setTier`, `perf`, `resetPerf`), khusus build dev. Debu bernama `fx:dust` di `sceneSummary()` dan hanya ada di Full.
  - **Helper:** `stageOf`, `waitStageIdle`.
- **Uji kebocoran move** membaca `[data-role="match-status"]` dan `[data-role="opponent-move"]`. Elemen `opponent-move` hanya dirender setelah match selesai. Jangan pindahkan pesan move keluar dari kedua elemen itu.

## 11. Verifikasi setiap perubahan UI

- `pnpm typecheck`, `pnpm test`, dan `node scripts/e2e-all.mjs` (dev server harus berjalan).
- Kontras setiap pasangan warna baru dihitung dengan skrip di bagian 2.
- Probe layout di 1280, 960, 768, 375, dan 320 untuk kedua tema. Yang dicek:
  - tidak ada overflow;
  - status bar ≤ 56 px di ponsel;
  - aksi utama terlihat di 320×568;
  - bar bawah tidak menutup konten.
- Keyboard: Tab ke nav dan isi layar, Escape menutup modal, dan fokus selalu terlihat.
- Emulasi `forced-colors: active` dan `prefers-reduced-motion: reduce`.
- Pengukuran stage (ADR 015, Fase 6): `node scripts/measure-stage.mjs [--runs 3] [--chunk]` mengikuti protokol dokumen 04 §8.2 (1280×800 dan 375×667, SwiftShader dan `--enable-gpu`, throttle CPU 1× dan 4×, median p95 dari 3 run). Hanya angka dari skrip ini yang dilaporkan.
- Perubahan stage 3D (ADR 015): `node scripts/e2e-stage.mjs` hijau, termasuk:
  - palette audit 100% di kedua tema;
  - memori GPU datar setelah redraw berulang;
  - context loss dan restore;
  - console bersih.
- Laporan Delivery Gate antislop (core + human, ui, layoutmobile, copywriting) sebelum setiap checkpoint.
