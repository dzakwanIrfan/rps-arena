# ADR 011: Kelola profil pemain

- Tanggal: 2026-11-28 · Phase: profil · Status: diterima

## Konteks

Layar Account hanya menampilkan display name tanpa bisa diubah, ditambah user ID 32 hex yang harus disalin untuk menambah teman. User meminta manajemen profil yang lengkap dan mengikuti best practice AGS.

AGS menyimpan data pemain di dua tempat:
- [Accounts overview](https://docs.accelbyte.io/gaming-services/modules/foundations/identity-access/accounts/): email, display name, dan avatar adalah data global milik akun publisher, sedangkan progress dan preferensi adalah data per game;
- profil Basic adalah profil per namespace game.

## Keputusan

1. **Data global akun (IAM):** display name (beserta unique display name), country, date of birth, email, dan password.
   - Diubah lewat endpoint `/users/me` dengan token pemain: `patchUserMe_v4`, `updateUserMePassword_v3`, `createUserMeCodeRequest_v3` (context `UpdateEmailAddress`) + `updateUserMeEmail_v4`.
   - Backend tidak terlibat, karena ini aksi pemain atas akunnya sendiri (zona 1).
2. **Data game (profil Basic):**
   - look pemain `{ icon, bg, title }` di `customAttributes` (publik, key `rpsLook`);
   - zona waktu dan bahasa game;
   - pilihan tema di `privateCustomAttributes` (key `rpsSettings`);
   - `publicId` dari AGS dipakai sebagai kode teman.
3. **Avatar adalah pixel avatar** yang disusun dari sprite gratis yang sudah ada dan material palet, bukan gambar yang diunggah ke `avatarUrl` IAM.
   - Tidak butuh hosting atau whitelist URL (validasi avatar namespace memakai whitelist).
   - Data per game sesuai pembagian AGS, dan tanpa aset baru.
   - Gelar dipilih dari daftar, bukan teks bebas, sehingga tidak butuh moderasi.
4. **Aturan namespace dibaca, bukan ditebak:**
   - batas edit per field (`getUsersMeProfileStatus_v3`: unlimited, limited, atau initial_only; dokumentasi "Restrict account profile editing");
   - aturan input dan profanity filter (`InputValidations`, `createUserInputValidation_v3`);
   - ketersediaan unique display name (`getUsersAvailability_v3`);
   - daftar negara dari IAM (`getCountries_v3`, karena daftar negara Basic sudah deprecated), bahasa dan zona waktu dari Basic `MiscApi`.
5. **Look pemain lain tidak dipercaya.** `parseLook` (`packages/shared/src/profile.ts`) hanya menerima nilai yang ada di daftar. Isi `customAttributes` tidak pernah dirender sebagai HTML atau dipakai sebagai URL.

Alternatif yang ditolak:
- **Avatar unggahan di `avatarUrl` IAM:** butuh hosting gambar, whitelist URL, dan moderasi gambar, padahal datanya global lintas game.
- **Teks bebas untuk motto atau bio:** butuh moderasi.
- **Bahasa akun IAM (`languageTag`) sebagai field yang bisa diedit:** `users/me` tidak mengembalikannya (dicek live), sehingga pemain tidak bisa melihat nilai yang tersimpan.

## Konsekuensi

- **Lebih mudah:**
  - avatar dan gelar tampil di mana saja lewat satu bulk read profil publik (`getProfilesPublic`);
  - kode teman 8 karakter menggantikan user ID 32 hex di layar Friends (user ID tetap diterima).
- **Lebih sulit:**
  - `customAttributes` bisa ditulis pemain sendiri, jadi look adalah data kosmetik. Kalau suatu saat look harus "diperoleh" (misalnya lewat achievement), validasinya pindah ke server;
  - update `customAttributes` publik tidak parsial, jadi harus dibaca, digabung, lalu ditulis.
- **Temuan live 2026-11-28:**
  - `PUT /users/me/profiles/privateCustomAttributes` yang berurutan cepat (selang ±300 ms) mendapat 404 setelah penulisan pertama sukses. Karena itu `savePrivateSettings` menggabungkan penulisan (nilai terakhir dalam 600 ms, satu request pada satu waktu, satu kali coba ulang saat 404);
  - IAM kadang menolak nama tanpa alasan ("uniqueDisplayName violates input validation"); pemain melihat kalimat yang merujuk ke aturan field.
- **Produksi:**
  - batas edit hanya tersedia di Private Cloud menurut dokumentasi. Di Public Cloud status selalu unlimited, dan UI tetap benar;
  - ganti password dan email tidak diuji otomatis karena akan mengubah kredensial akun uji.
