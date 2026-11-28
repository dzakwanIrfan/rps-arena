# 05 · Rencana implementasi bertahap

> **Status:** rencana, 2026-11-28. Fase 1 baru dimulai setelah user menyetujui dokumen 01 sampai 05.
>
> - Setiap fase adalah satu checkpoint: perubahan kecil yang fokus, tes dan E2E hijau, laporan singkat di akhir.
> - Fase 6 dan 9 berhenti untuk persetujuan user (sprite dan suara). Fase 4 opsional karena memakai fleet AMS yang berbiaya.
> - Commit mengikuti pola proyek: `feat(rematch-p1): …`, `feat(clash-p5): …`, `feat(audio-p8): …`. Commit hanya dibuat kalau user memintanya.
> - Di `docs/progress.md` rangkaian ini menjadi satu baris baru, **Phase 14 · Rematch, clash, audio (ADR 012-014)**, yang diperbarui di setiap checkpoint.

## 1. Ringkasan fase

| Fase | Fitur | Nama | Yang terlihat pemain | Berhenti untuk user? | Risiko E2E |
| --- | --- | --- | --- | --- | --- |
| 0 | semua | Lima dokumen ini | tidak ada | ya (persetujuan rencana) | tidak ada |
| 1 | Rematch | Model ronde dan idempotensi per ronde | tidak ada | tidak | sedang (body move berubah) |
| 2 | Rematch | Handshake rematch di wasit | tidak ada | tidak | rendah |
| 3 | Rematch | Play Again di client, UI, dan `e2e-rematch` | Play again bekerja | tidak | tinggi (alur hasil berubah) |
| 4 (opsional) | Rematch | Rematch di dedicated server AMS | Play again di duel AMS | ya (izin biaya fleet) | sedang |
| 5 | Clash | Fondasi: aturan, token, `clashScript`, panggung | panggung clash dasar | tidak | sedang (kartu hasil berubah) |
| 6 | Clash | Sprite clash baru | tidak ada sampai disetujui | ya (persetujuan `#__ui`) | tidak ada |
| 7 | Clash | Empat koreografi penuh | clash lengkap | tidak | rendah |
| 8 | Audio | AudioManager, pengaturan, kontrol HUD | tombol suara, dua suara acuan | ya (sprite speaker) | tinggi (warning console) |
| 9 | Audio | Desain suara dan Sound board | tidak ada sampai disetujui | ya (persetujuan dengar) | tidak ada |
| 10 | Audio | Director, sinkron clash, verifikasi akhir | game lengkap bersuara | tidak | sedang |

Urutan dan ketergantungan:

```text
1 ─► 2 ─► 3 ─► (4 opsional)
               │
5 ─► 6 ─► 7 ───┤
               ▼
          8 ─► 9 ─► 10
```

Fase 5 sampai 7 tidak bergantung pada rematch, tetapi dijadwalkan setelah Fase 3 supaya `VerdictCard` hanya dirombak sekali per ronde. Fase 10 membutuhkan Fase 3 (chime rematch) dan Fase 7 (beat clash).

## 2. Aturan yang berlaku di setiap fase

- **Pemeriksaan wajib:** `pnpm typecheck`, `pnpm test`, `pnpm lint`, dan `node scripts/e2e-all.mjs` dengan `pnpm dev` berjalan. Jangan mengedit file app saat E2E berjalan, karena HMR me-reload halaman dan reload berarti sign out.
- **Sebelum commit:** `pnpm scan:secrets`.
- **Kontrak E2E:** teks atau selector yang berubah dipindah bersama skripnya dalam commit yang sama (`ui-design.md` §10).
- **Admin Portal:** tidak ada perubahan yang dibutuhkan untuk Fase 1 sampai 10. Pemeriksaan read-only dengan AGS CLI butuh `ags auth login` dulu (dokumen 01 bagian 7.3).
- **Permission:** tidak ada permission IAM baru (dokumen 02 bagian 3.4). Kalau ternyata muncul 403, tambahkan satu permission spesifik lewat user dan catat di `docs/progress.md`.
- **antislop DURING:** fase yang menyentuh UI, CSS, layout, atau copy ditutup dengan laporan Delivery Gate (core + human, ui, layoutmobile, copywriting) berisi bukti per butir. R-35 berarti klik setiap kontrol yang disentuh dan mencatat hasilnya.
- **Gerbang anti slop dari permintaan user** (dicek di setiap fase yang relevan):
  - UI: tanpa tombol generik, tanpa gradien ungu atau neon, tanpa emoji OS sebagai pengganti sprite, tanpa modal yang menutupi permainan;
  - animasi: tidak ada goyangan `scale(1.2)` atau opacity saja; setiap hasil benar-benar memotong, menghantam, membungkus, atau memantul;
  - audio: tidak ada bip sinus tunggal, tidak ada path file fiktif (nol request audio), tidak ada BGM ganda saat Play Again.
- **Copy:** Inggris, sentence case, tanpa em dash (`git grep --untracked -nP '\x{2014}'` kosong di file yang disentuh), dan CTA menyebut aksinya.
- **`docs/journal.md`** milik user dan tidak disentuh.

## 3. Rincian per fase

### Fase 1 · Rematch: model ronde dan idempotensi per ronde

**Scope file:**
- `docs/adr/012-rematch-ronde-di-session-yang-sama.md` (baru)
- `packages/shared/src/types.ts`, `session-status.ts` (baru) + `session-status.test.ts`, `telemetry-events.ts`
- `apps/server/src/services/match.ts`, `progression.ts`, `economy.ts`, `afterMatch.ts` beserta tesnya
- `apps/server/src/routes/matches.ts` + `matches.test.ts`
- `apps/server/src/ags/agsClient.ts` (baca `statusV2` dan `previousStatus`)
- `apps/client/src/ags/session.ts`, `api.ts`, `match/matchStore.ts` (move membawa `round`), `panels/arena.ts`
- `scripts/cheat-tests.mjs`
- `docs/progress.md` (baris Phase 14, utang farming)

**Detail implementasi:**
1. Tulis ADR 012 dari dokumen 02 bagian 3 dan 4.
2. `presenceOf()` di `packages/shared/src/session-status.ts` menggantikan dua salinan status aktif. Server memakainya di `assertMember` (move boleh dari `active` dan `disconnected`). Client memakainya di `ags/session.ts`. Sementara itu `opponentStatus()` memetakan `disconnected` ke `left`, sehingga layar belum berubah sampai Fase 3.
3. Wasit menyimpan `SessionMatch { round, rounds }` dengan ronde selalu 1 di fase ini. Body move wajib membawa `round`, dan ronde lain dijawab `409 stale_round` dengan pesan "That move was for another round."
4. `MatchResult.round`; `matchKey` di progression dan economy; `HistoryEntry.round` dengan entri lama dibaca sebagai ronde 1; metadata kredit `{ sessionId, round }`; Lobby `rps_match_resolved` membawa `round`; telemetry `schema_version` 2.
5. Client menyimpan `round` dari response terakhir dan mengirimnya bersama move.
6. Probe live `VERIFY` pertama dari dokumen 01 bagian 7.2: tutup tab B saat duel, baca session sebagai user 1 dengan `node scripts/ags-call.mjs GET /session/v1/public/namespaces/{namespace}/gamesessions/<id> --as user:1`, lalu catat `status`, `statusV2`, dan `previousStatus` di `docs/progress.md`.

**Anti-Slop checklist:**
- Tidak ada perubahan visual (`e2e-all` membuktikannya).
- Pesan penolakan baru yang bisa terbaca pemain lewat `describeError` berbentuk kalimat pemain: tanpa em dash, tanpa kode HTTP sebagai kalimat utama (`ui-design.md` §8).
- Komentar kode mengikuti `// AGS:`, `// SECURITY:`, dan `// VERIFY:` (CLAUDE.md).

**Strategi E2E/testing:**
- Unit: ronde 2 dengan kunci `5c1e…9a0d#2` dihitung tepat sekali; memutar ulang ronde 1 tidak menghitung apa pun; riwayat lama tanpa `round` tetap terdeteksi sebagai ronde 1; `presenceOf` untuk setiap status; move dengan ronde lain ditolak.
- Route: body tanpa `round` ditolak 400; response membawa `round`.
- `node scripts/cheat-tests.mjs`: semua kasus lama tetap OK, ditambah `stale_round`.
- `node scripts/e2e-all.mjs`: ronde 1 berperilaku persis seperti sebelumnya.

**Definition of Done:**
- Semua pemeriksaan wajib hijau, `cheat-tests` termasuk `stale_round`.
- Hasil probe status DISCONNECTED tercatat, dan `VERIFY` yang terjawab dihapus dari kode.
- ADR 012 berstatus diterima; baris Phase 14 dan utang farming ada di `docs/progress.md`.

### Fase 2 · Rematch: handshake di wasit

**Scope file:**
- `apps/server/src/services/rematch.ts` (baru, reducer murni) + `rematch.test.ts`
- `apps/server/src/services/match.ts` + tes, `routes/matches.ts` + tes
- `packages/shared/src/types.ts` (`RematchView`), `rules.ts` (`REMATCH_OFFER_SECONDS = 15`), `ags-config.ts` (`lobbyTopics.rematchUpdate`), `telemetry-events.ts` (`rps_rematch`)
- `apps/server/src/index.ts`, `ds/main.ts` (wiring notifikasi, telemetry, scheduler, sweep)
- `scripts/cheat-tests.mjs`

**Detail implementasi:**
1. Reducer murni `nextRematch(state, event, now)` mencakup baris 1 sampai 12 tabel dokumen 02 bagian 6. Reducer tidak memanggil AGS.
2. Service: baca session (`getGameSession`), hitung presence, jalankan reducer di bagian tanpa `await`, lalu kirim efek. Efeknya adalah `notifyUser` dengan topic `rps_rematch_update` dan telemetry `rps_rematch`, semuanya best effort.
3. Endpoint `POST /matches/:sessionId/rematch` dengan schema `{ round, intent }`. `GET` dan response move mendapat `rematch`. Allowlist response diperbarui.
4. Timer kedaluwarsa lewat `setTimer` yang bisa diinjeksi, ditambah cek lazy di setiap akses. Sweep memori setiap 60 detik untuk session yang tidak disentuh selama 15 menit.
5. Pesan penolakan: "This round is not over yet.", "Your opponent lost connection. Try again when they are back.", "Your opponent left the session.", "The rematch is closed for this round."

**Anti-Slop checklist:**
- Pesan penolakan berbentuk kalimat pemain dan menyebut langkah berikutnya bila ada (R-27 untuk state error).
- Tidak ada perubahan UI.

**Strategi E2E/testing:**
- Unit reducer: setiap baris tabel 6, tekan bersamaan, request ulang idempotent, timer terlambat dan cek lazy, sweep.
- Route: schema body (`intent` di luar enum ditolak 400, `round` 0 ditolak 400), kode penolakan, dan response tanpa move ronde berjalan.
- `cheat-tests`: orang luar meminta rematch (403 `not_a_member`), ronde palsu (409 `stale_round`), satu pemain tidak bisa memulai ronde sendirian (dua `request` dari pemain yang sama tidak menaikkan ronde), move untuk ronde mendatang (409).
- `e2e-all` tetap hijau, karena client belum memanggil endpoint baru.

**Definition of Done:** semua pemeriksaan wajib hijau, `cheat-tests` mencakup empat kasus rematch, dan dokumen 02 diperbarui bila implementasi menemukan perbedaan.

### Fase 3 · Rematch: Play Again di client, UI, dan E2E

**Scope file:**
- `apps/client/src/match/matchMachine.ts` + tes (`round`, `ROUND_STARTED`), `match/rematchControl.ts` (baru) + tes, `match/matchStore.ts`
- `apps/client/src/api.ts` (`requestRematch`, `withdrawRematch`, versi keepalive)
- `apps/client/src/panels/MatchPanel.tsx`, `panels/arena.ts`, `panels/VerdictMove.tsx`
- `apps/client/src/shell/InviteTray.tsx`, `shell/StatusBar.tsx`
- `apps/client/src/state/player.ts`, `state/playerStore.ts` (kunci `matchKey`)
- `apps/client/src/styles/game.css`, `styles.css` (pip, status line, tray)
- `.claude/rules/ui-design.md` §10, `UX_AUDIT.md` (UX-13)
- `scripts/lib/e2e.mjs`, `scripts/e2e-rematch.mjs` (baru), `scripts/e2e-all.mjs`

**Detail implementasi:**
1. `ROUND_STARTED` dan `MATCH_RESOLVED` per ronde (dokumen 02 bagian 7.5).
2. Store: polling dan `refreshFromAgs()` aktif saat `resolved`; handler `rps_rematch_update`; aksi `requestRematch`, `cancelRematch`, `acceptRematch`, dan `declineRematch`; `withdraw` sebelum "Find a Quick Match", "Leave the match", dan sign out; keepalive `withdraw` di `beforeunload`.
3. `rematchControl()` menurunkan state tombol (dokumen 02 bagian 7.3). `ActionSlot` merender tabel 8.2 dengan slot 1 yang tetap. Tombol Liar's Table hanya tampil di `idle`.
4. Checklist reset ronde (dokumen 02 bagian 7.6), termasuk `VerdictCard key={matchKey}`.
5. Pip "Wants a rematch" di caption lawan, live region `[data-role="rematch-status"]`, baris tray `[data-rematch-session]`, dan badge "Rematch offer".
6. Debug Drawer: score-row "Round", "Rematch", dan "Opponent presence".
7. `opponentStatus()` kini membedakan `disconnected`, dengan pip "Disconnected" di kursi duel dan status line tabel 8.2.
8. Duel `rps-duel-ams` belum menampilkan Play again (dokumen 02 bagian 9).

**Anti-Slop checklist:**
- R-02 dan copy: semua string tabel dokumen 02 bagian 8.2 dan 8.3, tanpa em dash, sentence case.
- R-03: tiga tombol membungkus tanpa overflow di 320, 375, 768, 960, dan 1280 px; tap target 44 px.
- R-15: CTA spesifik ("Play again", "Accept rematch", "Cancel rematch"); tidak ada "Continue" atau "OK".
- R-19: tawaran masuk hanya satu `stamp-in`; tidak ada pulsa berulang.
- R-25: kontras setiap pasangan warna baru (pip, tray) diukur dengan `python3 ~/.claude/skills/antislop-human/contrast-check.py`.
- R-26: tombol "Play again" yang mati selalu punya alasan tertulis lewat `aria-describedby`; tidak ada tombol yang tidak melakukan apa-apa.
- R-27: request yang sedang jalan (`aria-busy`), error request dengan langkah berikutnya, dan state OFFLINE.
- R-32 dan R-39: Tab, Enter, dan Space bekerja; fokus pindah sesuai tabel 8.2; `cursor: pointer` dan `not-allowed`.
- R-34: Parchment dan Slate.
- Tidak ada modal untuk tawaran (permintaan user: modal kaku dilarang).
- R-35: click-through setiap tombol baru di kedua layar, dicatat per tombol.

**Strategi E2E/testing:**
- Unit: setiap baris tabel 7.1 lewat `rematchControl`; `ROUND_STARTED` ganda atau terlambat; `MATCH_RESOLVED` ronde lama diabaikan.
- `scripts/e2e-rematch.mjs` (test user 1 dan 2, port baru):
  1. Quick Match, ronde 1 rock vs scissors.
  2. A "Play again" → B melihat tawaran di Arena; B "Accept rematch" → keduanya di ronde 2 dengan score-row "Game session" yang sama; uji kebocoran ronde 2 (`opponent-move` ronde 1 sudah hilang); verdict benar; `[data-balance]` pemenang naik 10.
  3. B menolak → A melihat "RPS Tester 2 declined the rematch.", tombol mati, fokus di "Find a Quick Match".
  4. Ronde baru, lalu keduanya klik "Play again" bersamaan → tepat satu ronde baru, tanpa notice error, "Round" sama di kedua layar.
  5. A klik "Leave the match" → di layar B tombol mati dengan alasan; waktunya diukur dan dilaporkan.
  6. Tutup tab → layar yang tersisa menampilkan OPPONENT_DISCONNECTED; dengan `--slow`, setelah 65 detik menjadi OPPONENT_LEFT.
  7. Tawaran tidak dijawab → EXPIRED setelah 15 detik, tombol aktif lagi.
  8. Tawaran saat B ada di layar Store → baris tray dan badge, Accept dari tray.
  9. `reportConsole` di kedua layar.
- Dijalankan dua kali: motion normal dan `--reduced-motion`.
- `node scripts/e2e-all.mjs` dengan `e2e-rematch` setelah `e2e-duel`; `e2e-skins` tetap hijau.

**Definition of Done:** semua pemeriksaan wajib hijau, `e2e-rematch` lulus di kedua mode, laporan Delivery Gate dengan bukti, kontrak §10 diperbarui dalam commit yang sama dengan skripnya, dan UX-13 ditandai selesai.

### Fase 4 · Rematch di dedicated server AMS (opsional, berbiaya)

**Scope file:** `apps/server/src/ds/lifecycle.ts` + tes, `ds/main.ts`, `apps/client/src/panels/MatchPanel.tsx` (Play again untuk `rps-duel-ams`), `scripts/e2e-ams.mjs`, ADR 012 (bagian konsekuensi).

**Detail implementasi:** fase `rematch_window` dan event `round_started` (dokumen 02 bagian 10). Server keluar kalau rematch final dan masa tenggang habis, kalau tidak ada tawaran 60 detik setelah resolve, atau saat drain. Semua aksi tetap POST, jadi CORS tidak berubah.

**Anti-Slop checklist:** sama dengan Fase 3 untuk teks yang muncul di duel AMS; headline "Connecting to the match server" tetap.

**Strategi E2E/testing:** unit lifecycle (`resolved` → `rematch_window` → `in_session` ronde 2 → exit); `pnpm ams:local` dengan dua jendela; `node scripts/e2e-ams.mjs --cloud` hanya setelah user mengizinkan menyalakan fleet; probe keepalive lintas origin (`VERIFY` dokumen 01 bagian 7.2).

**Definition of Done:** tes lifecycle hijau, run lokal terbukti, dan hasil run cloud (atau alasan tidak dijalankan) tercatat di `docs/progress.md`.

### Fase 5 · Clash: fondasi

**Scope file:**
- `docs/adr/013-koreografi-clash-duel-klasik.md` (baru), `.claude/rules/ui-design.md` §4a dan §10
- `apps/client/src/styles/tokens.css` (token dan blok reduced), `lib/motion.ts` + tes
- `apps/client/src/match/clashScript.ts` (baru) + tes, `match/clashSequencer.ts` (baru)
- `apps/client/src/components/game/ClashStage.tsx` (baru), `panels/MatchPanel.tsx`, `styles/game.css`
- `apps/client/src/dev/Gallery.tsx` (demo "Clash choreography")
- `scripts/lib/e2e.mjs` (`waitClashIdle`)

**Detail implementasi:**
1. ADR 013 dan amandemen §4a dari dokumen 03 bagian 2.
2. Token baru dibaca `lib/motion.ts` (`ClashDurations`).
3. `clashScript()` menghasilkan beat dan cue untuk keempat kind dengan timeline dokumen 03 bagian 5.
4. `clashSequencer` mengikuti pola `table/tableSequencer.ts`, termasuk "langsung ke frame akhir" saat Arena tersembunyi atau tab di belakang.
5. `ClashStage` memakai sprite yang sudah ada (`CARD_BACK`, ROCK, PAPER, SCISSORS): faceoff, reveal, ma, charge, dan settle dengan perspektif dokumen 03 bagian 3. FX khusus menunggu Fase 7.
6. Tombol "Skip" di slot 1 selama clash.
7. CSS clash F6 yang lama dihapus, digantikan panggung ini.

**Anti-Slop checklist:**
- R-19: setiap gerak punya tujuan tertulis (dokumen 03 bagian 11); tidak ada fade-up untuk semua elemen.
- R-39: tidak ada gerak di reduced motion; tidak ada gerak lebih dari 5 detik; panggung `aria-hidden` dan `pointer-events: none`.
- R-40: tinggi panggung dipesan, tanpa layout shift.
- R-03: panggung muat di 320 px tanpa overflow; sprite skala bilangan bulat.
- R-29: tidak ada warna baru di luar tabel token.
- R-34: kedua tema, dan forced colors.
- Placeholder FX di galeri diberi label jelas sebagai placeholder, tidak tampil di Arena (R-23, R-38).

**Strategi E2E/testing:**
- Unit `clashScript`: urutan beat sama di tiga mode, total normal ≤ 2420 ms, reduced ≤ 300 ms, instant 0, perspektif menang dan kalah membalik arah.
- Render test: `.verdict`, caption, dan `[data-role="opponent-move"][data-skin]` ada di render pertama; panggung `aria-hidden`.
- Probe Chrome: `getAnimations()` (tidak ada yang lebih dari 5 detik, tidak ada yang tersisa setelah `done`, nol di reduced); galeri di 5 lebar × 2 tema.
- `e2e-match`, `e2e-duel`, dan `e2e-skins` hijau di motion normal dan `--reduced-motion`; `waitClashIdle` dipakai sebelum klik "Play again".

**Definition of Done:** semua pemeriksaan wajib hijau, ADR 013 diterima, dan laporan Delivery Gate dengan screenshot galeri.

### Fase 6 · Clash: sprite baru (berhenti untuk persetujuan)

**Scope file:** `apps/client/src/components/pixel-art/sprites.ts`, `styles/pixel-art.css`, `components/pixel-art/sprite.test.ts`, `dev/SpriteSheet.tsx`, `ui-design.md` §5 (setelah disetujui).

**Detail implementasi:** gambar sprite di dokumen 03 bagian 7 dengan format `rows`, paling banyak 4 peran warna, dan material yang sudah ada. Tampilkan di SpriteSheet dan di demo clash dengan kedua tema. Belum ada pemakaian di Arena.

**Anti-Slop checklist:**
- R-23: berhenti dan minta persetujuan sebelum sprite dipakai; sprite yang ditolak digambar ulang.
- R-04: setiap sprite punya alasan relevansi di tabel §5.
- Tanpa kanji atau aksara palsu (keputusan user); ofuda memakai coretan abstrak.
- Tanpa emoji dan library ikon.

**Strategi E2E/testing:** `validateSprite` untuk setiap sprite baru (lebar baris, karakter `.ofsh`); screenshot galeri di kedua tema; `e2e-all` tetap hijau karena Arena belum berubah.

**Definition of Done:** user menyetujui setiap sprite di `#__ui`, dan tabel §5 `ui-design.md` diperbarui.

### Fase 7 · Clash: empat koreografi penuh

**Scope file:** `apps/client/src/components/game/ClashStage.tsx`, `styles/game.css`, `match/clashScript.ts` + tes, `dev/Gallery.tsx`.

**Detail implementasi:**
1. FX per kind dari dokumen 03 bagian 6: tebasan dengan kertas terbelah, hantaman dengan shockwave dan gunting patah, segel ofuda dengan cincin ke dalam, dan pantulan seri dengan percik sesuai material.
2. Partikel seeded dari `matchKey`.
3. Shake dan kilatan lokal sesuai batas ADR 013.
4. Perlakuan skin (dokumen 03 bagian 6.5).
5. Gambar diam akhir untuk reduced dan instant.

**Anti-Slop checklist:**
- Setiap hasil benar-benar memperlihatkan aksinya (memotong, menghantam, membungkus, memantul), bukan ikon yang digoyang.
- R-19: shake paling banyak satu per ronde dan nol untuk segel; kilatan lokal satu kali.
- Kilatan tidak pernah lebih dari 3 per detik dan tidak pernah memenuhi layar (WCAG 2.3.1).
- Tanpa glow, blur, gradien, dan rotasi sprite.
- R-25: hasil tetap terbaca dari teks stempel di kedua tema; R-34; forced colors.
- R-35: putar sembilan demo galeri dan satu duel nyata per kind, dicatat.

**Strategi E2E/testing:** render test per kind (kelas frame akhir, palet ash pada yang kalah); unit `clashScript` untuk material seri; probe `getAnimations()` dan jumlah elemen bergerak (≤ 32); galeri 5 lebar × 2 tema; `e2e-all` dan `e2e-rematch` di kedua mode.

**Definition of Done:** semua pemeriksaan wajib hijau, user meninjau demo, dan laporan Delivery Gate dengan screenshot per kind.

### Fase 8 · Audio: AudioManager, pengaturan, kontrol HUD

**Scope file:**
- `docs/adr/014-audio-prosedural.md` (baru)
- `apps/client/src/audio/audioManager.ts`, `settings.ts`, `useAudio.ts`, `bank.ts`, `cues.ts` (dua cue acuan: `ui-click`, `hyoshigi-double`), `synth/` (primitif awal) beserta tesnya
- `apps/client/src/shell/SoundControl.tsx` (baru), `shell/StatusBar.tsx`, `panels/AccountPanel.tsx` (kartu "Sound"), `styles/shell.css`
- `apps/client/src/components/pixel-art/sprites.ts` (`SPEAKER`, `SPEAKER_OFF`)
- Debug Drawer: score-row audio (dokumen 04 bagian 9.2)
- `scripts/lib/cdp.mjs` (`--mute-audio` default, opsi flag autoplay), `scripts/play-two.mjs` (`--audio`), `scripts/e2e-audio.mjs` (baru), `scripts/e2e-all.mjs`
- `CLAUDE.md` (folder `audio/` di struktur), `ui-design.md` (kontrol suara, sprite)

**Detail implementasi:**
1. Siklus hidup dan aturan unlock dokumen 04 bagian 3.3: tidak ada context sebelum aktivasi; visibility; HMR dispose; StrictMode aman.
2. Graph bus dan limiter.
3. Pengaturan `rps:audio`.
4. Kontrol HUD sesuai tabel dokumen 04 bagian 8.1, termasuk pengukuran overflow 320 px dan fallback-nya.
5. Dua cue acuan yang sudah berlapis penuh, untuk membuktikan pipeline dari DSP ke `AudioBuffer` dan ke speaker.

**Anti-Slop checklist:**
- Audio: tidak ada `OscillatorNode` mentah sebagai suara; cue acuan minimal 2 layer; nol request file audio.
- R-26: Mute dan Sound settings benar-benar bekerja; "Test sound" berbunyi.
- R-32 dan R-39: toggle dengan label tetap + `aria-pressed`; popover ditutup Escape, fokus kembali ke pemicu; range dengan label terlihat.
- R-03: status bar ≤ 56 px dan tanpa overflow di 320 px (diukur).
- R-23: sprite speaker disetujui di `#__ui` sebelum masuk status bar.
- R-34: kedua tema; forced colors untuk range.

**Strategi E2E/testing:**
- Unit dokumen 04 bagian 9.1 untuk manager, pengaturan, dan primitif.
- `scripts/e2e-audio.mjs` (test user 3): nol warning sebelum dan sesudah unlock, "Audio" `running`, Mute bertahan setelah sign in ulang, nol request audio.
- `node scripts/e2e-all.mjs`: semua skrip tetap tanpa warning console, karena audio tidak pernah membuat context sebelum klik.
- Probe layout status bar di 5 lebar × 2 tema.
- `pnpm play --audio 1`: hanya jendela 1 yang berbunyi.
- Probe `VERIFY` audio dari dokumen 01 bagian 7.2 (teks warning, output headless, nilai flag autoplay).

**Definition of Done:** semua pemeriksaan wajib hijau, `e2e-audio` lulus, sprite speaker disetujui, ADR 014 diterima, dan laporan Delivery Gate.

### Fase 9 · Audio: desain suara dan Sound board (berhenti untuk persetujuan dengar)

**Scope file:** `apps/client/src/audio/cues.ts` (20 cue), `audio/synth/` (primitif tambahan), `audio/music.ts`, `audio/bgm.ts` beserta tesnya, `dev/Gallery.tsx` (Sound board).

**Detail implementasi:**
1. Semua cue di tabel dokumen 04 bagian 4, dengan varian round-robin.
2. Dua layer BGM (dokumen 04 bagian 5): 92 BPM, 16 birama, seam overlap-add, bake mono 22,05 kHz.
3. Sound board: putar setiap cue dan varian, nyalakan dan matikan layer BGM, demo ducking, serta tabel peak, RMS, waktu bake, dan memori yang terukur.
4. Kalau waktu bake satu potongan idle lebih dari 50 ms, pecah per birama atau pindahkan ke Worker.

**Anti-Slop checklist:**
- Setiap cue minimal 2 layer, dibuktikan oleh tes.
- Motif tanda tangan konsisten di stinger, BGM, dan chime.
- Tidak ada riff "oriental" parodi atau gong crash.
- R-36 dan R-40: semua angka loudness dan waktu di laporan adalah hasil ukur; yang tidak diukur ditulis "tidak diukur".

**Strategi E2E/testing:** unit DSP (determinisme, tanpa NaN, peak ≤ −3 dBFS, seam), satu tes per cue untuk jumlah layer; Sound board dibuka di Chrome tanpa warning console.

**Definition of Done:** user mendengar dan menyetujui setiap cue dan kedua layer BGM di Sound board, dan tabel ukur tercatat di laporan.

### Fase 10 · Audio: director, sinkron clash, verifikasi akhir

**Scope file:** `apps/client/src/audio/director.ts` + tes, `audio/bgm.ts` (pergantian layer), `match/clashSequencer.ts` (hook beat), atribut `data-sfx` di `panels/MatchPanel.tsx` dan `shell/InviteTray.tsx`, `scripts/e2e-rematch.mjs` (cek "BGM instances"), `docs/progress.md`, `ui-design.md`, status ADR 012-014.

**Detail implementasi:**
1. Director memetakan event ke cue (dokumen 04 bagian 4) dari match store, `clashSequencer`, `rematchControl`, dan listener UI delegasi.
2. Cue clash diputar di awal setiap beat. Audio mengikuti visual, sehingga keterlambatan kecil terdengar sebagai "suara sedikit di belakang", bukan "suara mendahului gambar".
3. Ducking sesuai dokumen 04 bagian 6.
4. Layer duel masuk saat `in_session` dan keluar saat hasil.
5. Chime rematch tetap berbunyi saat tab di belakang.
6. Skip clash menghentikan cue clash yang tersisa dan memutar stinger saja.

**Anti-Slop checklist:**
- BGM tidak pernah ganda: "BGM instances" bernilai 1 setelah berapa pun rematch.
- Tidak ada suara sebelum interaksi dan tidak ada suara untuk error.
- Laporan Delivery Gate penuh untuk seluruh rangkaian (core + human, ui, layoutmobile, copywriting) dengan click-through R-35.

**Strategi E2E/testing:**
- Unit director: tabel event ke cue, termasuk beat clash per kind, state rematch, mode reduced, dan Skip.
- `node scripts/e2e-all.mjs`, `scripts/e2e-rematch.mjs` (dua kali rematch, "BGM instances" = 1 di kedua layar), dan `scripts/e2e-audio.mjs`, masing-masing di motion normal dan `--reduced-motion`.
- Sesi manual `pnpm play --audio 1`: satu match, tiga rematch, satu seri.

**Definition of Done:** semua pemeriksaan wajib hijau di kedua mode, laporan Delivery Gate tanpa FAIL, baris Phase 14 menjadi DONE dengan bukti, dan ADR 012-014 berstatus diterima.

## 4. Kontrak E2E yang bertambah

| Fase | Kontrak baru atau berubah | Dibaca oleh |
| --- | --- | --- |
| 1 | Body move wajib membawa `round` | `cheat-tests.mjs` |
| 3 | `[data-match-phase][data-match-round]`, `[data-rematch]`, `[data-role="rematch-status"]`, tray `[data-rematch-session]`, score-row "Round", "Rematch", "Opponent presence", tombol "Play again", "Cancel rematch", "Accept rematch", "Decline" | `e2e-rematch.mjs` |
| 3 | Tombol Liar's Table tidak lagi tampil di `resolved` | `e2e-table.mjs` mulai dari `idle` (dicek) |
| 5 | `.clash-stage[data-clash][data-clash-kind][data-clash-winner][data-clash-beat]`, `waitClashIdle`, tombol "Skip" di slot 1 selama clash | `e2e-match`, `e2e-duel`, `e2e-rematch` |
| 8 | score-row "Audio", "Muted", "Music", "Effects", "BGM instances", "Last cue"; `--mute-audio` default di `launchChrome` | `e2e-audio.mjs`, `e2e-rematch.mjs` |

Yang tidak berubah: `.verdict`, `[data-role="opponent-move"][data-skin]`, `.verdict__move`, `[data-role="match-status"]`, `.move-button`, score-row "Opponent" dan "Game session", `[data-session-id]` untuk undangan, dan semua teks di `ui-design.md` §10.

## 5. Risiko dan mitigasi

| Risiko | Dampak | Mitigasi |
| --- | --- | --- |
| `status` v1 dan `statusV2` berperilaku beda dari asumsi | Presence salah | Probe live di Fase 1 sebelum logika rematch ditulis |
| Peringatan autoplay muncul di salah satu jalur | Semua E2E gagal | Context hanya dibuat di dalam handler aktivasi; `e2e-audio` menguji sebelum dan sesudah klik |
| Farming RPSC lewat rematch tanpa batas | Ekonomi bocor | Keputusan user; dicatat sebagai utang; telemetry `round` dan `rps_rematch` membuat polanya terlihat |
| Backend restart di tengah ronde 2 | Ronde hilang | Pesan jelas ke pemain (dokumen 02 bagian 6); utang DS-lite yang sudah tercatat |
| Status bar overflow di 320 px | R-03 gagal | Diukur di Fase 8, dengan fallback berurutan |
| Waktu bake menyebabkan jank | Klik pertama terasa lambat | Bake di waktu idle, diukur, Worker bila lebih dari 50 ms |
| Suara prosedural terdengar murahan | Kesan slop | Resep berlapis, IR bersama, persetujuan dengar di Fase 9 |
| Sprite terlalu ramai di 48 px | Clash sulit dibaca | Persetujuan Fase 6, gambar diam akhir yang terbaca, screenshot 320 px |
| `pnpm play` dua BGM | Bising | `--audio` default 1 |
