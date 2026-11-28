# Audit UX: RPS Arena web client

Tanggal 18 November 2026. Cakupan: route, komponen, dan state management di `apps/client`, plus route backend yang dipanggil UI. Tidak ada kode yang diubah untuk audit ini.

Rujukan `App.tsx`, `api.ts`, `styles.css`, `panels/…`, `ags/…`, dan `match/…` relatif ke `apps/client/src/`. Rujukan lain relatif ke root repo.

## 1. Ringkasan

RPS Arena hanya punya satu layar, dan layar itu melayani dua audiens sekaligus. Pemain ingin bermain suit. Learner ingin mengamati cara kerja AGS. DESIGN.md menyebutnya "setengah game, setengah meja kerja" (`docs/DESIGN.md:7`). Keduanya tampil bersamaan dengan bobot visual yang sama. Saat idle, separuh tombol (6 dari 12) adalah alat belajar atau diagnostik, dan halaman setinggi 4,6 layar di ponsel 375 px.

Lima hal yang paling layak dikerjakan lebih dulu:

1. Teks sign-in menyarankan akun uji, tetapi letaknya di atas tombol yang tidak menerima akun uji di environment ini (UX-03).
2. Undangan party dan duel kedaluwarsa dalam 60 detik, tetapi tampil di dasar panel tanpa pengumuman (UX-07). Alur Private Duel butuh 8 langkah tanpa petunjuk (UX-08).
3. Client membuang pesan error dari referee. Skin yang dicabut membuat setiap move gagal tanpa jalan keluar (UX-09).
4. Area bermain dan area mengamati AGS bercampur tanpa pemisah (UX-01).
5. Dua efek penting hidup di dalam komponen panel: skin yang dikirim bersama move, dan pembuatan profil Basic. Menyembunyikan panel dengan cara di-unmount akan merusak keduanya tanpa error (S-1, S-2). Ini harus beres sebelum tata letak diubah.

Keputusan atas empat pertanyaan terbuka tercatat di bagian 11. Mobile dinyatakan wajib, sehingga UX-02 naik ke Tinggi dan UX-23 naik ke Sedang.

Banyak hal juga sudah baik (bagian 8):

- kontras lolos;
- tidak ada overflow horizontal di 320 px;
- satu tombol utama per layar;
- fokus keyboard terlihat;
- state machine match teruji.

## 2. Metode dan batasan

- **Membaca kode:**
  - client: `App.tsx`, `main.tsx`, tujuh file `panels/`, tiga hook `use*.ts`, `match/`, modul `ags/` yang dipakai UI, `api.ts`, `styles.css`, `theme.ts`, `index.html`, `apps/client/vite.config.ts`;
  - backend: route server dan `apps/server/src/errors.ts`;
  - dokumen: `docs/DESIGN.md`, `docs/study-guide.md`;
  - helper E2E di `scripts/`.
- **Mengukur di Chrome headless** pada dev server, di lebar 1280×800, 375×667, dan 320×568. Posisi `y` dihitung dari atas dokumen.
  - Signed-out: tanpa login.
  - Signed-in: sebagai akun uji 1, fase idle, satu teman. Pengukuran dilakukan setelah panel Friends, Progress, dan Store berstatus `ready`, dengan 0 error console. Setelah itu sign out.
- **Kontras** dicek dengan `contrast-check.py` dari skill antislop-human.
- **Batasan:**
  - Tidak ada uji dengan pengguna nyata.
  - State antre, dalam match, undangan masuk, dan pergantian akun tidak diukur, karena butuh dua akun dan mengubah session AGS. Temuan untuk state itu berasal dari kode dan ditandai "dari kode".
  - Angka diambil dari build dev. Build produksi tidak punya form login dev dan tombol "Simulate connection drop (dev only)".

| Prioritas | Arti |
| --- | --- |
| Tinggi | tugas inti (sign in, bermain, menerima undangan) terhambat, tersesat, atau berakhir di jalan buntu |
| Sedang | tugas melambat, error masih bisa dipulihkan, atau informasi untuk mengambil keputusan tersembunyi |
| Rendah | konsistensi dan polish, tanpa tugas yang gagal |

## 3. Peta route dan layar

### Route client

Client tidak memakai router. `App` menerima `window.location.pathname` sekali (`main.tsx:16`) dan hanya membedakan `/callback`.

| Path | Penangan | Perilaku |
| --- | --- | --- |
| `/` | `App.tsx:25-47` | header dan enam panel; isi tiap panel bergantung pada state auth |
| `/callback` | `App.tsx:17-23`, `ags/auth.ts:151-173` | `?code&state` dihapus dari URL, kode ditukar dengan token, lalu path menjadi `/`; selama proses, shell yang sama dirender |
| path lain | `App.tsx:12-47` | shell yang sama, URL tidak berubah, tidak ada halaman 404 |
| halaman login IAM | AGS, di luar app | dibuka oleh `startLogin` (`ags/auth.ts:124-133`) |

### Route backend

Semua route dipanggil lewat proxy Vite `/api` (`apps/client/vite.config.ts:44`).

| Route | Otorisasi | Dipakai oleh UI |
| --- | --- | --- |
| `GET /health` | publik | tidak; hanya dipakai skrip |
| `GET /me` | token pemain | tombol "Ask the backend who I am" (`api.ts:25`) |
| `POST /matches/:sessionId/moves` | token + anggota game session | tombol rock, paper, scissors (`api.ts:28-29`) |
| `GET /matches/:sessionId` | token + anggota game session | polling tiap 3 detik dan notifikasi `rps_match_resolved` (`match/matchStore.ts:55,91,209`) |

### Fungsi utama setiap panel

| Panel | Fungsi utama | Sumber state | Aksi |
| --- | --- | --- | --- |
| Header | nama produk, status login, tema | auth store, tema di `localStorage` | Dark theme: off/on |
| Match | titik fokus: Quick Match, memilih move, hasil; juga party, Private Duel, dan undangan | match store, Lobby store (koneksi, teman), auth store | Find a Quick Match, Cancel matchmaking, Leave the match, rock/paper/scissors, Create a party, Send party invite, Remove, Start a Private Duel, Leave the party, Accept/Decline |
| Friends and presence | status Lobby, presence sendiri, permintaan teman, daftar teman | Lobby store | menu/queue/match, Simulate connection drop, Send friend request, Accept/Reject |
| Account | sign in (PKCE dan form dev), identitas, diagnostik token, cek `/me`, sign out | auth store + state lokal (profil Basic, hasil `/me`, jam per detik) | Sign in with AccelByte, Sign in (dev only), Refresh token now, Ask the backend who I am, Sign out |
| Progress | wins, matches, rank, top 10, achievement | fetch lokal, dipicu `userId` dan match `resolved` | tidak ada |
| Store | saldo RPSC, skin terpasang, beli dan pasang skin | fetch lokal, dipicu `userId` dan match `resolved` | Buy, Equip/Equipped |
| Lobby log | 100 frame Lobby terbaru dengan field token diredaksi; alat belajar | Lobby store | scroll |

## 4. State management

Ada tiga store modul dengan pola yang sama: variabel modul, `Set` listener, dan fungsi subscribe. Komponen membacanya lewat `useSyncExternalStore` (`useAuth.ts:5`, `useLobby.ts:4`, `useMatch.ts:4`). Transisi match ada di fungsi murni `nextMatchState` yang idempoten dan teruji (`match/matchMachine.ts:25-53`).

Pola ini sederhana dan konsisten. Masalahnya ada di dua tempat: efek yang menempel ke komponen, dan cara error disimpan.

Alur antarmodul:

```text
auth.ts       --onAccessTokenChange-->  lobby.ts       buka/tutup socket, refreshTokenRequest
auth.ts       --subscribeAuth-------->  matchStore.ts  muat ulang dari AGS saat sign in, reset saat sign out
lobby.ts      --onNotification------->  matchStore.ts  refreshFromAgs dan checkProgress
matchStore.ts --setActivity---------->  lobby.ts       presence mengikuti fase match
StorePanel    --rememberEquippedSkin->  commerce.ts    <--equippedSkin-- matchStore.playMove
AccountPanel  --loadOrCreateProfile-->  Basic          (efek di dalam panel)
match resolved ---------------------->  ProgressPanel dan StorePanel, masing-masing dengan timer 3 detik
```

Coupling yang perlu diketahui sebelum mengubah tata letak:

| ID | Coupling | Bukti | Akibat |
| --- | --- | --- | --- |
| S-1 | skin yang dikirim bersama move diisi oleh efek `StorePanel` | `panels/StorePanel.tsx:31`, `ags/commerce.ts:65-71`, `match/matchStore.ts:251` | kalau Store tidak dirender (misalnya tab yang di-unmount), move terkirim tanpa skin dan tanpa error |
| S-2 | profil Basic dibuat oleh efek `AccountPanel` | `panels/AccountPanel.tsx:101-110` | kalau Account tidak dirender, pemain baru tidak mendapat profil Basic |
| S-3 | presence punya dua penulis: fase match dan tombol manual | `match/matchStore.ts:88`, `panels/SocialPanel.tsx:42-47` | lihat UX-16 |
| S-4 | refresh pascamatch memakai dua timer 3 detik di dua komponen | `panels/ProgressPanel.tsx:19,40`, `panels/StorePanel.tsx:39-42` | lihat UX-24 |
| S-5 | sign out me-reset match store tanpa membatalkan ticket dan tanpa keluar dari session | `match/matchStore.ts:223-228`, `ags/auth.ts:182-191` | lihat UX-21 |
| S-6 | satu string error per store, yang hanya dihapus oleh aksi berikutnya | `match/matchStore.ts:95`, `ags/lobby.ts:140,197,331` | lihat UX-11 |
| S-7 | state lokal Progress dan Store tidak di-reset saat user berganti | `panels/ProgressPanel.tsx:26-45`, `panels/StorePanel.tsx:23-36` | lihat UX-25 |

Ada tiga cache modul lain, dan ketiganya tidak menimbulkan masalah UX:

- nama tampilan (`ags/users.ts:4`);
- pemuatan profil yang sedang berjalan (`ags/profile.ts:10`);
- antrean telemetry (`ags/telemetry.ts:14`).

## 5. Temuan UX friction

| ID | Prioritas | Area | Temuan |
| --- | --- | --- | --- |
| UX-01 | Tinggi | Struktur | area bermain dan area mengamati AGS bercampur di satu layar |
| UX-03 | Tinggi | Sign in | teks menyarankan akun uji di atas tombol yang tidak menerima akun uji |
| UX-07 | Tinggi | Match | undangan mudah terlewat padahal kedaluwarsa dalam 60 detik |
| UX-08 | Tinggi | Match | Private Duel butuh 8 langkah tanpa petunjuk |
| UX-09 | Tinggi | Match | pesan referee dibuang; skin yang dicabut menjadi jalan buntu |
| UX-02 | Tinggi | Sign in | tombol sign-in tidak ada di panel fokus; di 320 px berada di bawah lipatan |
| UX-04 | Sedang | Struktur | layout menyimpang dari DESIGN.md |
| UX-05 | Sedang | Sign in | reload berarti sign out, tanpa penjelasan |
| UX-10 | Sedang | Match | lawan yang sudah keluar tampil sebagai "waiting" |
| UX-11 | Sedang | Semua panel | error menempel terlalu lama dan tampil di tempat yang salah |
| UX-12 | Sedang | Match | status match justru berbobot paling ringan |
| UX-13 | Sedang | Match | hasil match tanpa konsekuensi yang terlihat |
| UX-16 | Sedang | Friends | tombol activity manual melawan presence otomatis |
| UX-17 | Sedang | Friends | tambah teman wajib memakai ID 32 hex dari layar akun lain |
| UX-21 | Sedang | Account | Sign out terselip di antara diagnostik dan tidak membereskan antrean |
| UX-24 | Sedang | Progress, Store | refresh pascamatch hanya sekali, tanpa indikator |
| UX-25 | Sedang | Progress, Store | data akun sebelumnya tampil setelah ganti akun |
| UX-27 | Sedang | Store | cara kerja ekonomi (hadiah dan harga) tidak dijelaskan |
| UX-30 | Sedang | Aksesibilitas | fokus keyboard hilang saat fase berubah |
| UX-23 | Sedang | Header | nama tampil dua kali; header 147 px di ponsel |
| UX-06 | Rendah | Route | path tidak ditangani; pesan saling bertentangan saat `/callback` |
| UX-14 | Rendah | Match | tombol move sama bobotnya dengan tombol administratif |
| UX-15 | Rendah | Copy | jargon AGS muncul di area pemain |
| UX-18 | Rendah | Kepadatan | empat kalimat state kosong selalu tampil |
| UX-19 | Rendah | Struktur | status Lobby hanya tampil di Friends |
| UX-20 | Rendah | Friends | teks presence mentah |
| UX-22 | Rendah | Account | jam token berdetak di panel sekunder |
| UX-26 | Rendah | Progress | achievement tampil sebagai kode mentah |
| UX-28 | Rendah | Store, Header | label toggle berubah bersama state-nya |
| UX-29 | Rendah | Lobby log | log selalu tampil dan isinya bergeser saat dibaca |

### Prioritas tinggi

#### UX-01 · Area bermain dan area mengamati AGS bercampur di satu layar

`App` merender enam panel sekaligus tanpa pengelompokan (`App.tsx:34-45`). Hasil pengukuran saat idle di 1280 px: 12 tombol, 14 baris skor, 9 subjudul, dan 7 kalimat status.

Menurut klasifikasi saya, separuhnya adalah alat belajar atau diagnostik:

- 6 dari 12 tombol: menu, queue, match, Simulate connection drop, Refresh token now, Ask the backend who I am;
- 6 dari 14 baris skor: Lobby, My activity, Token expires in, Token refreshes, Basic profile, Backend /me.

Tinggi halaman 1677 px di 1280, 3045 px di 375 (4,6 layar), dan 3235 px di 320 (5,7 layar).

- Dampak: "Find a Quick Match" bersaing dengan 11 tombol lain. Hasil dari bermain (koin, rank) letaknya jauh dari tempat bermain. Di 375 px, Progress mulai di y=1852 dan Store di y=2306.
- Saran: pisahkan area Play dan area Inspector. Inspector tetap memuat semua alat belajar (diagnostik token, `/me`, simulator presence, connection drop, Lobby log) karena study guide memakainya (`docs/study-guide.md:96-97`). Bedanya, Inspector dipisah secara visual dan bisa dilipat, dan ikut ke build produksi (keputusan 1). Selesaikan S-1 dan S-2 lebih dulu agar menyembunyikan panel tidak merusak gameplay.
- Jaga: semua kontrak E2E di bagian 9.

#### UX-03 · Teks menyarankan akun uji di atas tombol yang tidak menerima akun uji

`AccountPanel` menulis "Sign in with one of the test accounts to get a player token." tepat di atas tombol "Sign in with AccelByte" (`panels/AccountPanel.tsx:38`). Di environment ini, tombol itu membuka login akun AccelByte (`foundations`). Akun uji namespace game tidak bisa dipakai di sana (`docs/progress.md:36`). Akun uji hanya bisa masuk lewat form dev di bawahnya.

- Dampak: langkah pertama di aplikasi mengarah ke halaman login yang menolak kredensial yang baru saja disarankan.
- Saran: tulis satu kalimat untuk setiap jalur. Tombol PKCE untuk akun AccelByte milik sendiri, form dev untuk akun uji.
- Jaga: teks tombol "Sign in with AccelByte" (`App.test.tsx:13`, `scripts/e2e-login.mjs:43,47`) dan "Sign in (dev only)" (`scripts/lib/e2e.mjs:26,29`).

#### UX-07 · Undangan party dan duel mudah terlewat

Undangan tampil sebagai dua subjudul di dasar panel Match (`panels/MatchPanel.tsx:89-90`). Tidak ada live region, penanda di header, atau sisa waktu. Template session memberi batas undangan 60 detik (`scripts/ags-setup.mjs:70`).

Hasil pengukuran posisi subjudul "Duel invites": y=500 di 1280, y=618 di 375, dan y=642 di 320. Di 320 px subjudul itu sudah di bawah lipatan, padahal baris undangan muncul di bawahnya lagi.

- Dampak: undangan kedaluwarsa sebelum terlihat. Menerima undangan yang sudah basi berakhir dengan error HTTP dari layanan Session.
- Saran: undangan yang masuk tampil di atas area fokus, diumumkan (`role="status"`), diberi hitung mundur, dan hilang saat kedaluwarsa.
- Jaga: `[data-session-id] button` dengan teks "Accept" (`scripts/e2e-duel.mjs:20,51,62`).

#### UX-08 · Private Duel butuh 8 langkah tanpa petunjuk

Dua akun yang belum berteman perlu delapan langkah:

1. B menyalin User ID dari panel Account.
2. A mengirim friend request.
3. B menerimanya.
4. A membuat party.
5. A memilih B dan mengirim undangan party.
6. B menerimanya.
7. A menekan "Start a Private Duel".
8. B menerima undangan duel.

Kalau sudah berteman, tetap butuh lima langkah. Langkah-langkah itu tersebar di tiga panel: Account, Friends and presence, dan Match. Dua masalah tambahan:

- "Start a Private Duel" tetap aktif walau party hanya berisi leader (`panels/MatchPanel.tsx:205`). Tombol itu baru gagal setelah diklik, dengan pesan "a Private Duel needs exactly one other player in your party" (`match/matchStore.ts:316`).
- Anggota yang bukan leader hanya melihat daftar anggota dan tombol "Leave the party". Tidak ada kalimat yang menjelaskan bahwa leader-lah yang memulai duel.

Saran:

- Nonaktifkan tombol dan tampilkan alasannya.
- Tampilkan langkah berikutnya sesuai peran.
- Tambahkan tombol tantang langsung di baris teman (keputusan 4). Tombol itu membuat game session `rps-duel` dan mengundang teman tersebut, memakai `createPrivateDuel` yang sudah ada (`ags/session.ts:69-74`). Dari nol, alurnya turun dari 8 langkah menjadi 5 (salin ID, kirim permintaan, terima, tantang, terima undangan). Kalau sudah berteman, cukup 2 langkah.
- Alur party tetap ada, karena merupakan materi Phase 3 dan diuji oleh `scripts/e2e-duel.mjs`. Keputusan ini dicatat sebagai ADR baru saat diimplementasikan.

Jaga: "Create a party", "Send party invite", "Start a Private Duel", dan "Leave the party" (`scripts/e2e-duel.mjs:36-72`), serta status anggota yang memuat kata "joined" (`scripts/e2e-duel.mjs:54`).

#### UX-09 · Pesan referee dibuang; skin yang dicabut menjadi jalan buntu

Backend menjawab setiap penolakan dengan `{ error, message }` yang bisa dibaca manusia, misalnya "You do not own that skin." atau "You already chose a move for this match." (`apps/server/src/errors.ts:17`, `apps/server/src/services/economy.ts:20`, `apps/server/src/services/match.ts:93-94`).

Client tidak membaca body itu. `BackendError` hanya menyimpan status dan path (`api.ts:21`), lalu `describeError` menambahkan titik lagi (`ags/errors.ts:27`). Dari kode, yang tampil di layar adalah: "Sending your move failed: POST /matches/<sessionId>/moves failed with HTTP 403.." Kata "failed" muncul dua kali, path tampil mentah, dan kalimatnya diakhiri titik ganda.

Petunjuk backend saat permission AGS kurang juga hilang. Backend mengirim "The backend lacks an AGS permission; see docs/admin-portal-checklist.md." (`apps/server/src/errors.ts:24`), tetapi polling hanya menampilkan "The referee answered HTTP 502." (`match/matchStore.ts:157`).

- Dampak: kalau entitlement skin dicabut sementara skin masih terpasang, setiap move ditolak 403. Pemain tidak diberi tahu bahwa melepas skin adalah jalan keluarnya. Padahal DESIGN.md mewajibkan setiap error menyebut langkah berikutnya (`docs/DESIGN.md:53`).
- Saran: `api.ts` membaca `error` dan `message`, lalu UI memetakan kode error ke langkah berikutnya. Contohnya, `skin_not_owned` diarahkan ke Store, sedangkan `move_already_submitted` diperlakukan sebagai sinkronisasi state, bukan error.
- Jaga: `[data-match-phase] .error` yang dibaca di `scripts/lib/e2e.mjs:76`.

#### UX-02 · Tombol sign-in tidak ada di panel fokus

Saat signed-out, panel Match (titik fokus) dan panel Friends sama-sama berisi kalimat "Sign in…" tanpa tombol (`panels/MatchPanel.tsx:35-42`, `panels/SocialPanel.tsx:25-32`). Tombolnya ada di panel Account (`panels/AccountPanel.tsx:40-52`).

Hasil pengukuran posisi tombol:

- 1280: y=219 sampai 263, di kolom kanan;
- 375×667: y=569 sampai 613;
- 320×568: y=593 sampai 637, di bawah lipatan.

Form dev setinggi 344 px (y=283 sampai 627 di 1280) ikut tampil di build dev.

Temuan ini naik dari Sedang ke Tinggi karena mobile wajib (keputusan 2). Di ponsel kecil, tugas pertama di aplikasi tidak terlihat tanpa scroll.

- Saran: buat layar signed-out yang berpusat pada sign in. Panel lain diringkas atau disembunyikan sampai pemain login. Mengikuti urutan DESIGN.md (UX-04) juga menaikkan panel Account ke posisi kedua; posisi barunya perlu diukur ulang.

### Prioritas sedang

#### UX-04 · Layout menyimpang dari DESIGN.md

DESIGN.md menaruh Account, Social, Progress, dan Store di kolom kanan, dengan urutan mobile "Match lalu Account lalu panel lain" (`docs/DESIGN.md:41-42`). Kode menaruh Social di bawah Match, di kolom kiri (`App.tsx:35-38`). Hasil pengukuran di 375 px saat signed-in: Match di y=163, Friends di y=720, Account di y=1381.

- Dampak: di ponsel, User ID (dibutuhkan untuk menambah teman) dan tombol Sign out berada lebih dari dua layar ke bawah.
- Saran: ikuti DESIGN.md (keputusan 3). Pindahkan Social ke kolom kanan setelah Account, sehingga urutan mobile menjadi Match, Account, Friends, Progress, Store. Perubahannya kecil (`App.tsx:35-43`) dan tidak menyentuh selector E2E, jadi bisa masuk batch 1.

#### UX-05 · Reload berarti sign out, tanpa penjelasan

Token hanya disimpan di memori (`ags/auth.ts:12`). Ini keputusan keamanan Phase 1 yang benar. Akibatnya, setiap reload atau tab baru kembali ke layar signed-out, dan form dev meminta kredensial diketik ulang. UI tidak menyebutkan hal ini. Duel yang belum selesai memang dipulihkan setelah login lagi (`match/matchStore.ts:124-140,197`).

- Saran: tetap simpan token di memori. Tambahkan satu kalimat di dekat tombol sign in bahwa reload akan mengeluarkan pemain.

#### UX-10 · Lawan yang sudah keluar tampil sebagai "waiting for the other player"

Baris Opponent hanya mencari anggota yang statusnya aktif (`panels/MatchPanel.tsx:47,55`). Akibatnya, lawan yang belum bergabung dan lawan yang sudah keluar sama-sama tampil sebagai "waiting for the other player".

Dari kode: kalau pemain sudah memilih move, statusnya tertahan di "Waiting for your opponent to choose.", sementara polling 3 detik terus berjalan.

- Saran: bedakan lawan yang diundang tetapi belum bergabung dari lawan yang sudah keluar, lalu tawarkan "Leave the match". Nama status anggota yang keluar perlu diverifikasi dulu (`// VERIFY:`, `ags/session.ts:20-22`).
- Jaga: baris "Opponent" yang dibaca di `scripts/lib/e2e.mjs:101-104`.

#### UX-11 · Error menempel terlalu lama dan tampil di tempat yang salah

- Error match hanya dihapus saat aksi berikutnya dimulai (`match/matchStore.ts:95`). Error dari polling (`match/matchStore.ts:157,184`) tidak dihapus oleh polling berikutnya yang berhasil. Gangguan jaringan sesaat saat antre tetap tampil walau match sudah berjalan normal.
- Error Lobby memakai satu slot untuk hal yang tidak berhubungan: status, sinkronisasi teman, token Lobby, dan validasi ID teman (`ags/lobby.ts:192-200,325`). Slot itu tampil di bawah tombol activity, di atas form tambah teman (`panels/SocialPanel.tsx:54-58`). Pesannya tidak terhubung ke input karena tidak ada `aria-describedby` atau `aria-invalid` (`panels/SocialPanel.tsx:71-79`).
- Saran: simpan error per aksi dan hapus saat aksi yang sama berhasil. Tampilkan pesan validasi di bawah input-nya dan hubungkan lewat `aria-describedby`.

#### UX-12 · Status match justru berbobot paling ringan

Status match ("looking for an opponent (0:12)", "opponent found, joining the session…", "in a duel") ditulis sebagai nilai baris skor: monospace 0,875 rem dan rata kanan (`panels/MatchPanel.tsx:53`, `styles.css:179-186`). Bobotnya sama dengan baris "Token refreshes".

Perubahan fase juga tidak diumumkan ke pembaca layar. Yang punya `role="status"` hanya pesan move dan verdict (`panels/MatchPanel.tsx:100,127`).

- Saran: tampilkan status fase sebagai judul di area fokus dan umumkan setiap kali berubah. Hitung mundur antrean tidak perlu diumumkan tiap detik.
- Jaga: baris "Status" yang dibaca di `scripts/lib/e2e.mjs:84`.

#### UX-13 · Hasil match tanpa konsekuensi yang terlihat

Verdict menampilkan "You win", "You lose", atau "Draw", ditambah kedua move (`panels/MatchPanel.tsx:122-136`). Koin dan wins berubah tanpa pemberitahuan sekitar 3 detik kemudian, di panel lain (`panels/ProgressPanel.tsx:19,40`, `panels/StorePanel.tsx:39-42`). Hasil pengukuran di 1280: Store mulai di y=946, di bawah lipatan 800 px, sementara verdict ada di kiri atas.

Besar hadiah (`RPS_WIN_REWARD = 10`, `packages/shared/src/rules.ts:4`) sudah bisa diimpor client, tetapi tidak dipakai UI. Setelah Private Duel juga tidak ada rematch. Yang ditawarkan hanya "Find a Quick Match" dan "Leave the match" (`panels/MatchPanel.tsx:66-80`).

- Saran: tampilkan perubahan koin dan wins di dekat verdict, dan sediakan "Play again" untuk mode yang sama.
- Jaga: teks verdict "You win", "You lose", "Draw" dan class `.verdict` (`scripts/lib/e2e.mjs:108,120`).

#### UX-16 · Tombol activity manual melawan presence otomatis

Setiap transisi match menulis presence (`match/matchStore.ts:88`). Tombol menu, queue, dan match memanggil fungsi yang sama secara manual (`panels/SocialPanel.tsx:42-47`). Akibatnya, teman bisa melihat status "queue" dari pemain yang tidak sedang antre, sampai transisi berikutnya menimpanya. Baris "My activity" hanya mengulang tombol yang sedang ditekan (`panels/SocialPanel.tsx:40`). Tombol ini adalah alat belajar Phase 2 (`docs/study-guide.md:96`).

- Saran: pindahkan tombol ini ke Inspector sebagai simulator presence dengan label yang jelas, dan hapus baris "My activity".
- Jaga: `.segmented button` dengan teks "queue" dan "menu" (`scripts/e2e-social.mjs:57`).

#### UX-17 · Tambah teman wajib memakai ID 32 hex dari layar akun lain

Satu-satunya cara menambah teman adalah mengetik user ID sepanjang 32 karakter hex (`panels/SocialPanel.tsx:70-79`). Petunjuk dan pesan error menyuruh pemain menyalin ID dari panel Account akun lain (`panels/SocialPanel.tsx:120`, `ags/lobby.ts:325`). Masalahnya, baris User ID tidak punya tombol salin (`panels/AccountPanel.tsx:131`), dan di 375 px panel Account baru mulai di y=1381.

- Saran: tambahkan tombol salin di samping User ID. Pencarian berdasarkan display name butuh endpoint IAM yang belum diverifikasi (`// VERIFY:`).
- Jaga: `#friend-id` dan tombol "Send friend request" (`scripts/e2e-social.mjs:46-47`).

#### UX-21 · Sign out terselip di antara diagnostik dan tidak membereskan antrean

Tombol "Sign out" sejajar dan sama bobotnya dengan "Refresh token now" dan "Ask the backend who I am" (`panels/AccountPanel.tsx:147-157`). Di 375 px, tombol itu ada di panel Account, antara y=1381 dan 1828.

Sign out me-revoke token lalu me-reset match store (`ags/auth.ts:182-191`, `match/matchStore.ts:223-228`). Prosesnya tidak membatalkan ticket dan tidak keluar dari game session. Pembatalan ticket saat tab ditutup hanya ada di `beforeunload` (`match/matchStore.ts:231-236`).

- Dampak (dari kode): ticket tetap ada di pool sampai kedaluwarsa, sehingga pemain lain bisa dipasangkan ke session yang sudah ditinggalkan.
- Saran: pisahkan Sign out dari tombol diagnostik. Sebelum revoke, batalkan ticket dan keluar dari session, karena kedua langkah itu butuh token yang masih berlaku.
- Jaga: teks "Sign out" dan "Signed out" (`scripts/lib/e2e.mjs:35-36`).

#### UX-24 · Refresh pascamatch hanya sekali, tanpa indikator

Progress dan Store memuat ulang data satu kali, 3 detik setelah match selesai (`panels/ProgressPanel.tsx:40`, `panels/StorePanel.tsx:40`). Selama memuat, panel tetap menampilkan angka lama tanpa tanda apa pun, dan tidak ada tombol refresh. Kalau AGS lebih lambat dari 3 detik, angka lama bertahan sampai match berikutnya atau sampai reload, padahal reload berarti sign out (UX-05).

- Saran: tampilkan state "updating", ulangi pemuatan beberapa kali sampai nilainya berubah, dan sediakan refresh manual. Satukan pemicunya (D-10).

#### UX-25 · Data akun sebelumnya tampil setelah ganti akun

Kalau akun lain masuk di tab yang sama, Progress dan Store masih menyimpan state `ready` milik akun sebelumnya sampai fetch baru selesai (`panels/ProgressPanel.tsx:26-45`, `panels/StorePanel.tsx:23-36`). Dari kode: akun B sempat melihat koin, rank, dan achievement akun A. Penanda "(you)" pun dihitung dengan ID milik B.

- Saran: reset state ke `loading` setiap kali `userId` berubah (S-7).

#### UX-27 · Cara kerja ekonomi tidak dijelaskan

Tidak ada teks yang menyebut bahwa kemenangan memberi RPSC. Tombol "Not enough coins" (`panels/StorePanel.tsx:128`) tidak menyebut berapa koin yang kurang. Skin yang dibeli juga tidak tergambar di mana pun (`docs/progress.md:55`), sehingga pembelian hanya mengubah satu baris teks.

- Saran: tampilkan "Win a match: +10 RPSC" (dari `RPS_WIN_REWARD`), sebut kekurangan koin di tombol, dan tampilkan skin terpasang di kartu verdict.
- Jaga: `[data-sku] button` dengan teks "Buy" dan "Equip" (`scripts/e2e-store.mjs:56,66`).

#### UX-30 · Fokus keyboard hilang saat fase berubah

Tombol aksi match berada di slot kondisional yang terpisah (`panels/MatchPanel.tsx:66-80`). Menekan "Find a Quick Match" dengan keyboard memindahkan fase ke `queueing`, tombol itu dilepas dari DOM, dan fokus jatuh ke `<body>`. Pola yang sama terjadi pada "Create a party" (`panels/MatchPanel.tsx:147-151`) dan tombol Accept di baris undangan.

Ini inferensi dari kode. Cek live butuh memulai matchmaking.

- Saran: pakai satu slot aksi yang stabil, atau pindahkan fokus ke judul status yang baru (R-32).

#### UX-23 · Nama tampil dua kali; header memakan 22% layar ponsel

Header "Signed in as …" mengulang baris Display name di panel Account, dan menampilkan user ID 32 hex sebelum nama termuat (`App.tsx:50-56`). Label tema yang panjang ("Dark theme: off", `App.tsx:68-70`) ikut membuat isi header pindah baris. Hasil pengukuran di 375 px: header signed-in setinggi 147 px (22% layar), naik dari 111 px saat signed-out. Di 320×568, porsinya 26%.

Temuan ini naik dari Rendah ke Sedang karena mobile wajib (keputusan 2).

- Saran: tampilkan identitas di satu tempat saja dengan fallback ID pendek, dan pendekkan label tema (sekaligus menyelesaikan UX-28).
- Jaga: "Signed in as" dan "Signed out" (`scripts/lib/e2e.mjs:30,36`), serta "Dark theme: off/on" (`scripts/e2e-login.mjs:99-100`).

### Prioritas rendah

| ID | Temuan | Bukti | Saran |
| --- | --- | --- | --- |
| UX-06 | Path apa pun merender app penuh tanpa 404. Saat `/callback`, header menulis "Signing in…" sementara Match, Friends, Progress, dan Store tetap menyuruh sign in. | `App.tsx:12-23,54`, `panels/MatchPanel.tsx:39` | tampilkan satu state "Signing in…" selama callback; arahkan path yang tidak dikenal ke `/` |
| UX-14 | Tombol move memakai gaya tombol sekunder biasa, sama dengan "Create a party". | `styles.css:309-312`, `panels/MatchPanel.tsx:110` | saat `in_session`, jadikan tombol move kontrol terbesar di area fokus; label teks tetap, tanpa ikon dekoratif (R-04) |
| UX-15 | Jargon AGS muncul di area pemain: "the 1v1 ruleset has one seat per team". Error Progress dan Store menyebut "Phase 5/6 Admin Portal setup". | `panels/MatchPanel.tsx:145`, `panels/ProgressPanel.tsx:66`, `panels/StorePanel.tsx:76` | taruh copy untuk pemain di area Play, dan petunjuk untuk developer di Inspector |
| UX-18 | Empat kalimat state kosong selalu tampil saat idle: "No party invites.", "No duel invites.", "No pending requests.", "None waiting for an answer." | `panels/MatchPanel.tsx:89-90`, `panels/SocialPanel.tsx:86-101` | ganti dengan satu baris ringkas bila semuanya kosong; state kosong tetap ada (R-27) |
| UX-19 | Status koneksi Lobby hanya tampil di Friends, padahal koneksi itu yang menentukan apakah Quick Match bisa dipakai. | `panels/SocialPanel.tsx:39`, `panels/MatchPanel.tsx:63,67` | tampilkan indikator koneksi di header |
| UX-20 | Presence tampil mentah, misalnya "online · menu" dan "presence unknown". | `panels/SocialPanel.tsx:155-158` | pakai frasa yang mudah dibaca; kata "queue" dan "menu" tetap dipertahankan karena dibaca E2E (`scripts/e2e-social.mjs:56-59`) |
| UX-22 | Saat idle, satu-satunya angka yang berubah tiap detik adalah "Token expires in" di panel Account, kanan atas. Angka itu menarik mata dari panel fokus. | `panels/AccountPanel.tsx:96,132` | pindahkan ke Inspector |
| UX-26 | Achievement tampil sebagai kode (`first-win`) dan "in progress (1)" tanpa target. Baris rank mengulang jumlah wins. | `panels/ProgressPanel.tsx:76,101-102` | tampilkan nama dan target dari definisi achievement AGS, misalnya "1 of 10" (`// VERIFY:` method SDK) |
| UX-28 | Label toggle berubah bersama `aria-pressed` ("Dark theme: off/on", "Equip/Equipped"), padahal pola toggle WAI-ARIA APG mensyaratkan label tetap. "Equipped skin" menampilkan SKU, sedangkan baris item menampilkan nama. | `App.tsx:68-70`, `panels/StorePanel.tsx:83,123,131-133` | pakai label tetap dan tampilkan nama item; ubah `scripts/e2e-login.mjs:99-100` dan `scripts/e2e-store.mjs:66` di commit yang sama |
| UX-29 | Lobby log selalu tampil selebar halaman. Entri terbaru masuk di atas, sehingga isinya bergeser saat dibaca. Tidak ada jeda atau filter, dan log terbawa ke akun berikutnya. | `panels/LogPanel.tsx:6,14`, `ags/lobby.ts:135` | pindahkan ke Inspector, tambahkan jeda dan pemisah saat sign in; log tetap dipertahankan sebagai alat belajar (`docs/study-guide.md:97,135,147`) |

## 6. Kepadatan informasi

Diukur saat signed-in sebagai akun uji 1, fase idle, dengan satu teman.

| Bagian | Tombol | Baris skor | Subjudul | Kalimat status | Tinggi di 1280 | Tinggi di 375 |
| --- | --- | --- | --- | --- | --- | --- |
| Header | 1 | 0 | 0 | 1 | 69 px | 147 px |
| Match | 2 | 1 | 3 | 3 | 485 px | 533 px |
| Friends and presence | 5 | 2 | 3 | 2 | 519 px | 645 px |
| Account | 3 | 6 | 0 | 0 | 375 px | 447 px |
| Progress | 0 | 3 | 2 | 0 | 430 px | 430 px |
| Store | 1 | 2 | 1 | 0 | 248 px | 248 px |
| Lobby log | 0 | 0 | 0 | 1 | 435 px | 459 px |
| Seluruh halaman | 12 | 14 | 9 | 7 | 1677 px | 3045 px |

Posisi elemen penting:

| Elemen | 1280×800 | 375×667 | 320×568 |
| --- | --- | --- | --- |
| tombol Find a Quick Match | y=206 | y=276 | y=276 |
| subjudul Duel invites | y=500 | y=618 | y=642 |
| panel Friends and presence | y=602 | y=720 | y=744 |
| panel Account (User ID, Sign out) | y=93, kolom kanan | y=1381 | y=1482 |
| panel Progress | y=492 | y=1852 | y=1994 |
| panel Store | y=946 | y=2306 | y=2448 |
| panel Lobby log | y=1218 | y=2570 | y=2760 |

Login menambah tinggi halaman. Saat signed-out, halaman setinggi 1065 px di 1280 dan 1471 px di 375. Setelah login, bertambah 612 px di desktop dan 1574 px di 375 px. Tidak ada overflow horizontal di ketiga lebar.

## 7. Komponen dan logika duplikat

| ID | Pola | Lokasi | Usulan unit bersama |
| --- | --- | --- | --- |
| D-01 | kerangka panel: `section.panel`, `h2`, `aria-labelledby` (9 tempat) | `panels/MatchPanel.tsx:37,50`, `panels/SocialPanel.tsx:27,36`, `panels/AccountPanel.tsx:15`, `panels/ProgressPanel.tsx:48`, `panels/StorePanel.tsx:59,67`, `panels/LogPanel.tsx:6` | komponen `Panel` (judul, id, varian fokus, atribut `data-*`) |
| D-02 | guard signed-out dengan kalimat ajakan sendiri-sendiri (empat panel, ditambah cabang di Account) | `panels/MatchPanel.tsx:35-42`, `panels/SocialPanel.tsx:25-32`, `panels/ProgressPanel.tsx:50`, `panels/StorePanel.tsx:57-64`, `panels/AccountPanel.tsx:17` | satu layar signed-out (UX-02), atau prop `requiresSignIn` di `Panel` |
| D-03 | daftar berjudul dengan state kosong dan aksi per baris (7 varian); `PeopleList` dan `InviteList` hampir identik | `panels/SocialPanel.tsx:133-151`, `panels/MatchPanel.tsx:217-256`, `panels/MatchPanel.tsx:161-178`, `panels/SocialPanel.tsx:111-131`, `panels/ProgressPanel.tsx:79-106`, `panels/StorePanel.tsx:110-139` | komponen `RowList` (judul, teks kosong, item, nama, meta, aksi) |
| D-04 | paragraf error `p.error[role=alert]` (8 tempat) | `panels/AccountPanel.tsx:34,138,143`, `panels/MatchPanel.tsx:59`, `panels/SocialPanel.tsx:55`, `panels/ProgressPanel.tsx:65`, `panels/StorePanel.tsx:75,86` | komponen `ErrorText` dengan slot untuk langkah berikutnya (UX-09) |
| D-05 | baris status `p.status-line[role=status]` (5 tempat) | `panels/AccountPanel.tsx:26`, `panels/SocialPanel.tsx:114`, `panels/ProgressPanel.tsx:58`, `panels/StorePanel.tsx:70`, `panels/MatchPanel.tsx:100` | komponen `StatusText` |
| D-06 | hook `useNow` ditulis dua kali dengan signature berbeda | `panels/AccountPanel.tsx:162-169`, `panels/MatchPanel.tsx:275-283` | satu `useNow(intervalMs \| null)` di `src/` |
| D-07 | format menit:detik ditulis dua kali | `panels/AccountPanel.tsx:171-174`, `panels/MatchPanel.tsx:263-264` | satu fungsi `formatDuration` |
| D-08 | fallback nama pemain dengan empat cara; `shortId` hanya ada di Match | `panels/MatchPanel.tsx:26-27`, `panels/SocialPanel.tsx:153`, `panels/ProgressPanel.tsx:86`, `App.tsx:53` | satu `playerLabel(userId)` di `ags/users.ts`, dengan fallback ID pendek |
| D-09 | tipe union `Load` ditulis tiga kali | `panels/AccountPanel.tsx:10`, `panels/ProgressPanel.tsx:16`, `panels/StorePanel.tsx:16` | satu tipe `Load<T>` bersama |
| D-10 | refresh pascamatch dengan timer 3 detik di dua komponen | `panels/ProgressPanel.tsx:19,40`, `panels/StorePanel.tsx:39-42` | satu pemicu di store, atau satu hook bersama (UX-24) |
| D-11 | pembungkus busy, try/catch, dan `describeError` (`run`, `guard`, `act`) | `match/matchStore.ts:94-103`, `ags/lobby.ts:192-200`, `panels/StorePanel.tsx:44-55` | satu helper aksi dengan error per aksi (UX-11) |
| D-12 | boilerplate store (state, listener, subscribe) | `ags/auth.ts:26-52`, `ags/lobby.ts:76-89`, `match/matchStore.ts:57-75` | `createStore<T>()` kecil; prioritas rendah karena polanya sudah konsisten |
| D-13 | tiga konvensi toggle dengan `aria-pressed` | `App.tsx:58-72`, `panels/SocialPanel.tsx:42-47`, `panels/StorePanel.tsx:131-133` | satu komponen `ToggleButton` dengan label tetap (UX-28) |

Catatan kecil:

- Class `.muted` tidak dipakai di mana pun (`styles.css:237-239`).
- Class `.people` dipakai untuk daftar yang isinya bukan orang (`panels/ProgressPanel.tsx:82,98`, `panels/StorePanel.tsx:121`).
- `ScoreRow` diimpor dengan alias `Row` di satu file (`panels/AccountPanel.tsx:8`).

## 8. Yang sudah baik dan perlu dipertahankan

- Hanya ada satu tombol utama per layar, sesuai DESIGN.md (`docs/DESIGN.md:48`). Hasil pengukuran: tepat satu `.btn-primary` di ketiga lebar.
- Tidak ada overflow horizontal di 1280, 375, dan 320 (hasil pengukuran). Tombol, input, dan select setinggi minimal 44 px (`styles.css:195-204,279-287,331-339`).
- Fokus keyboard terlihat lewat `outline: 3px solid var(--ink)` (`styles.css:80-83`). Kursor pointer dan not-allowed diatur di base layer (`styles.css:63-78`).
- Kontras lolos di semua pasangan yang dicek:
  - pasangan warna di DESIGN.md sudah diverifikasi sejak awal;
  - placeholder di atas `--paper`: 6,36:1 (terang) dan 7,68:1 (gelap);
  - border kontrol: 4,11:1 sampai 5,00:1 (syarat non-teks 3:1);
  - teks pada toggle yang ditekan: 16,54:1 dan 14,10:1.
- Error ditampilkan sebagai teks dengan `role="alert"`, bukan hanya warna (`styles.css:246-250`). Panel Friends, Progress, dan Store punya state kosong, memuat, dan error.
- State machine match berupa fungsi murni, idempoten, dan teruji (`match/matchMachine.ts:23-53`, `match/matchMachine.test.ts`).
- Token hanya disimpan di memori, dan Lobby log meredaksi field token (`ags/lobbyProtocol.ts:46-60`).
- Duel yang belum selesai dipulihkan setelah login ulang (`match/matchStore.ts:124-140`).
- Motif baris skor (`panels/ScoreRow.tsx`) dipakai konsisten dan menjadi identitas visual RPS Arena.
- Console bersih saat signed-in: 0 masalah di luar daftar 404 yang memang diharapkan (hasil pengukuran).

## 9. Kontrak E2E yang harus dijaga

Skrip E2E mengklik elemen pertama yang teksnya memuat string tertentu (`scripts/lib/cdp.mjs:160-171`). Karena itu, setiap perubahan teks atau struktur berikut harus dilakukan bersama perubahan skripnya, dalam commit yang sama.

| Teks yang diklik atau ditunggu | Dipakai di |
| --- | --- |
| "Sign in with AccelByte" | `App.test.tsx:13`, `scripts/e2e-login.mjs:43,47` |
| "Sign in (dev only)", "Signed in as", "Sign out", "Signed out" | `scripts/lib/e2e.mjs:26-36` |
| "Ask the backend who I am", "Refresh token now" | `scripts/e2e-login.mjs:83,93`, `scripts/e2e-social.mjs:70` |
| "Dark theme: off", "Dark theme: on" | `scripts/e2e-login.mjs:99-100` |
| "Find a Quick Match", "Cancel matchmaking" | `scripts/e2e-match.mjs:37,48` |
| "Leave the match" | `scripts/lib/e2e.mjs:137` |
| "Create a party", "Send party invite", "Start a Private Duel", "Leave the party", "Accept" | `scripts/e2e-duel.mjs:36-62` |
| "Send friend request", "Accept", "Simulate connection drop (dev only)" | `scripts/e2e-social.mjs:47,50,81` |
| "Buy", "Equip" | `scripts/e2e-store.mjs:56,66` |
| "Your opponent has chosen", "You win", "You lose", "Draw" | `scripts/lib/e2e.mjs:108,115` |
| kata "queue" dan "menu" di tombol activity dan di `.presence` teman | `scripts/e2e-social.mjs:56-59` |
| status anggota party yang memuat kata "joined" | `scripts/e2e-duel.mjs:54` |

Selector dan atribut yang dibaca skrip:

- **Baris skor `.score-row`**, dengan label `dt`: "User ID", "Display name", "Basic profile", "Backend /me", "Token refreshes", "Lobby", "Status", "Game session", "Opponent" (`scripts/lib/e2e.mjs:6,31,77,84,98-104`, `scripts/e2e-login.mjs:73-94`).
- **Atribut data:** `[data-match-phase]`, `[data-session-id]`, `[data-user-id]`, `[data-friends-state]`, `[data-store-state]`, `[data-sku]`.
- **Class:** `.move-button`, `.verdict`, `.presence`, `.row-actions`, `.segmented button`, `.log li`.
- **ID:** `#dev-username`, `#dev-password`, `#friend-id`.

Satu jebakan khusus: uji kebocoran move (`scripts/lib/e2e.mjs:116`) mencari move milik A di dalam `[data-match-phase] .status-line`. Kalau perombakan memindahkan pesan move keluar dari `.status-line` atau keluar dari wadah `[data-match-phase]`, uji itu akan selalu lulus tanpa benar-benar memeriksa apa pun. Perbarui uji itu bersamaan dengan perombakannya.

## 10. Urutan perbaikan yang disarankan

Setiap langkah dikerjakan dalam potongan kecil (sekitar 150 baris atau 3 file per langkah, sesuai Mentor Mode). Setiap langkah mengikuti DESIGN.md dan aturan antislop. Sebelum dianggap selesai, setiap langkah harus lolos `pnpm typecheck`, `pnpm test`, `node scripts/e2e-all.mjs`, dan laporan Delivery Gate.

Karena mobile wajib (keputusan 2), setiap langkah juga dicek di 1280, 768, 375, dan 320 px. Syaratnya: tidak ada overflow, dan aksi utama layar itu terlihat tanpa scroll di 320×568.

1. **Copy, error, dan urutan panel sesuai DESIGN.md:** UX-03, UX-04 (Social pindah ke kolom kanan), tombol dari UX-08, UX-09 bersama D-04, UX-10 (setelah status anggota diverifikasi), UX-11, UX-25, dan UX-28 bersama skrip E2E-nya.
2. **Pindahkan efek dari panel ke store:** S-1, S-2, dan S-5 (UX-21). Langkah ini prasyarat untuk langkah 3.
3. **Struktur layar.** Perbarui DESIGN.md lebih dulu: area Play dan Inspector (ikut build produksi, bisa dilipat), layar signed-out, dan perilaku di setiap lebar layar. Setelah itu kerjakan UX-01, UX-02, UX-07, UX-12, UX-19, UX-22, UX-23, UX-29, dan UX-30, sambil memakai D-01 sampai D-05 dan D-13.
4. **Tantang dari baris teman** (keputusan 4): ADR baru, aksi store yang memakai `createPrivateDuel`, tombol di baris teman, dan E2E untuk alur baru.
5. **Polish:** UX-13, UX-14, UX-15, UX-17, UX-20, UX-24, UX-26, UX-27, dan sisa D-xx.

## 11. Keputusan

Dijawab pada 18 November 2026:

1. **Inspector ikut ke build produksi** sebagai area yang bisa dilipat. Jawaban "ya" dibaca sebagai pilihan pertama dari pertanyaan aslinya. Kontrol yang memang khusus dev (form login dev dan "Simulate connection drop (dev only)") tetap hanya ada di build dev.
2. **Mobile wajib responsif di semua perangkat.** Akibatnya UX-02 naik ke Tinggi dan UX-23 naik ke Sedang. Setiap batch diverifikasi di 1280, 768, 375, dan 320 px.
3. **DESIGN.md yang diikuti.** Social pindah ke kolom kanan setelah Account (UX-04, batch 1). Perubahan struktur di batch 3 dimulai dengan memperbarui DESIGN.md.
4. **Private Duel boleh dimulai langsung dari baris teman, tanpa party.** Teknisnya bisa: `ags/session.ts:69-74` sudah membuat game session lalu mengundang pemain secara langsung. Alur party tetap ada. ADR baru ditulis saat batch 4 dikerjakan.

## 12. Status setelah UI v2 (19 November 2026)

Perombakan ke UI v2 (8-bit retro muted, `.claude/rules/ui-design.md`) menyelesaikan sebagian besar temuan. Rujukan baris di bagian 5 sampai 7 menunjuk ke kode sebelum perombakan.

| Temuan | Status | Bukti di UI v2 |
| --- | --- | --- |
| UX-01 | selesai | layar pemain dan layar Log dipisah lewat navigasi; Log berupa layar tersendiri, bukan panel lipat |
| UX-02 | selesai | layar judul; tombol sign-in di y=340-404 pada 320×568 |
| UX-03 | selesai | "Uses your AccelByte account."; akun uji lewat form "Test account (dev only)" |
| UX-04 | diganti | tata letak dua kolom v1 diganti shell v2 (DESIGN.md v2) |
| UX-05 | selesai | kalimat soal reload di layar judul dan di Account |
| UX-06 | sebagian | `/callback` memakai layar judul; hash tak dikenal kembali ke Arena; path lain tetap merender app |
| UX-07 | selesai | tray undangan global dengan hitung mundur `member.updatedAt + inviteTimeout` |
| UX-08 | sebagian | tombol duel nonaktif dengan alasan dan langkah per peran; tantang dari baris teman (keputusan 4) belum dibuat |
| UX-09 | selesai | `api.ts` membaca `{ error, message }`; `skin_not_owned` menawarkan tautan ke Store |
| UX-10 | selesai | "invited, not joined yet" dibedakan dari "left the match" (status keluar ditandai `VERIFY`) |
| UX-11 | selesai | error polling hilang saat polling berhasil; notice bisa ditutup; validasi ID di bawah field |
| UX-12 | selesai | headline fase dengan `role="status"`; hitung mundur antrean di luar live region |
| UX-13 | selesai | hadiah dan statistik di kartu verdict, hadiah dikonfirmasi dari saldo; Play again untuk Quick Match dan Private Duel di session yang sama (ADR 012, 2026-11-28) |
| UX-14 | selesai | tiga kartu move dengan sprite 48 px |
| UX-15 | selesai | jargon dan petunjuk developer pindah ke layar Log |
| UX-16 | selesai | simulator presence berlabel di Log; baris "My activity" dihapus |
| UX-17 | selesai | tombol "Copy user ID" |
| UX-18 | selesai | daftar permintaan hanya tampil bila ada; undangan hanya di tray |
| UX-19 | selesai | badge Lobby di status bar |
| UX-20 | selesai | "Online, in the queue" |
| UX-21 | selesai | Sign out terpisah; antrean atau duel ditinggalkan dulu, dengan konfirmasi |
| UX-22 | selesai | diagnostik token pindah ke Log |
| UX-23 | selesai | status bar 56 px di semua lebar dan kedua tema |
| UX-24 | selesai | badge "Updating", tombol Refresh, refresh ulang sampai AGS menunjukkan match baru |
| UX-25 | selesai | store pemain di-reset saat akun berganti (diuji di `state/playerStore.test.ts`) |
| UX-26 | selesai | nama dan target dari API publik Achievement ("8 of 10") |
| UX-27 | selesai | "Win a match: +10 RPSC", kekurangan koin, skin emas tergambar di Arena dan verdict |
| UX-28 | selesai | toggle berlabel tetap; nama item, bukan SKU |
| UX-29 | selesai | tombol Pause dan pemisah antar-sesi di Lobby frames |
| UX-30 | selesai | satu slot aksi yang stabil; fokus pindah ke judul layar setelah navigasi |

Duplikasi D-01 sampai D-10 dan D-13 hilang lewat primitif `components/ui/`, `lib/time.ts`, `state/load.ts`, dan `state/player.ts`. D-11 (pembungkus aksi) dan D-12 (boilerplate store) tetap, karena prioritasnya rendah dan sebagian ada di `ags/`.

Temuan baru selama perombakan:

- `ags/progression.ts` menganggap `achievedAt` "0001-01-01T00:00:00Z" (waktu nol Go) sebagai tercapai, sehingga "Ten wins" tampil terbuka di 8 dari 10. UI v2 memakai `progress >= goal`; perbaikan di `ags/` menunggu keputusan.
- Di `ags/lobby.ts`, `refreshTokenRequest` bisa terkirim ke socket yang sedang ditutup server. Ini memunculkan error console "WebSocket is already in CLOSING or CLOSED state".
- Lobby AGS menendang koneksi lama dengan kode 4041 kalau akun yang sama login di tempat lain. Klien lain yang login sebagai akun uji 1 membuat E2E gagal secara acak pada 18 November.

## 13. Store dan skin per move (ADR 006, 19 November 2026)

Permintaan lanjutan setelah UI v2: lebih banyak kosmetik, dan skin terlihat oleh lawan di kartu hasil.

| Area | Perubahan |
| --- | --- |
| Katalog | 9 skin, 3 per move, harga 30 / 50 / 80 RPSC (3 / 5 / 8 kemenangan). Nama, deskripsi, dan harga di AGS; move di `ags-config.ts`; gambar di `components/pixel-art/skins.ts`. |
| Loadout | tiga slot (Rock, Paper, Scissors) di atas katalog. Menekan slot memfilter katalog ke move itu dan memindahkan fokus ke judul katalog. |
| Filter | All, Rock, Paper, Scissors, Owned: toggle berlabel tetap dengan `aria-pressed`. |
| Kartu | sprite 3×, nama tanpa akhiran " skin", tag move dan jenis ("palette swap" atau "new sprite"), harga atau badge owned/equipped, satu aksi sesuai keadaan. Kolom mengikuti lebar konten (`auto-fill`, sekitar 13 rem per kolom). |
| Pratinjau | modal "How your opponent sees it": skin sebagai move menang, sebagai move kalah (palet ash), dan move tanpa skin. Setelah membeli, modal menawarkan "Equip on <Move>". |
| Verdict | kedua skin diambil dari hasil wasit (`result.skins`), sehingga kedua layar menggambar hal yang sama. Caption menyebut nama skin lawan. |

Satu tombol `primary` per layar tetap berlaku: tombol Buy di kartu berbentuk secondary, dan tombol primary hanya muncul di dalam modal.

Diukur sebagai akun uji 3 di 1280, 960, 768, 375, dan 320 px pada kedua tema, dengan katalog 9 item yang disimulasikan di browser probe:

- grid mengalir 3, 2, lalu 1 kolom;
- tidak ada overflow horizontal;
- tidak ada target sentuh di bawah 44 px;
- modal pratinjau di 320×568 muat tanpa scroll.

Label "SCISSORS" dalam font pixel tidak muat di slot loadout pada layar ponsel. Lewat container query, labelnya pindah ke font teks di bawah 310 px lebar loadout.

