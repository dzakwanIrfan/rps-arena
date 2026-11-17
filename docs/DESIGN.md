# DESIGN: RPS Arena

Arahan visual untuk client `apps/client`. Disusun oleh Claude karena arahan diserahkan kepadanya (Phase 0); ubah bebas, lalu kode mengikuti dokumen ini.

## Design Read

Aplikasi belajar untuk satu developer dan dua akun uji: setengah game (suit 1v1), setengah meja kerja (panel status AGS, log Lobby). Gaya **kartu skor wasit**: kertas, tinta, satu warna merah wasit.
Dial: **ENERGY 2 / RHYTHM 2 / MOTION 1**.

## Identitas

- **Motif: baris skor bertitik.** Setiap pasangan label dan nilai ditulis seperti kartu skor (`User ID ........ 1dba9f…`): label di kiri, garis titik mengisi ruang, nilai rata kanan. Motif ini dipakai di semua panel, jadi panel apa pun terlihat milik RPS Arena.
- **Satu aksen: merah wasit.** Hanya untuk aksi utama di layar (Sign in, Quick Match) dan cap hasil match (WIN/LOSE/DRAW). Tidak untuk ikon, border, atau dekorasi.
- **Datar.** Tanpa bayangan, gradien, blur, atau glow; panel dipisah garis tipis seperti lembar kertas.

## Warna (kontras diverifikasi dengan `contrast-check.py`)

| Token | Terang | Gelap | Pemakaian | Kontras teks |
| --- | --- | --- | --- | --- |
| `--paper` | `#F4F1EA` | `#141310` | latar halaman | |
| `--surface` | `#FBF9F4` | `#1D1C18` | latar panel | |
| `--ink` | `#1B1A17` | `#EEE9E0` | teks utama | 16.5 / 14.1 di surface |
| `--ink-muted` | `#5C574D` | `#ADA697` | label, keterangan | 6.8 / 7.1 di surface |
| `--rule` | `#D6CFC2` | `#3B382F` | garis pemisah dekoratif | |
| `--control` | `#7A7468` | `#8A8478` | border tombol sekunder dan input | 4.4 / 4.6 (syarat non-teks 3:1) |
| `--accent` | `#B23A1E` | `#E46A4D` | aksi utama, cap hasil | teks di surface 5.7 / 5.3 |
| `--on-accent` | `#FFFFFF` | `#141310` | teks di atas aksen | 6.0 / 5.7 |

Tema mengikuti sistem (`prefers-color-scheme`), dengan tombol toggle di header yang menimpanya. Alasan dua tema: proyek ini dikerjakan malam hari, dan alat developer punya alasan sah untuk mode gelap; pengguna tetap bisa memilih.

## Tipografi

- **Teks UI:** `system-ui` stack. Alasan: alat lokal, nol unduhan font, render instan dan native di setiap OS.
- **Data:** `ui-monospace` stack untuk user ID, klaim token, session ID, dan log Lobby. Alasan: string mesin lebih mudah dibandingkan karakter per karakter (misalnya userId dari token vs dari backend).
- Angka memakai `tabular-nums` agar hitung mundur dan statistik tidak bergeser.
- Skala: 0.875 / 1 / 1.25 / 1.75 rem. Satu `h1` (nama produk), `h2` untuk judul panel.

## Tata letak dan ritme

- Header: nama produk di kiri; status akun dan toggle tema di kanan.
- Desktop: kolom kiri lebar untuk panel Match (titik fokus mulai Phase 3), kolom kanan untuk panel pendukung (Account, Social, Progress, Store). Log melebar penuh di bawah.
- Mobile (di bawah 760 px): satu kolom, urutan Match lalu Account lalu panel lain.
- Ritme: panel konsisten, dengan satu pengecualian yang disengaja: Match lebih besar karena di sanalah keputusan pemain terjadi.
- Spasi: skala 4 / 8 / 12 / 16 / 24 / 32 / 48 px. Radius: 4 px (tombol, input), 6 px (panel); tidak ada bentuk pil.

## Komponen

- **Tombol utama:** latar `--accent`, teks `--on-accent`; maksimal satu per layar.
- **Tombol sekunder:** latar transparan, border `--control`, teks `--ink`.
- **Semua tombol:** tinggi minimal 44 px, `cursor: pointer`, active menekan 1 px, disabled memakai `cursor: not-allowed` dan opasitas 55% plus atribut `disabled`.
- **Hover tombol utama:** `#962F17` di tema terang (teks 7.7:1) dan `#EC8366` di tema gelap (teks 7.1:1). Di tema gelap latar dibuat lebih terang, karena menggelapkannya akan menurunkan kontras terhadap teks gelap.
- **Fokus:** `outline: 3px solid var(--ink)` dengan offset 2 px di setiap elemen interaktif, di kedua tema.
- **State data:** setiap panel punya state kosong (apa yang perlu dilakukan), memuat (apa yang sedang dimuat), dan error (apa yang gagal dan langkah berikutnya). Error selalu berupa teks, tidak hanya warna.

## Gerak

MOTION 1: hanya perubahan warna pada hover/fokus (120 ms), dan itu pun hanya dalam `prefers-reduced-motion: no-preference`. Tidak ada animasi masuk, loop, atau parallax.

## Bahasa

UI berbahasa Inggris (istilah AGS, nama layanan, dan log tetap sama dengan dokumentasi resmi). Dokumen belajar berbahasa Indonesia.
