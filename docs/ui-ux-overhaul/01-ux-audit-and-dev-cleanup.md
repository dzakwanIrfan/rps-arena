# 01 · Audit UX gameplay dan pembersihan info developer

Status: rencana, 2026-11-27. Belum ada kode yang berubah. Dokumen ini adalah bagian pertama dari rangkaian *Core Gameplay UI/UX Overhaul*:

- `01` audit (dokumen ini);
- `02` token dan UI kit;
- `03` koreografi Liar's Table;
- `04` roadmap.

Lingkupnya layar gameplay: kartu Arena saat match berjalan, dengan Liar's Table sebagai fokus pertama. Layar non-gameplay (Friends, Progress, Store, Account, Log) tidak disentuh.

Keputusan user yang menjadi dasar rangkaian ini:

| Keputusan | Isi |
| --- | --- |
| antislop | mode During, untuk perencanaan dan implementasi |
| Motion | MOTION 3 untuk semua permukaan gameplay (Liar's Table dulu, lalu duel klasik); shell dan layar lain tetap MOTION 1 |
| Debug | Debug Drawer khusus gameplay (Ctrl+Shift+D atau `?debug=1`); layar Log/Inspector tetap |
| Tema | 8-bit retro muted tetap dipakai dan diperkaya: palet, font, dan bingkai pixel bertakik tidak diganti |

## 1. Peta komponen dan alur data saat ini

```text
Extend Service Extension rps-liars-table
      │  GET/POST /v1/tables/{sessionId}...   (ags/liarsTable.ts, satu-satunya pemanggil)
      ▼
table/tableStore.ts ──── poll 2 s (POLL_MS, baris 27)
      │                 + Lobby rps_table_update / rps_table_settled (onNotification, baris 150)
      │                 + newerView: jawaban lama tidak menggulung layar mundur
      ▼  TableStoreState { view, loading, busy, error, errorCode, settled }
table/tableMachine.ts ── tableStep(view)     → langkah pemain (sit, declare, lock, call, ...)
      │                  tableHeadline/Hint  → teks headline dan hint
      ▼
panels/MatchPanel.tsx  (kartu Arena: headline, hint, notice, score-row, ActionSlot)
      └── panels/TableView.tsx  TableBoard (score-row, timer, StepControls, TableResult, Revealed hands)
```

Yang sudah benar dan dipertahankan:

- **Satu sumber kebenaran.** Server mengirim seluruh view meja yang sudah disaring per pemain. Lock lawan tidak pernah ada di client sebelum reveal (`extend/rps-liars-table/pkg/service/view.go`, komentar SECURITY).
- **`newerView` (tableMachine.ts:66).** Fungsi ini menjamin view hanya bergerak maju. Visual Sequencer (dokumen 03) dibangun di atasnya.
- **`tableStep` (tableMachine.ts:23).** Ini fungsi murni yang menurunkan aksi yang valid dari view. Fungsi ini tetap menjadi penentu kontrol mana yang aktif.
- **Satu slot aksi (`ActionSlot`, MatchPanel.tsx).** Tombol pertama di slot ini tetap di tempatnya antar-fase, sehingga fokus keyboard tidak hilang.

## 2. Masalah utama yang ditemukan

### 2.1 Liar's Table bukan turn-based, tetapi layar tidak menunjukkannya

Kedua pemain bertindak **bersamaan** di setiap fase. DECLARE, LOCK, dan CALL masing-masing punya jatah 30 detik (`LIARS_TABLE.phaseSeconds`). Tidak ada "giliran A lalu B". Yang membingungkan pemain sebenarnya adalah:

- **"Siapa yang masih harus bertindak?"** View sudah membawa jawabannya tanpa membocorkan isi: `hasDeclared`, `locked`, dan `actedCall` untuk kedua seat. Sekarang data itu tidak ditampilkan sama sekali. Pemain hanya melihat "waiting for their lock".
- **"Apa yang baru saja terjadi?"** Satu view baru bisa melompati beberapa ketukan sekaligus. Contoh nyata: pemain A sudah lock, lalu B lock dan call terisi timeout. Poll berikutnya langsung membawa hand berikutnya dalam fase DECLARE ditambah satu entri baru di `hands[]`. Di layar, ini berarti satu baris teks bertambah di daftar "Revealed hands" dan kontrol berganti dalam satu frame. Klaim, call, reveal, dan konsekuensinya tidak pernah tampil sebagai urutan.

### 2.2 Teks dan angka mentah menumpuk

Contoh isi kartu Arena pada fase LOCK hand 3, dari atas ke bawah:

1. headline "Hand 3 of 5: lock your real move";
2. hint dua kalimat tentang lock;
3. score-row Opponent;
4. score-row Game session;
5. score-row House rule;
6. score-row Hand;
7. score-row Your chips;
8. score-row chips lawan;
9. timer digit;
10. kotak klaim lawan;
11. tiga tombol move;
12. daftar Revealed hands berisi dua kalimat padat per hand;
13. tombol Leave the table;
14. kartu Party di bawahnya.

Totalnya sekitar 14 blok, 6 angka, dan 2 ID, padahal keputusan yang dibutuhkan saat itu hanya satu: **pilih move yang benar-benar dimainkan**.

### 2.3 Info developer bocor ke layar pemain

Lihat tabel di bagian 3.

## 3. Daftar tindakan per elemen

Kolom "Tindakan":

- **Hapus**: hilang dari HUD pemain.
- **Drawer**: pindah ke Debug Drawer.
- **Visual**: diganti elemen visual dari UI kit (dokumen 02).
- **Ringkas**: tetap ada sebagai teks, tetapi dipendekkan.

| # | Isi sekarang | Lokasi | Masalah | Tindakan | Pengganti |
| --- | --- | --- | --- | --- | --- |
| 1 | Score-row "Game session" berisi ID session yang dipendekkan | `MatchPanel.tsx:94` | ID internal AGS, tidak berguna bagi pemain | Drawer | E2E `bothInSession` membaca baris ini lewat `textContent` (`scripts/lib/e2e.mjs:122`), jadi baris tetap ter-render di dalam drawer yang `hidden` |
| 2 | Score-row "Opponent" dengan teks "(invited, not joined yet)" / "(left the match)" | `MatchPanel.tsx:93` | nama lawan penting, tetapi sebagai baris data ia bersaing dengan angka lain | Visual + Drawer | nama di Player Pod lawan (dokumen 02), status join sebagai pip; score-row kontrak E2E pindah ke drawer |
| 3 | "Reading the table from the Liar's Table referee." | `MatchPanel.tsx:63` | jargon arsitektur ("referee") saat loading | Visual | skeleton meja (zona kosong berbingkai); kalimat aslinya ke drawer |
| 4 | "AMS is assigning a dedicated server to this duel; the moves open once it answers." | `MatchPanel.tsx:60` | jargon infrastruktur di duel klasik AMS | Ringkas + Drawer | headline "Connecting to the match server" tetap (kontrak E2E, `e2e-ams`), hint teknis ke drawer |
| 5 | Notice "Waiting for the Lobby connection; match updates arrive through it." | `MatchPanel.tsx:86` | nama layanan AGS | Ringkas | "Reconnecting" + ikon sinyal `ConnectionIcon` yang sudah ada |
| 6 | Pesan error mentah, misalnya "Reading the table failed with HTTP 503 (...)", "the table answered HTTP 503", "no table for this session yet; sit first" | `tableStore.ts:81,104` lewat `describeError` (`ags/errors.ts:37`) | status HTTP dan pesan gRPC menjadi kalimat utama (melanggar `ui-design.md` §8) | Ringkas + Drawer | kalimat pemain dipetakan dari `errorCode` (tabel di bagian 5); status dan pesan mentah ke drawer |
| 7 | Badge "Updating" | `TableView.tsx:176`, `MatchPanel.tsx:295` | state refresh internal dari player store | Hapus | payout ditampilkan sebagai beat koin (dokumen 03) |
| 8 | Hint `tableHint` panjang di setiap fase, misalnya "Sitting down takes 20 RPSC from your wallet and gives you 20 chips. Five hands, and the chips left at the end come back as RPSC." | `tableMachine.ts:147`, ditampilkan di `MatchPanel.tsx:63` | aturan lengkap diulang setiap fase | Ringkas | satu baris aksi per fase (dokumen 03 §3); aturan lengkap ke inspect "How this hand works" |
| 9 | Score-row "House rule" dengan teks seperti "Double stakes: 8 chips a hand" | `TableView.tsx:46`, `tableMachine.ts:108` | aturan yang mengubah cara menang tampil setara dengan baris data lain | Visual | House Rule Plaque (ikon + label pendek), detail lewat inspect |
| 10 | "Hand 3 of 5" muncul dua kali: di headline dan di score-row "Hand" | `tableMachine.ts:80`, `TableView.tsx:47` | duplikat | Visual | Hand Track: 5 pip, pip aktif ditandai; headline tidak lagi memuat nomor hand |
| 11 | Daftar "Revealed hands": "Hand 2: draw / You said rock, played rock. They said rock, played rock. / chips 24 to 16" | `TableView.tsx:61-79`, `tableMachine.ts:129` | hand yang baru terjadi harus dibaca sebagai paragraf | Visual | hand terakhir dimainkan sebagai sekuens reveal; riwayat jadi pip di Hand Track, detail per hand lewat inspect. Atribut `[data-hand]` tetap ada (kontrak E2E) |
| 12 | Timer berupa digit besar `0:24` | `TableView.tsx:53` | tidak ada rasa "waktu menipis" | Visual | Phase Meter: bar pixel 30 segmen + detik; palette swap di 10 detik terakhir |
| 13 | Chip sebagai angka di score-row "Your chips" / "<name> chips" | `TableView.tsx:48-49` | angka terpenting meja tampil sebagai data biasa | Visual | Chip Stack di setiap Player Pod: ikon chip + angka besar; perubahan tampil sebagai floating cue `+4` / `-4` |
| 14 | Kartu "Party" tetap tampil di bawah Arena selama duel | `MatchPanel.tsx:105` | dua kartu bersaing saat pemain harus fokus | Ringkas | diciutkan menjadi satu baris selama `in_session`, dibuka lagi setelah match |
| 15 | Kalimat hasil "Final chips 24 to 16. The house is paying your 24 chips back as RPSC." | `TableView.tsx:177` | dua angka dalam satu kalimat, ditambah istilah "house" | Visual | stempel verdict + Chip Stack akhir + beat koin; teks "Paid out:" tetap terlihat (kontrak E2E, `e2e-table.mjs:139`) |

Elemen yang **tidak** termasuk kebocoran dan tetap dipertahankan:

- Headline `[data-role="match-status"]` (live region). Isinya dipendekkan, tetapi elemennya tetap.
- Kotak klaim lawan `[data-role="table-claim"]`. Ini fakta publik menurut aturan permainan.
- Modal "Leave this table?" Isinya menjelaskan konsekuensi nyata bagi pemain.

## 4. Inventaris beban kognitif per fase

"Blok" dihitung sebagai unit visual terpisah di kartu Arena (headline, paragraf, baris data, kontrol, daftar). Targetnya: **satu instruksi + satu keputusan** terlihat tanpa scroll di 320×568. Sisanya bisa dibuka lewat inspect.

| Fase | Blok sekarang | Angka atau ID terlihat | Keputusan yang dibutuhkan | Target |
| --- | --- | --- | --- | --- |
| Sit | 7 | buy-in 20, chips 20, hands 5, ID session | duduk atau pergi | 4: plaque, pod lawan (belum duduk), satu baris "Buy-in 20 RPSC", tombol Take a seat |
| Declare | 12 | hand, 2 chip, timer, ID | pilih klaim | 5: HUD (track, plaque, meter), dua pod, grid move |
| Lock | 14 | sama + klaim lawan | pilih move nyata | 5: HUD, pod lawan dengan kartu klaim terbuka, kartu klaim kamu, grid move |
| Call | 13 | sama | tuduh atau biarkan | 5: HUD, pod lawan dengan klaim, dua tombol |
| Reveal | tidak ada (hanya satu baris di daftar) | 2 chip | tidak ada, pemain menonton | sekuens beat (dokumen 03 §4), tanpa kontrol baru |
| Finished | 9 | 4 angka di kalimat hasil | kembali ke Arena | stempel verdict, Chip Stack akhir, beat koin, tombol Back to the Arena |

## 5. Pemetaan error ke kalimat pemain

`describeError` tetap dipakai untuk drawer. HUD membaca `errorCode` dari `BackendError` (`ags/liarsTable.ts`, `GRPC_CODES`) dan menampilkan:

| `errorCode` | Penyebab umum | Kalimat pemain (usulan, English sesuai §8 `ui-design.md`) |
| --- | --- | --- |
| `failed_precondition` | fase sudah berganti, misalnya karena timeout | "That phase just ended. Here is the table now." |
| `invalid_argument` | move yang dilarang | "That move is banned at this table." |
| `permission_denied` | bukan anggota meja | "You are not seated at this table." |
| `not_found` | meja atau session hilang | "This table is gone. Head back to the Arena." |
| `unavailable`, `aborted`, atau HTTP 5xx tanpa kode | jaringan atau pod berganti | "The table is not answering. Retrying." (poll berikutnya mencoba lagi) |
| `unauthenticated` | token kedaluwarsa | "Your sign-in expired. Sign in again." |
| lainnya | | "Something went wrong at the table. Try again." |

Semua kalimat tetap ditampilkan lewat `Notice` dengan kelas `.error` di dalam `.table-view`, karena `e2e-table.mjs:26` membaca `.table-view .error`.

## 6. Spesifikasi Debug Drawer

**Tujuan.** Semua yang dibutuhkan developer untuk memahami match tetap tersedia, tetapi tidak pernah terlihat oleh pemain secara default.

| Aspek | Spesifikasi |
| --- | --- |
| Lokasi | di dalam kartu Arena (`[data-match-phase]`), setelah Action Bar. Tidak ditampilkan sebagai lapisan di atas meja, sehingga tidak pernah menutupi kontrol (lihat jebakan klik di dokumen 04 §2) |
| Default | ter-mount dengan atribut `hidden`. Elemen di dalamnya tetap ada di DOM, sehingga pembacaan `textContent` oleh E2E tetap jalan |
| Membuka | Ctrl+Shift+D (toggle), atau `?debug=1` di URL (terbuka sejak load). Pilihan disimpan di `sessionStorage` dengan try/catch |
| Menutup | Ctrl+Shift+D lagi, tombol "Close debug", atau Escape. Fokus kembali ke elemen yang memicunya |
| Isi | session ID lengkap; referee kind (`table`/`backend`/`server`/`waiting`/`failed`); status dan fase mentah; `phaseDeadline` dalam ms dan sisa detik; `errorCode` + pesan mentah dari `describeError`; hint teknis (#3, #4, #5 di tabel); `TableView` terakhir dalam JSON; antrean Visual Sequencer (beat aktif, panjang antrean) setelah fase F4 |
| Score-row kontrak E2E | "Opponent" dan "Game session" (`bothInSession`), "House rule" dan "Your chips" (`e2e-table.mjs:88,133`). Baris "House rule" dan "Your chips" dipindah ke atribut data di fase F3 (dokumen 04) |
| Keamanan | tidak memuat token, header, atau secret. `TableView` aman ditampilkan karena sudah disaring server: lock lawan tidak ada di dalamnya sebelum reveal |
| Build | tersedia di dev dan produksi (isinya tanpa secret); shortcut tidak diumumkan di UI pemain |
| a11y | `<aside aria-label="Debug">` dengan judul; elemen yang `hidden` tidak dibaca pembaca layar |

Layar Log (Inspector) tidak berubah. Ia tetap tempat untuk token, Lobby frame, identitas, dan pilihan server match. Drawer hanya berisi apa yang terjadi di match saat ini.

## 7. Prinsip copy setelah overhaul

- Setiap fase memakai satu baris instruksi, berupa kata kerja dan objek: "Declare a move", "Lock what you really play", "Call the bluff or let it stand".
- Angka hanya muncul di elemen yang memang menampilkan angka (Chip Stack, Phase Meter, harga di tombol), tidak di dalam kalimat.
- Aturan lengkap ditaruh di inspect "How this hand works" (`<details>` native, bisa dibuka dengan keyboard). Isinya tetap diambil dari `HOUSE_RULE_TEXT` dan `LIARS_TABLE` (`packages/shared/src/liars.ts`), bukan ditulis ulang.
- Tanpa em dash, sentence case, dan tanpa emoji (`ui-design.md` §8).
