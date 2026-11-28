# DESIGN: RPS Arena (v2, 8-bit retro muted)

Ringkasan arah visual untuk client `apps/client`. Spesifikasi lengkap ada di `.claude/rules/ui-design.md`: token, kontras terukur, tipografi, pixel art, layout, komponen, copy, kontrak E2E, dan verifikasi. Nilai token yang dipakai kode ada di `apps/client/src/styles/tokens.css`. Kalau ringkasan ini berbeda dengan spesifikasinya, yang berlaku adalah spesifikasi.

## Riwayat

| Versi | Tanggal | Arah | Asal |
| --- | --- | --- | --- |
| v1 | 18 November 2026 (Phase 0-1) | kartu skor wasit: kertas, tinta, satu merah wasit, font sistem | disusun Claude karena saat itu belum ada arahan |
| v2 | 18 November 2026 | 8-bit retro dengan palet muted | permintaan user setelah `UX_AUDIT.md` |

## Identitas

- **Rasa:** layar handheld 8-bit yang pudar dan hangat, nyaman dipakai lama. Tidak memakai neon maupun kontras hitam-putih ekstrem.
- **Motif:**
  - bingkai pixel bertakik (border 3 px dengan sudut terpotong);
  - palette swap: sprite yang sama berganti palet sesuai state, misalnya batu yang kalah memudar ke abu-abu.
- **Satu aksen:** terracotta, hanya untuk aksi utama dan move yang dipilih.
- **Dial:** ENERGY 2 / RHYTHM 2. MOTION 1 untuk shell dan layar non-gameplay, MOTION 3 untuk permukaan gameplay (ADR 010, `.claude/rules/ui-design.md` §4a).
- **Design Read:** game client web untuk satu developer yang belajar AGS dengan dua akun uji.

## Keputusan

| Topik | Keputusan |
| --- | --- |
| Tema | Parchment (terang) dan Slate (gelap). Default mengikuti sistem; toggle ada di layar Account |
| Kontras | Pemisah antar-permukaan sengaja lembut; teks tetap 4,6 sampai 11:1 dan bingkai kontrol ≥ 3:1 di kedua tema |
| Font | Press Start 2P (judul dan skor), Silkscreen (tombol dan label), JetBrains Mono (teks, ID, log); di-host sendiri |
| Ikon dan logo | pixel art SVG buatan sendiri; Rock, Paper, Scissors digambar sebagai benda agar terbaca di 16 px |
| Struktur | layar judul; setelah login: status bar (Lobby, Match, Wallet) dan enam layar (Arena, Friends, Progress, Store, Account, Log) |
| Ponsel | wajib responsif. Bar bawah berisi lima layar pemain, dan Log dibuka dari status bar |
| Stage 3D (ADR 015) | Pixel-3D bertinta: ruang meja Three.js di bawah HUD DOM, setiap pixel memakai warna token, dan fallback ke UI 2D. Masih bertahap: pemain tetap 2D sampai sebuah permukaan disetujui (`docs/threejs-immersion/05`) |
| Detail teknis AGS | diagnostik token, simulator presence, dan Lobby log hanya ada di layar Log, yang tetap ikut ke build produksi |
| Bahasa | UI berbahasa Inggris; dokumen belajar berbahasa Indonesia |

## Tahapan

Perombakan dikerjakan bertahap, dengan checkpoint per fase (Mentor Mode):

1. Fondasi: token, font, dan primitif.
2. Pixel art.
3. Shell dan navigasi.
4. Panel, dimulai dari Arena.

Setiap fase ditutup dengan laporan Delivery Gate antislop dan suite E2E.
