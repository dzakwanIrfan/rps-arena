# Progress: RPS Arena

Status: `TODO` · `IN PROGRESS` · `DONE` · `CUT` (cut-line diambil). Diperbarui Claude di setiap checkpoint setelah user setuju.

| Phase | Fokus | Status | Bukti checkpoint |
| --- | --- | --- | --- |
| 0 | Fondasi repo & environment | DONE | `typecheck` hijau, 6 tes lulus; `:5173` dan `/health` HTTP 200; Chrome 1280/375/320 tanpa error console; `check:env`, `smoke`, `scan:secrets` OK; uji negatif: env dummy `VITE_AB_CLIENT_SECRET` ditolak `check:env` |
| 1 | IAM & token lifecycle | CUT | PKCE terpasang tetapi authorize ditolak IAM (`redirect URI invalid`); cut-line login password dev: `e2e-login.mjs` 12 cek lolos untuk user 1 dan 2 (`/me` cocok dengan `sub`, token palsu 401, refresh 200, revoke 200 dua kali, tanpa JWT di Web Storage); 38 tes hijau |
| 2 | Lobby, presence, friends | DONE | `e2e-social.mjs` 13 cek lolos: satu socket Lobby per tab dengan token di `Sec-WebSocket-Protocol`; request dan accept teman; status A (`queue`, `menu`) muncul di layar B tanpa reload; `refreshTokenRequest` code 0; putus jaringan 10 detik lalu reconnect dengan backoff dan resync; Console bersih; 50 tes hijau |
| 3 | Party, matchmaking, game session | IN PROGRESS | Kode party, Quick Match, Private Duel, dan notifikasi selesai; mesin state teruji (7 tes); `e2e-match.mjs` BLOCKED: AGS `errorCode 520003` (pool `rps-quick` tidak ada) dan `20045` (template `rps-party` tidak ada). Jalankan ulang setelah checklist Portal Phase 3 |
| 4 | Gameplay otoritatif + telemetry | IN PROGRESS | Wasit selesai dan teruji lewat HTTP (33 tes server, 9 kombinasi `resolveMatch`): bukan member 403, move ganda 409, `userId` selundupan diabaikan, move lawan tidak bocor sebelum resolve; tanpa token / token palsu 401. Live: AGS menolak `rps-backend` (403, `errorCode 20013`) dan backend menjawab 502 `ags_forbidden`. E2E match BLOCKED sampai konfigurasi Phase 3 dan permission Phase 4 ada |
| 5 | Progression | IN PROGRESS | Backend: `statUpdatesFor` + satu bulk increment, idempotent per sessionId (memori + `rps-history` di Cloud Save, `set_by` SERVER), penolakan move tercatat di admin record `rps-integrity`; 39 tes server. Client: panel Progress. Live: AGS `errorCode 12243` (stat belum ada); uji curang stat dengan token pemain ditolak tetapi karena stat belum ada (`12241`), jadi belum membuktikan "Set By Server" |
| 6 | Ekonomi | IN PROGRESS | Backend: kredit `RPSC` ke pemenang hanya untuk match yang baru dihitung (idempotensi ikut stat), skin di move dicek ke entitlement AGS (403 `skin_not_owned`, tercatat di `rps-integrity`); 48 tes server. Client: panel Store (saldo, item, beli lewat order, equip di `rps-settings`). Live: `e2e-store.mjs` membaca wallet (0) dan settings dengan token pemain; item BLOCKED karena `skin-rock-gold` belum ada di published store |
| 7 | Stretch: Extend, chat, AMS | DONE | Sesuai pilihan "ADR saja": ADR 003 (alur klaim DS AMS dan pemetaan wasit DS-lite) dan ADR 004 (wasit ke Extend Service Extension dengan store dokumen untuk resolve sekali); fakta AMS dan Extend dari referensi skill AccelByte, sisanya ditandai `VERIFY`. Tidak ada template Extend yang di-clone dan tidak ada fleet yang dibuat |
| 8 | Uji curang & refleksi | IN PROGRESS | `scripts/cheat-tests.mjs`: 3 OK (move `lizard` 400, kredit wallet sendiri 403 `20013`, token di-revoke ditolak AGS dalam ≤ 1,7 detik), 1 NOTE (backend menerima token yang di-revoke sampai `exp`), 3 BLOCKED oleh konfigurasi (session, stat, store); hasil per skenario di `docs/study-guide.md`. Refleksi di `docs/journal.md` menunggu user |

## Permission `rps-backend` yang ditambahkan

| Phase | Resource (sesuai form IAM client) | Aksi | Alasan |
| --- | --- | --- | --- |

## Cut-line & utang teknis

- Phase 0: `pnpm lint` masih no-op karena belum ada ESLint.
- Phase 0: `scan:secrets` tidak memindai `dist/` (di-gitignore), jadi secret yang bocor lewat bundle belum terdeteksi otomatis.
- Phase 0: `packages/shared` diekspor sebagai source TS; server belum punya build produksi.
- Phase 0: halaman client masih *draft without direction*; `DESIGN.md` (identitas visual, tema, bahasa UI) dikerjakan di awal Phase 1. Selesai: `docs/DESIGN.md`.
- Phase 1: redirect URI `rps-web` belum persis `http://localhost:5173/callback`, jadi E2E PKCE (`node scripts/e2e-login.mjs --flow pkce`) belum dijalankan.
- Phase 1: login password khusus dev (cut-line, ADR 001); grant ini tidak ada di OAuth 2.1 dan tidak ikut build produksi.
- Phase 1: override expiry token `rps-web` 300 detik belum dipasang, jadi refresh proaktif (48 menit pada token 60 menit) belum teramati; jalurnya sama dengan tombol "Refresh token now" yang sudah teruji. Jalur refresh reaktif (401) belum dipicu.
- Phase 1: backend memverifikasi JWT secara lokal (JWKS), sehingga token yang di-revoke tetap diterima sampai kedaluwarsa. Terbukti di Phase 8 (backend 200, AGS 401). Mitigasi yang belum dipasang: access token lebih pendek, atau validasi remote untuk aksi sensitif.
- Phase 8: revocation AGS bersifat eventual (≤ 1,7 detik untuk access token; refresh token sempat masih bisa dipakai seketika setelah revoke).
- Phase 1: SDK menyimpan device ID dan kunci refresh (bukan token) di localStorage.
- Phase 2: `@accelbyte/sdk-lobby` 5.2.9 tidak cocok dengan protokol live (nama field, list, REST friends), sehingga client mem-parse frame mentah dan resync lewat WebSocket (ADR 002). Uji ulang saat SDK diperbarui.
- Phase 2: urutan kode availability 2 sampai 4 (`busy`, `invisible`, `away`) masih `VERIFY`; client hanya mengirim 1 (online).
- Phase 2: tombol "Simulate connection drop" hanya ada di build dev, untuk belajar dan uji E2E.
- Phase 3: verifikasi live menunggu session template `rps-party`, `rps-duel`, ruleset `rps-1v1`, dan pool `rps-quick` (`docs/admin-portal-checklist.md`).
- Phase 3: nama topik `messageNotif` dari Session dan Matchmaking belum terlihat live (`VERIFY`); handler mencocokkan kata kunci lalu membaca ulang AGS, jadi tetap bekerja apa pun namanya.
- Phase 3: status member yang dianggap aktif (`JOINED`, `CONNECTED`) dan filter `status` di daftar session milik sendiri masih `VERIFY`.
- Phase 3: Quick Match mengantre sendiri; party dua orang tidak muat di ruleset 1v1 (satu kursi per tim), jadi party dipakai untuk Private Duel.
- Phase 4: state match ada di memori backend; restart menghapus match yang sedang berjalan, dan entri yang selesai belum dibersihkan. Di produksi ini pindah ke dedicated server (AMS) atau Extend dengan penyimpanan.
- Phase 5: idempotensi stat tidak atomik: kalau proses mati setelah increment tetapi sebelum `rps-history` tertulis, match itu bisa terhitung dua kali saat diulang. Versi produksi: Extend Event Handler dengan dedupe, atau request ID di AGS.
- Phase 5: arti `status` achievement (2 = unlocked) masih `VERIFY`.
- Phase 4: `rps-backend` membaca game session lewat endpoint public dengan token client (pola dedicated server) dan mengirim telemetry dengan token client; keduanya `VERIFY` setelah permission Phase 4 diberikan.
- Phase 6: kredit hadiah mengikuti idempotensi stat, jadi mewarisi celah non-atomiknya: kalau proses mati di antara increment dan kredit, kemenangan itu tidak pernah dibayar (bukan dibayar dua kali). Versi produksi: kredit dengan kunci idempotensi `sessionId` di sisi AGS atau lewat Extend Event Handler.
- Phase 6: skin hanya kosmetik di sisi wasit (dicek kepemilikannya, tidak memengaruhi hasil); UI belum menggambar skin di kartu verdict.
- Phase 6: harga order dibaca dari katalog lalu dikirim ulang; Platform yang menolak harga palsu. Uji curang harga ada di Phase 8.

## Pertanyaan terbuka

-
