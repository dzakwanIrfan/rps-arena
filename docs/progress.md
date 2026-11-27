# Progress: RPS Arena

Status: `TODO` · `IN PROGRESS` · `DONE` · `CUT` (cut-line diambil). Diperbarui Claude di setiap checkpoint setelah user setuju.

| Phase | Fokus | Status | Bukti checkpoint |
| --- | --- | --- | --- |
| 0 | Fondasi repo & environment | DONE | `typecheck` hijau, 6 tes lulus; `:5173` dan `/health` HTTP 200; Chrome 1280/375/320 tanpa error console; `check:env`, `smoke`, `scan:secrets` OK; uji negatif: env dummy `VITE_AB_CLIENT_SECRET` ditolak `check:env` |
| 1 | IAM & token lifecycle | DONE | PKCE terbukti live 2026-11-18 lewat `e2e-login.mjs --flow pkce-manual` dengan akun AccelByte user: authorize, redirect ke `/callback`, `/me` cocok dengan `sub`, refresh 200, sign out me-revoke dua token, tanpa JWT di Web Storage. Run itu menemukan `?code&state` masih di URL saat login selesai; sekarang dihapus sebelum penukaran token, dan run manual kedua lolos semua 13 cek (URL bersih, console bersih). Token yang dicabut ditolak backend (ADR 005). Login password dev tetap ada, hanya di build dev |
| 2 | Lobby, presence, friends | DONE | `e2e-social.mjs` 13 cek lolos: satu socket Lobby per tab dengan token di `Sec-WebSocket-Protocol`; request dan accept teman; status A (`queue`, `menu`) muncul di layar B tanpa reload; `refreshTokenRequest` code 0; putus jaringan 10 detik lalu reconnect dengan backoff dan resync; Console bersih; 50 tes hijau |
| 3 | Party, matchmaking, game session | DONE | Live 2026-11-18: `e2e-match.mjs` (cancel 204, Quick Match ke satu session, tutup tab saat antre tidak meninggalkan ticket hantu) dan `e2e-duel.mjs` (undangan party lewat Lobby, Private Duel, cleanup). Stabilitas setelah perbaikan: 3/3 duel, 15/16 match. Bug live diperbaiki: duel lama diadopsi saat antre; undangan party tidak muncul karena notifikasi Session v2 datang sebagai `messageSessionNotif`; satu 404 ticket langsung dianggap kedaluwarsa |
| 4 | Gameplay otoritatif + telemetry | DONE | Live: wasit memutuskan rock vs scissors di kedua layar; B tahu A sudah memilih tetapi tidak tahu pilihannya; telemetry `rps_match_resolved` diterima (`sendTelemetry` OK). Uji curang di session asli: orang luar 403 `not_a_member`, move kedua 409, `lizard` 400 |
| 5 | Progression | DONE | Live: satu kemenangan menaikkan `rps-wins`/`rps-matches` tepat sekali, leaderboard `rps-wins-alltime` memberi 1 poin, `first-win` status 2 (unlocked) dan `ten-wins` status 1, `rps-history` tertulis dengan `set_by: SERVER`. Pemain menaikkan stat sendiri ditolak `12221` (stat Set By Server) |
| 6 | Ekonomi | DONE | Live: +10 RPSC hanya untuk pemenang, tanpa pembayaran ganda (saldo = 10 × kemenangan); `e2e-store.mjs` membeli skin 50 RPSC (90 -> 40), tombol beli hilang, equip bertahan setelah reload (Cloud Save); move dengan skin milik sendiri diterima, skin yang tidak dimiliki 403 `skin_not_owned`; order harga 1 RPSC ditolak `32121`. ADR 006 (19 Nov): 9 skin (3 per move, 30/50/80 RPSC), loadout per move di `rps-settings`, skin lawan tampil di kartu hasil hanya setelah resolve (`e2e-skins.mjs` hijau) |
| 7 | Stretch: Extend, chat, AMS | DONE | Sesuai pilihan "ADR saja": ADR 003 (alur klaim DS AMS dan pemetaan wasit DS-lite) dan ADR 004 (wasit ke Extend Service Extension dengan store dokumen untuk resolve sekali); fakta AMS dan Extend dari referensi skill AccelByte, sisanya ditandai `VERIFY`. Tidak ada template Extend yang di-clone dan tidak ada fleet yang dibuat |
| 9 | AMS: wasit sebagai dedicated server (ADR 007) | DONE | Cloud terbukti 2026-11-19: fleet `rps-arena-ds-1-0-0-bef8971f` (us-east-1, `ttx1.s`) menyiapkan DS Ready, Quick Match pool `rps-quick-ams` mengklaimnya, kedua move dikirim langsung ke `http://34.201.73.247:20001` (HTTP 200), wasit memutuskan di dua layar, move pertama tersembunyi (`e2e-ams --cloud`). Akar masalah crash 3–10 ms sebelumnya: fleet dibuat lewat API tanpa `imageDeploymentProfile.timeout`, tersimpan `{}`, dan watchdog membunuh setiap DS sebagai `CREATION_TIMEOUT`; `ams-fleet` kini selalu mengirim timeout (detik: creation 300, claim 3600, session 1800, drain 60, unresponsive 60). Dibuktikan dengan image probe (`pnpm ams:probe`): tanpa timeout mati 10 ms, dengan timeout jalan penuh dan `CleanExit`. Temuan VM: Ubuntu 22.04 di Docker, uid 1000, cwd `/ds/<imageId>`, stdout ikut terkumpul di artifact, `${log_file}` tidak disubstitusi. Upload dari mesin ini lewat `unshare -r` (owner 0:0; dijalankan dari shell Claude Code karena AppArmor membatasi user namespace di terminal biasa); AGS CLI 0.5.4 mengirim arsip < 500 MiB dalam satu PUT tanpa resume. Catatan: E2E cloud juga mencatat 503 dari Basic `users/me/profiles` langsung dari AGS (di luar AMS). Diulang 2026-11-25 untuk M4 Prove: fleet dinyalakan lagi, demo direkam (DS `44.200.242.32:20001`), `e2e-ams --cloud` 8/8 OK (DS berikutnya di `:20002`, VM yang sama), lalu fleet dimatikan. `ams-fleet --instance` kini menerima nama instance type, karena AMS meminta UUID-nya (`invalid UUID length: 6`) |
| 8 | Uji curang & refleksi | IN PROGRESS | `cheat-tests.mjs` di session asli: 13 OK, 0 BLOCKED, 0 NOTE (termasuk `skin_wrong_move`, ADR 006). Token yang dicabut kini ditolak backend dalam ±12 detik lewat revocation list IAM (ADR 005), token baru tetap 200. Bug live diperbaiki: penolakan skin tidak tercatat di `rps-integrity`. Refleksi di `docs/journal.md` menunggu user |
| 10 | Identitas akun: guest headless, game vs publisher user ID, account linking (ADR 008) | IN PROGRESS | Live 2026-11-20 (`e2e-account.mjs`, 10 cek OK): "Play as guest" membuat akun headless lewat Device ID; game user ID guest berbeda dari publisher user ID-nya (namespace `dzakwan-rpsarena` vs `dzakwan`); device ID yang sama membuka guest yang sama; guest tidak ditawari Unlink untuk sign-in terakhirnya (IAM sendiri mengizinkannya, 204); user 3 tampil `Full` tanpa tawaran upgrade. Bug live diperbaiki: upgrade ditolak berturut-turut `10130` (tanpa tanggal lahir), `10155` (tanpa negara), dan `20002` (tanpa `uniqueDisplayName`). Kini isi request mengikuti config IAM namespace, dan nama serta password dicek dulu lewat validasi IAM sebelum kode dipakai (terbukti live: nama 1 huruf dan password lemah ditolak per field, kode palsu ditandai di field Code). CUT: link guest ke akun yang sudah ada lewat one-time code (IAM menolak kode untuk `device`). Upgrade terbukti live (`--flow upgrade-manual`, 6 cek OK): akun jadi `Full`, game user ID dan publisher user ID tidak berubah, link Device ID tetap sebagai sign-in kedua; IAM menyimpan player name sebagai `displayName` dan `uniqueDisplayName`, dan mengabaikan `username` karena `usernameDisabled`. Link Discord terbukti live (manual, popup): akun hasil upgrade menampilkan `Device ID (guest), Discord`, setelah redirect `http://localhost:5173/link/discord` didaftarkan di Discord Developer Portal. Daftar sign-in menampilkan ikon pixel, nama akun, ID platform (bukan untuk device), dan tanggal link. Belum diklik: Unlink Discord. Login dengan Discord di layar judul (platform token grant, `createHeadless`) terbukti live lewat `--flow discord-manual` (3 cek OK): Discord yang ter-link membuka akun `Full` yang sama (game user `87ed…`, sign-in `Device ID (guest), Discord`) |
| 11 | Liar's Table: tiga app Extend (ADR 009) | DONE | Terbukti live 2026-11-27: `e2e-table.mjs` 21/21 OK. Matchmaking pool `rps-table` membuat session dengan house rule dari Override `rps-house-rules` (Standard rules dan Banned move: scissors teramati); Service Extension `rps-liars-table` memotong buy-in 20 RPSC sekali per pemain, menahan deklarasi sampai keduanya declare dan lock lawan sampai reveal, menyelesaikan 5 hand (chip total 40); Event Handler `rps-table-treasurer` membayar chip akhir sebagai RPSC dan mengirim `rps_table_settled`, wallet akhir = awal − buy-in + chip; meja yang hanya diduduki satu pemain dibatalkan dan buy-in-nya kembali. Deploy: image `v0.1.2` (liars-table) dan `v0.1.1` (treasurer), keduanya memakai Extend NoSQL (DocumentDB, database `LiarsTable` dan `TreasuryTable`). Akar masalah crash loop awal: perubahan enforcement linkerd-proxy di jaringan platform (dikonfirmasi dan diperbaiki SRE); kode hanya keluar di ping gagal pertama, kini retry 120 detik. Bug live diperbaiki: `GetTable` membalas 404 sebelum ada yang duduk (tercatat sebagai console error); kini membalas view `WAITING` dari session tanpa menyimpan meja. 503 selama pergantian pod liars-table berasal dari ingress Extend, bukan dari app. Permission diset lewat `pnpm ags:setup` di IAM client `extend-<app>` (lihat tabel di bawah). Belum: menghentikan ketiga app dan cluster NoSQL setelah demo (langkah 10 checklist) |

## Permission `rps-backend` yang ditambahkan

Dipasang 2026-11-18 lewat `pnpm ags:setup` sebagai **permission module** (namespace ini menolak permission kustom). Token server berisi 16 permission hasil ekspansi.

| Phase | Modul / grup | Aksi | Alasan |
| --- | --- | --- | --- |
| 4 | Session / Game Session | Read | membaca member game session sebelum menerima move |
| 4 | Lobby / Notification | Create | memberi tahu kedua pemain bahwa match selesai |
| 5 | Statistics / User's Statistics Value | Update | bulk increment `rps-wins` dan `rps-matches` |
| 5 | Cloud Save / Player Records | Read, Update | `rps-history` (player record) dan `rps-integrity` (admin record) |
| 6 | Platform Store / Wallet | Update | kredit hadiah kemenangan (grup ini ikut mencakup `WALLET:CONFIG`) |
| 6 | Platform Store / Entitlement | Read | cek kepemilikan skin |

## Permission IAM client app Extend (Phase 11)

CSM membuat IAM client `extend-<app>` tanpa permission. Modul di bawah dipasang 2026-11-27 lewat `pnpm ags:setup`. Kalau satu app dibuat ulang, client lamanya tertinggal; skrip memakai yang terbaru. `rps-house-rules` tidak memanggil AGS, jadi tidak diberi permission.

| Client | Modul / grup | Aksi | Alasan |
| --- | --- | --- | --- |
| `extend-rps-liars-table` | Session / Game Session | Read | anggota, template, dan atribut house rule session |
| `extend-rps-liars-table` | Platform Store / Wallet | Read, Update | debit buy-in; cek transaksi wallet saat debit terputus |
| `extend-rps-liars-table` | Lobby / Notification | Create | `rps_table_update` ke kedua pemain |
| `extend-rps-table-treasurer` | Platform Store / Wallet | Read, Update | kredit payout dan refund |
| `extend-rps-table-treasurer` | Statistics / User's Statistics Value | Update | `rps-matches` dan `rps-wins` |
| `extend-rps-table-treasurer` | Cloud Save / Player Records | Read, Update | `rps-history` |
| `extend-rps-table-treasurer` | Lobby / Notification | Create | `rps_table_settled` |

## Cut-line & utang teknis

- Phase 0: `pnpm lint` masih no-op karena belum ada ESLint.
- Phase 0: `scan:secrets` tidak memindai `dist/` (di-gitignore), jadi secret yang bocor lewat bundle belum terdeteksi otomatis.
- Phase 0: `packages/shared` diekspor sebagai source TS; server belum punya build produksi.
- Phase 0: halaman client masih *draft without direction*; `DESIGN.md` (identitas visual, tema, bahasa UI) dikerjakan di awal Phase 1. Selesai: `docs/DESIGN.md`.
- Phase 1: halaman login IAM di lingkungan ini adalah login akun AccelByte (`foundations`), jadi E2E PKCE otomatis dengan akun uji namespace game tidak mungkin; verifikasinya lewat `--flow pkce-manual` (user login sendiri).
- Phase 1: login password khusus dev (cut-line, ADR 001); grant ini tidak ada di OAuth 2.1 dan tidak ikut build produksi.
- Phase 1: token `rps-web` kini 300 detik (2026-11-18), jadi refresh proaktif otomatis terjadi setiap ±4 menit, tetapi belum diamati oleh E2E (jalurnya sama dengan tombol "Refresh token now" yang sudah teruji). Jalur refresh reaktif (401) belum dipicu.
- Phase 1: token yang dicabut ditolak backend dalam satu interval refresh revocation list (30 detik, ADR 005); bloom filter bisa (jarang) menolak token valid.
- Phase 8: revocation AGS bersifat eventual (≤ 1,7 detik untuk access token; refresh token sempat masih bisa dipakai seketika setelah revoke).
- Phase 1: SDK menyimpan device ID dan kunci refresh (bukan token) di localStorage.
- Phase 2: `@accelbyte/sdk-lobby` 5.2.9 tidak cocok dengan protokol live (nama field, list, REST friends), sehingga client mem-parse frame mentah dan resync lewat WebSocket (ADR 002). Uji ulang saat SDK diperbarui.
- Phase 2: urutan kode availability 2 sampai 4 (`busy`, `invisible`, `away`) masih `VERIFY`; client hanya mengirim 1 (online).
- Phase 2: tombol "Simulate connection drop" hanya ada di build dev, untuk belajar dan uji E2E.
- Phase 3: E2E match pernah gagal 1 dari 19 run (A tetap antre, B kembali idle tanpa error) sebelum ambang "3 kali 404" untuk ticket ditambahkan; dump state kini memuat status dan notice bila terulang.
- Dev: proxy Vite dan backend menaikkan batas connect per alamat (`autoSelectFamilyAttemptTimeout`) dari 250 ms ke 2 s; tanpa itu, handshake lambat ke AGS memicu 502 (ETIMEDOUT).
- Phase 3: topik Session v2 terlihat live sebagai frame `messageSessionNotif` (`OnPartyInvited`, `OnPartyMembersChanged`); topik game session dan matchmaking ditangani lewat kata kunci yang sama.
- Phase 3: `JOINED` terbukti live; `CONNECTED` (diset dedicated server) dan filter `status` party masih `VERIFY`.
- Phase 3: Quick Match mengantre sendiri; party dua orang tidak muat di ruleset 1v1 (satu kursi per tim), jadi party dipakai untuk Private Duel.
- Phase 4: state match ada di memori backend; restart menghapus match yang sedang berjalan, dan entri yang selesai belum dibersihkan. Di produksi ini pindah ke dedicated server (AMS) atau Extend dengan penyimpanan.
- Phase 5: idempotensi stat tidak atomik: kalau proses mati setelah increment tetapi sebelum `rps-history` tertulis, match itu bisa terhitung dua kali saat diulang. Versi produksi: Extend Event Handler dengan dedupe, atau request ID di AGS.
- Phase 4: `rps-backend` membaca game session lewat endpoint public dengan token client (pola dedicated server) dan mengirim telemetry dengan token client; keduanya terbukti live 2026-11-18.
- Konfigurasi: permission baru tidak berlaku untuk token server yang sudah di-cache backend; setelah mengubah permission, restart backend (terjadi live: match pertama tidak menulis stat).
- Phase 6: kredit hadiah mengikuti idempotensi stat, jadi mewarisi celah non-atomiknya: kalau proses mati di antara increment dan kredit, kemenangan itu tidak pernah dibayar (bukan dibayar dua kali). Versi produksi: kredit dengan kunci idempotensi `sessionId` di sisi AGS atau lewat Extend Event Handler.
- Phase 6: skin hanya kosmetik di sisi wasit (dicek kepemilikan dan kecocokan move-nya, tidak memengaruhi hasil). Sejak ADR 006 skin kedua pemain digambar di kartu hasil dari `result.skins`, yang hanya ada setelah resolve.
- Phase 6: harga order dibaca dari katalog lalu dikirim ulang; Platform yang menolak harga palsu. Uji curang harga ada di Phase 8.

- Phase 10: penanda headless adalah heuristik (`emailAddress` dan `userName` kosong), terbukti live untuk guest, user 3, dan akun sesudah upgrade. Token guest membawa `jflgs` bit 4 (Anonymous) yang terdokumentasi; belum dicek apakah bit itu hilang setelah upgrade.
- Phase 10: device ID guest disimpan di localStorage (`rps:device-id`) sebagai kredensial jangka panjang; hapus data situs = akun guest hilang (orphan di IAM, tanpa pembersihan otomatis).
- Phase 10: IAM tidak mencegah akun headless meng-unlink sign-in terakhirnya; penjaganya hanya `canUnlink()` di klien. Klien lain (atau panggilan API langsung) tetap bisa mengunci akun guest.
- Phase 10 (CUT): link guest ke akun penuh yang sudah ada lewat one-time code. IAM menolak permintaan kode untuk guest Device ID (`request platform not linked yet`); guest menyimpan progres lewat upgrade (ADR 008 keputusan 4).

## Pertanyaan terbuka

-
