# 03 · Koreografi Liar's Table

Status: rencana, 2026-11-27. Dokumen ini menjelaskan apa yang dilihat pemain di setiap ketukan permainan, dan bagaimana client menyusun ketukan itu dari view server tanpa mengubah game logic. Aturan permainan tetap milik Service Extension `rps-liars-table` (ADR 009). Angka aturan berasal dari `LIARS_TABLE` (`packages/shared/src/liars.ts`): buy-in 20, 20 chip awal, 5 hand, stake 4, penalti call 4, 30 detik per fase, dan 60 detik untuk duduk.

## 1. Pola pikir: bukan giliran, tetapi utang aksi

Di Liar's Table kedua pemain bertindak **bersamaan** dalam setiap fase. Jadi "Active Turn Spotlight" dirancang sebagai jawaban atas satu pertanyaan: **siapa yang masih harus bertindak di fase ini?**

| Fase server | Aksi yang ditunggu | Data di view (tanpa membocorkan isi) |
| --- | --- | --- |
| `WAITING` | duduk | `seats[i].seated` |
| `ACTIVE` / `DECLARE` | mengirim klaim | `seats[i].hasDeclared` |
| `ACTIVE` / `LOCK` | mengunci move nyata | `seats[i].locked` |
| `ACTIVE` / `CALL` | menuduh atau membiarkan | `seats[i].actedCall` |

Spotlight menyala di pod yang masih berutang aksi. Kalau keduanya berutang, spotlight menyala di pod **kamu**, karena hanya itu yang bisa kamu ubah. Setelah kamu bertindak, spotlight pindah ke pod lawan dengan pip "Thinking". Setelah keduanya bertindak, tidak ada spotlight, dan meja menunggu fase berikutnya.

## 2. Zona meja

Satu kolom di semua lebar, karena meja adalah satu adegan dengan dua sisi yang berhadapan. Di lebar ≥ 960 kolom itu tetap berada di dalam konten maksimal 760/960 px (`ui-design.md` §6).

```text
┌──────────────────────────────────────────┐
│ HUD   ● ● ◐ ○ ○      Banned: ✂     ▮▮▮▮▯ 0:24 │  1. HudStrip: HandTrack · HouseRulePlaque · PhaseMeter
├──────────────────────────────────────────┤
│ RPS Tester 2            ◆◆ 16    [Ready] │  2. Pod lawan: nama · ChipStack · pip status
│  claim [ paper ]   lock [ ▒▒ ]           │     kartu klaim (data-role="table-claim") · kartu lock tertutup
├──────────────────────────────────────────┤
│          ═══  CALL OR LET IT STAND ═══   │  3. Table Center: panggung Banner + FloatingCue
├──────────────────────────────────────────┤
│  claim [ rock ]    lock [ rock ]         │  4. Pod kamu: kartu milikmu selalu terbuka untukmu
│ You                     ◆◆◆ 24 [Your move]│     spotlight = bingkai terracotta
├──────────────────────────────────────────┤
│ [ Call the bluff ]   [ Let it stand ]    │  5. ActionBar: satu-satunya zona interaktif
└──────────────────────────────────────────┘
   Debug Drawer (hidden) · Party (diciutkan)
```

Aturan zona:

- **Hanya ActionBar yang interaktif**, selain pip HandTrack dan ringkasan plaque (keduanya membuka inspect). Banner dan cue memakai `pointer-events: none` dan tidak pernah tumpang tindih dengan ActionBar.
- Di bawah 600 px, ActionBar menempel di bawah viewport (`position: sticky`) di atas bar navigasi bawah. Bantalannya mengikuti `env(safe-area-inset-bottom)`, sehingga aksi utama selalu terlihat di 320×568 (`ui-design.md` §6).
- **Fokus visual.** Elemen DOM tidak punya kamera. "Fokus" dibuat dengan tiga hal:
  - zona yang sedang beraksi tampil penuh, sementara zona lain diredupkan dengan palet `--ash` ringan (palette swap, bukan opacity pada teks, supaya kontras teks tetap terukur);
  - spotlight pada pod yang berutang aksi;
  - `scrollIntoView({ block: 'nearest' })` pada Table Center hanya kalau zona itu keluar dari viewport. Fokus keyboard tidak pernah dipindah otomatis, kecuali ke ActionBar setelah fase berganti, dan hanya kalau fokus sebelumnya ada di ActionBar.

## 3. Peta fase langkah demi langkah

Kolom "Headline" adalah isi `[data-role="match-status"]` yang baru (ringkas, live region, tidak pernah menyebut move lawan). Kolom "Beat masuk" adalah beat yang dimainkan sequencer saat masuk ke langkah ini (bagian 4).

| Langkah (`tableStep`) | Headline | ActionBar | Pod kamu | Pod lawan | Beat masuk |
| --- | --- | --- | --- | --- | --- |
| `sit` | Take your seat | "Take a seat · 20 RPSC" (primary) + baris "Buy-in 20 RPSC, chips come back at the end" | belum duduk, spotlight | belum duduk atau Ready (sudah duduk) | `table_open` (meja muncul, stagger zona) |
| `wait_for_opponent` | Waiting for your opponent | kosong (tombol Leave tetap ada di slot lama) | duduk, Ready | spotlight, "Thinking"; PhaseMeter menghitung 60 s | `seat_taken` (chip 20 masuk ke pod) |
| `declare` | Declare a move | grid move: "Declare" | spotlight | Thinking atau Ready (`hasDeclared`) | `phase_open:DECLARE` (banner "Hand 3: declare", pip hand aktif) |
| `declared` | Waiting for their claim | kosong | kartu klaim kamu tertutup di slot, Ready | spotlight, Thinking | `you_acted` (kartu meluncur ke slot) |
| `lock` | Lock what you really play | grid move: "Lock" | spotlight | klaim lawan **terbuka** di `[data-role="table-claim"]` | `claims_open` (kedua kartu klaim flip bersamaan, banner "Claims are open") |
| `locked` | Waiting for their lock | kosong | kartu lock kamu (terbuka hanya untukmu) | spotlight; pip LOCK muncul saat `locked` | `you_acted` |
| `call` | Call the bluff or let it stand | "Call the bluff" · "Let it stand" | spotlight | klaim lawan tetap terbuka, lock tertutup | `phase_open:CALL` (banner "Liar or not?") |
| `called` | Waiting for the reveal | kosong | Ready | spotlight atau Ready (`actedCall`, keputusannya tidak terlihat) | `you_acted` |
| reveal (hand baru di `hands[]`) | Hand 3 revealed | tombol "Skip" | lihat bagian 4 | lihat bagian 4 | sekuens reveal |
| `finished` | Table over | "Back to the Arena" (primary) | ChipStack akhir | ChipStack akhir | `table_finished` lalu `payout` |
| `cancelled` | Table cancelled | "Back to the Arena" | refund kalau sudah duduk | | `table_cancelled` (+ `payout` refund) |
| `not_a_player` | You are not at this table | Leave | | | tidak ada |

## 4. Sekuens Claim → Call → Reveal → Consequence

Contoh nyata, dihitung dengan `playHand` dari `packages/shared/src/liars.ts`. Hand 3, aturan Standard, chip sebelum hand **kamu 24, lawan 16**.

| Kejadian | Kamu | Lawan |
| --- | --- | --- |
| Klaim (DECLARE) | rock | paper |
| Lock (move nyata) | rock (jujur) | scissors (bohong) |
| Call | kamu menuduh lawan | lawan menuduh kamu |

`playHand([24, 16], ...)` menghasilkan `chips: [36, 4]`. Sekuens memecahnya menjadi langkah yang bisa diikuti mata:

| t (ms) | Beat | Yang terlihat | Chip setelah beat | Live region `[data-role="table-beat"]` |
| --- | --- | --- | --- | --- |
| 0 | `reveal_start` | banner "Reveal"; zona lain redup | 24 / 16 | "Hand 3 revealed." |
| 300 | `cards_flip` | kedua kartu lock flip (320 ms, stagger 60 ms) di samping klaim masing-masing | 24 / 16 | |
| 680 | `stamps` | stempel HONEST (sage) di sisi kamu, BLUFF (ochre) di sisi lawan | 24 / 16 | "You played rock. They said paper and played scissors: a bluff." |
| 920 | `stake_transfer` | rock mengalahkan scissors; 4 chip mengalir dari pod lawan ke pod kamu (480 ms) dengan cue `+4` | 28 / 12 | "Rock beats scissors: +4 chips." |
| 1400 | `call_verdict` (seat kamu) | jeda 400 ms, banner "LIAR!" dari sisi kamu, lalu "Right call"; 4 chip mengalir dari lawan; shake 240 ms | 32 / 8 | "Your call was right: +4 chips." |
| 2400 | `call_verdict` (seat lawan) | banner "LIAR!" dari sisi lawan, lalu "Wrong call"; 4 chip mengalir dari lawan (palet ash pada pihak yang membayar). Tidak ada shake kedua dalam hand yang sama | 36 / 4 | "Their call was wrong: +4 chips." |
| 3400 | `hand_settled` | chip menetap di `chipsAfter` = 36 / 4; pip hand 3 menjadi "win"; zona kembali normal | 36 / 4 | |
| ≤ 3900 | `phase_open:DECLARE` | banner "Hand 4: declare"; grid move aktif | | |

Aturan sekuens:

- **Urutan beat mengikuti urutan aturan** di `playHand`: stake dulu, lalu call per seat dalam urutan seat 0, 1. Jumlah antara dihitung ulang di client dengan `playHand` dari chip hand sebelumnya: `hands[n-2].chipsAfter`, atau `[20, 20]` untuk hand pertama. Chip akhir selalu diambil dari `chipsAfter` server. Kalau hasil hitung ulang berbeda dari server (misalnya versi aturan tidak sama), sequencer langsung melompat ke `chipsAfter` dan mencatatnya di Debug Drawer.
- **Pembayar tidak pernah di bawah 0.** `playHand` sudah membatasinya. Cue menampilkan jumlah yang benar-benar dibayar, bukan jumlah nominal penalti.
- **Hand seri** (lock sama): `stake_transfer` diganti cue "Draw: no chips move".
- **Tanpa call:** `call_verdict` dilewati, sehingga sekuens selesai lebih cepat (sekitar 1,4 s).
- **House rule:**
  - INVERSION: banner stake berbunyi "Inversion: scissors wins".
  - DOUBLE_STAKES: cue `+8`.
  - BANNED_MOVE: kartu banned di grid tetap nonaktif dengan catatan "banned" (kontrak E2E `e2e-table.mjs:28`).

## 5. Visual Sequencer (presentation queue)

**Tujuan:** memisahkan *state permainan* (otoritatif, dari server) dari *apa yang sedang ditampilkan* (presentasi), sehingga animasi berjalan berurutan tanpa menyentuh store atau game logic.

```text
tableStore (otoritatif)          sequencer (presentasi)                  TableBoard
view terbaru  ──accepted──►  beatsBetween(target, view) ──► antrean ──► snapshot "displayed"
(newerView)                  target := view                  play 1 beat    + beat aktif
                                                             sekali jalan   (data-beat)
tableStep(store.view) ─────────────────────────────────────────────────► ActionBar (kontrol)
```

**Bagian-bagiannya:**

| Bagian | File (usulan) | Sifat |
| --- | --- | --- |
| `beatsBetween(prev, next, seat)` | `apps/client/src/table/tableBeats.ts` | fungsi murni: dua view → daftar beat. Diuji dengan Vitest memakai fixture `dev/tableFixtures.ts` |
| `createSequencer({ durations, mode })` | `apps/client/src/components/game/sequencer.ts` | antrean generik (tidak tahu Liar's Table), dipakai ulang oleh duel klasik di F6 |
| `useSequencer(...)` | file yang sama | hook `useSyncExternalStore`, sama seperti `useTable` |

**Jenis beat** untuk Liar's Table:

- `table_open`, `seat_taken`, `phase_open`, `you_acted`, `opponent_ready`;
- `claims_open`, `reveal_start`, `cards_flip`, `stamps`, `stake_transfer`, `call_verdict`, `hand_settled`;
- `table_finished`, `table_cancelled`, `payout`.

Setiap beat membawa snapshot tampilan setelah beat itu: view, plus override chip untuk langkah antara.

**Aturan antrean:**

1. **Diff terhadap target, bukan terhadap yang sedang tampil.** `target` adalah view terakhir yang sudah diubah menjadi beat. Dengan begitu, view yang sama yang datang dua kali (poll dan Lobby) tidak menghasilkan beat ganda. `newerView` di store sudah menjamin view tidak pernah mundur.
2. **View pertama tidak dianimasikan.** `beatsBetween(null, view)` mengembalikan `[]`: meja langsung tampil apa adanya. Ini berlaku untuk reload, sign-in ulang, dan adopsi duel (`adoptActiveDuel`).
3. **Batas ketertinggalan.** Kalau antrean memuat beat dari lebih dari satu hand (misalnya setelah koneksi putus selama dua hand), beat hand-hand lama diringkas menjadi satu `hand_settled` per hand tanpa animasi. Hanya hand terakhir yang dimainkan penuh.
4. **Kontrol tidak pernah menunggu lebih dari anggaran.**
   - ActionBar menampilkan kontrol dari `tableStep(store.view)` yang otoritatif. Kontrol baru aktif setelah beat pemblokir selesai: `phase_open` paling lama 900 ms, sekuens reveal paling lama 4 s.
   - Kalau sisa waktu fase (`phaseDeadline - now`) di bawah 5 s, antrean langsung di-flush.
   - Jatah 30 detik per fase dihitung oleh server sejak fase dimulai, jadi pemain kehilangan paling banyak 4 detik untuk menonton reveal. PhaseMeter selalu menampilkan sisa waktu sebenarnya.
5. **Skip.** Selama sekuens pemblokir, ActionBar menampilkan tombol "Skip" (`<button>` native, bisa di-Tab). Menekannya mem-flush antrean ke snapshot akhir. Klik di Table Center juga melakukan skip.
6. **Aksi sendiri tidak menunggu.** Saat kamu declare, lock, atau call, beat `you_acted` (240 ms) dimainkan dan tidak memblokir apa pun. Respons server dari `act()` masuk seperti view lainnya.
7. **Pergantian session langsung me-reset antrean** (sama seperti `follow()` di `tableStore.ts`).
8. **Mode motion:**
   - normal: durasi dari token;
   - reduced: durasi 0, hold 300 ms;
   - `?motion=instant`: semua 0.

   Di ketiga mode, urutan beat dan atribut tetap sama.

**Atribut untuk E2E dan debug** (presentasi, terpisah dari atribut otoritatif):

| Atribut | Sumber | Nilai |
| --- | --- | --- |
| `.table-view[data-table-status]`, `[data-table-phase]` | store (otoritatif, tidak berubah dari sekarang) | `WAITING` / `ACTIVE` / `FINISHED` / `CANCELLED`, `DECLARE` / `LOCK` / `CALL` / `DONE` |
| `.table-view[data-sequencer]` | sequencer | `idle` / `playing` |
| `.table-view[data-beat]` | sequencer | jenis beat aktif, atau kosong |

## 6. Live region dan keamanan informasi

- Headline `[data-role="match-status"]` tetap satu kalimat status, tanpa nomor hand dan tanpa move.
- Beat diumumkan di region baru `[data-role="table-beat"]` (`aria-live="polite"`). Pengumuman baru dibuat per beat yang punya teks, paling banyak satu per 600 ms, supaya pembaca layar tidak kebanjiran.
- **Move lawan hanya muncul setelah reveal.**
  - Sebelum reveal, region beat, pod lawan, dan headline hanya boleh memuat klaim lawan (publik setelah kedua pihak declare).
  - Lock lawan tidak ada di client sebelum reveal, karena server tidak mengirimnya.
  - Atribut `data-move` pada kartu lock lawan hanya ada saat kartu terbuka.
- **Uji kebocoran diperbarui dalam commit yang sama dengan perombakan** (dokumen 04 §2). Uji itu membaca pod lawan `[data-seat="them"]`, region beat, dan headline. Pod kamu tidak ikut dibaca, karena di sana kartu milikmu memang terbuka.

## 7. Kasus tepi

| Kasus | Yang terjadi di server | Yang ditampilkan |
| --- | --- | --- |
| Lawan kehabisan waktu | server mengisi klaim acak, lock jujur, tanpa call | beat biasa; pod lawan sempat ber-pip "Out of time" saat fase lewat tanpa `hasDeclared` |
| Lawan keluar dari session | kursinya tetap dimainkan otomatis (isi modal "Leave this table?") | pip "Away, autoplay" di pod lawan; permainan berlanjut |
| Reload atau sign-in ulang di tengah hand | view lengkap | tampil langsung tanpa animasi (aturan antrean 2) |
| Poll gagal sementara (503 saat pod berganti) | | Notice "The table is not answering. Retrying." di atas ActionBar; antrean tetap; detail di drawer |
| Aksi ditolak karena fase sudah lewat | `failed_precondition` | Notice "That phase just ended…", lalu `refresh()` seperti sekarang (`tableStore.ts:104`) |
| Meja batal (lawan tidak duduk dalam 60 s) | `CANCELLED` + refund oleh Event Handler | banner "Table cancelled", lalu beat `payout` refund setelah `rps_table_settled` |
| Payout belum dilaporkan | `settled` masih false | stempel verdict tampil; beat koin menunggu `settled` atau fallback 6 s (`SETTLE_FALLBACK_MS`) |

## 8. Ke duel klasik (fase F6)

Sequencer dan kit yang sama dipakai di Quick Match/Private Duel dengan beat yang lebih sedikit:

- `opponent_ready`: lawan sudah memilih, tanpa isi;
- `clash`: kedua kartu flip di sekitar pelat "VS";
- `verdict`: stempel `.verdict`;
- `reward`: koin +RPSC, hanya setelah wallet benar-benar bertambah (R-38, `state/player.ts`).

Kontrak `playDuel` di `scripts/lib/e2e.mjs` (teks "Your opponent has chosen", `.verdict`, `[data-role="opponent-move"][data-skin]`) dijaga dengan aturan yang sama.
