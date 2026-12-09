# Konteks: AccelByte & Tony (untuk Claude)

<how_to_use>
- Pakai dokumen ini sebagai latar belakang saat membantu Dzakwan di AccelByte (onboarding, tugas teknis, komunikasi dengan Dewa dan Tony, belajar AI tooling).
- Detail internal AccelByte yang tidak tertulis di sini dianggap belum diketahui. Tanyakan, jangan dikarang.
- Ikuti AI usage guideline dan security guideline internal AccelByte. Jangan sarankan mengirim source code, credential, atau data customer ke tool AI pihak ketiga tanpa cek aturan itu dulu.
- Dzakwan menulis dalam Bahasa Indonesia santai dan campur English. Komunikasi kerja ke Tony dalam English.
</how_to_use>

---

## 1. Posisi Dzakwan di AccelByte

- [fakta] Title: Software Engineer I (lowongan awal: Junior Software Engineer). Kontrak 6 bulan.
- [fakta] Offer diterima 2 Nov 2026, diterima Dzakwan 3 Nov 2026, mulai kerja 16 Nov 2026.
- [fakta] Tim: AI product team. Team lead: Tony. Atasan langsung / hiring manager: Dewa (Anggoro Dewanto).
- [fakta] On-site di kantor Sahid J-Walk Mall Lt. 1, Jl. Babarsari, Caturtunggal, Depok, Sleman, Yogyakarta. Jam kerja 07.00–16.00, Senin–Jumat.
- [fakta] Payday tanggal 25. Payroll pertama Des 2026.
- [fakta] Tools kerja: Google Workspace (email accelbyte.net), Authy (2FA), Slack, LastPass, Atlassian/Bitbucket, BambooHR (HR).
- [fakta] Saat onboarding, Dzakwan mengajukan request internal untuk langganan Claude Team Standard. Ada tab "Guideline" dan "2024 Security" yang perlu dicek soal aturan pemakaian AI.
- [fakta] Xharp (software house milik Dzakwan): HR sempat mencatatnya dengan syarat tidak mengganggu jam kerja. Per 16 Nov approval formal untuk kegiatan di luar kerja belum didapat. Status terbarunya belum diketahui.

## 2. Tentang AccelByte (perusahaan)

- [publik] Penyedia platform backend untuk game online. Mereka tidak membuat game sendiri.
- [publik] Produk utama: AccelByte Gaming Services (AGS). Isinya identitas/akun pemain lintas platform, matchmaking, commerce/in-game store, fitur sosial, live ops, orkestrasi dedicated server multiplayer dengan autoscaling, dan Extend (framework untuk menambah atau mengganti logika service).
- [publik] Arsitektur microservices, backend sebagian besar ditulis dengan Go.
- [publik] Berdiri 2016, HQ di Bellevue, Washington. Series B USD 60 juta dipimpin SoftBank Vision Fund 2, Sony Interactive Entertainment ikut berpartisipasi. Klien: puluhan studio game.
- [fakta, dari Tony] Komunitas engineering-nya mayoritas di Indonesia. AccelByte punya identity provider sendiri.

## 3. Tony

### Profil
- [fakta] Lead tim AI product. Tinggal di Western Canada.
- [fakta] Kerja di jam malam waktu Kanada supaya overlap dengan tim di Indonesia. Siang hari jadi waktu pribadinya.
- [fakta] Dulu juga memegang development "tradisional", tapi sudah dilepas ke orang lain supaya bisa fokus penuh ke AI. Alasannya: mengikuti perkembangan AI sehari-hari saja sudah menyita banyak waktu.
- [fakta] Akan me-review dokumen teknis yang dibuat engineer dan memberi masukan teknis. Pembimbing harian lebih banyak dari senior engineer di Indonesia (karena beda zona waktu).

### Cara Tony melihat pekerjaan tim
- [fakta] Hubungan kerja seperti profesor dan mahasiswa S2/S3. Engineer diberi tugas, lalu harus mencari sendiri cara menyelesaikannya, lalu menulis write-up yang bisa di-review dan dipahami orang lain. Bukan model "tunggu tiket, kerjakan, tunggu tiket berikutnya".
- [fakta] Yang dia cari dari junior: pikiran terbuka, cepat belajar hal baru, bisa menyelesaikan masalah sendiri, energi tinggi. Menurutnya kelebihan junior adalah belum terpaku pada satu cara kerja.
- [fakta] Pandangannya soal AI: ini kesempatan sekali seumur hidup, dan menurutnya kurang dari 5% orang benar-benar sadar besarnya dampak AI. Dia tidak percaya narasi "AI bubble": proses yang sudah diotomasi tidak akan dikembalikan ke manual, dan AI yang makin murah justru membuat orang mengerjakan lebih banyak hal.
- [fakta] Ritme kerja sangat cepat. Dia sendiri tidak bisa memastikan apa yang akan dikerjakan minggu depan, karena bisa berubah begitu ada berita atau ide baru.
- [fakta] Tim punya sedikit junior. Kalimatnya: "we hire one", belum tentu ada yang kedua.

### Gaya interview Tony (27 Okt 2026, 63 menit, English)
- [fakta] Teknis dan langsung. Banyak follow-up "kenapa" dan "bagaimana".
- [fakta] Topik yang dia tanyakan:
  - Peran di KMI: kontrak atau part-time, ukuran tim, kerja sendiri atau dengan engineer lain.
  - Arsitektur aplikasi E-Perdin (PHP/Laravel MVC): komponen, alur request user, database, schema, ada frontend framework atau tidak. Tony tidak familiar dengan framework PHP.
  - Testing: unit, integration, atau E2E. Cara mencegah kode yang di-commit merusak kerjaan orang lain. Bagaimana kalau timnya 50 developer.
  - Workflow AI: cara memakai Claude Code dan Codex dari permintaan fitur sampai implementasi, cara membuat Claude menulis plan.md dulu, dan apa yang dilakukan kalau plan-nya kurang pas.
  - Plan mode Claude Code: tahu atau tidak, kenapa tidak dipakai, mode lain apa yang dipakai (manual vs auto-accept edits).
  - Xharp dan Foldin Space: backend Go dan NestJS, PostgreSQL.
  - JWT: fungsinya, cara middleware memvalidasi token, proses signing, konsep public/private key.
  - SQL: transaksi withdraw di tabel akun (berapa statement, statement UPDATE-nya, commit, penanganan saldo kurang).
  - NoSQL. Deployment Docker ke mana (VPS, Tony belum familiar dengan istilah itu).
- [inferensi] Titik lemah Dzakwan di interview ini: jawaban "tes manual di lokal" untuk testing/CI, dan topik plan mode yang terkesan dilepas Tony ("okay, never mind"). Dua area ini relevan langsung dengan pekerjaan tim.

### 1:1 weekly (sejak 8 Des 2026, Selasa 13:00 WIB)
- [fakta, 1:1 8 Des] Tujuan: growth, feedback, dan brainstorming teknis langsung. Lebih cepat daripada review dokumen bolak-balik. Junior harus kritis sama saran AI.
- [fakta, 1:1 8 Des] Tony jadi jalur utama buat nanya teknis, biar Dewa (yang pegang banyak new hire) nggak kewalahan. Plan onboarding Dewa diikuti apa adanya.
- [fakta, 1:1 8 Des] Ekspektasi: kerja keras, kabarin status ke tim, tahan banting di troubleshooting open-ended. Jangan stuck lebih dari 1 hari sebelum nanya.
- [fakta, 1:1 8 Des] Role consolidation: dev ngerjain sampai ujung (test, deploy config, pertanyaan requirement). Daily meeting nggak dianggap perlu.
- [fakta, 1:1 8 Des] Strategi AI: bikin solusi pelanggan lebih murah dan gampang, termasuk monitoring, troubleshooting, dan pricing. Kode doang nilainya kecil, reliability yang penting.
- [fakta, 1:1 8 Des] Nggak mau kesimpulan tanpa eksperimen, misalnya biaya diukur pakai regression test.
- Alur dan log 1:1: `docs/1on1/`.

## 4. Tim AI product

### Tiga tujuan (dari presentasi Tony)
- [fakta] Quality: menangkap lebih banyak masalah, software lebih bebas bug.
- [fakta] Efficiency: mempercepat kerja internal, mengubah proses development, memakai skills, menjaga dokumentasi tetap akurat.
- [fakta] Capability: platform harus punya fitur yang dibutuhkan produk AI. Contoh: MCP butuh fitur tertentu di identity provider, dan fitur itu sudah diimplementasikan di identity provider milik AccelByte.

### Produk
- [fakta] Internal: AI plugin untuk engineer, termasuk skills dan MCP.
- [fakta] Eksternal: MCP server untuk customer, supaya customer bisa mengonfigurasi environment AccelByte dan mengintegrasikan game mereka dengan bantuan coding assistant. Juga analitik dengan bahasa natural.
- [fakta] Dzakwan bisa ditempatkan di produk internal, eksternal, atau keduanya, tergantung kebutuhan.

### Proses kerja
- [fakta] Tidak ada project manager. CEO berperan sebagai product owner/product manager untuk produk AI dan fokus ke produk eksternal. Produk internal lebih banyak di-drive oleh Tony.
- [fakta] Alur: product requirements (PRD) → developer menulis technical spec → kadang prototyping dulu.
- [fakta] Beda dengan pekerjaan backend biasa di AccelByte (misalnya tambah endpoint REST di microservice yang sudah ada, ikuti pola yang sudah standar), pekerjaan AI belum punya pola baku. Banyak eksperimen dan prototipe.

### Contoh eksperimen yang Tony ceritakan
- [fakta] MCP session ID: tim membuat prototipe yang memakai session ID MCP untuk identifikasi user. Gagal, karena saat koneksi putus dan tersambung lagi session ID-nya berganti. Belakangan session ID dihapus dari protokol. Pelajarannya: SDK dan spec MCP awalnya masih banyak bug dan berubah-ubah.
- [fakta] Analitik bahasa natural: dikerjakan lewat prototipe berulang, tidak semuanya berhasil.
- [fakta] Error log scanning: ide memindai error log produksi lalu mencari penyebab dan perbaikannya. Kuncinya memberi konteks yang tepat ke LLM. Kalau cuma diberi log mentah dan source code, hasilnya tidak berguna.
- [fakta] Prompt injection: pendekatan awal hanya mengirim data (tidak menjalankan LLM di server dengan input dari luar). Ada requirement baru yang memaksa LLM jalan di sisi server, jadi sekarang tim meneliti deteksi prompt injection dan struktur aplikasi yang paling aman.
- [fakta] Tony juga menyebut sebuah tool/konsep AI baru yang di transkrip tertulis "Jeff/JEV". Nama aslinya tidak jelas dari transkrip, jadi jangan diasumsikan.

## 5. Orang-orang terkait

- Tony: lead AI product team, Kanada (VP of Engineering)
- Dewa (Anggoro Dewanto): hiring manager, atasan langsung (Principal Software Engineer II)
- Ristania "Tania" Rachmawati: HR Business Partner. Email lewat BambooHR (balas di atas garis `##-`), juga bisa via WhatsApp.
- Aziz Fikri Mahmudi: tim AI, ngasih tiket pertama AFT-969 (Code Reviewer) ke tiga new hire, 6 Des 2026.
- Devi: koordinator jadwal technical test saat rekrutmen.
- Apri: ikut di-CC di email offer.
- [fakta] Dua new hire lain mulai di hari yang sama (16 Nov). Identitasnya tidak dicatat.

## 6. Riwayat rekrutmen (ringkas)

1. Apply via website resmi (akhir Sep / awal Okt 2026), lolos CV screening.
2. Take-home 24 jam (Okt 2026): membangun webhook delivery service dengan Go dan Docker Compose, budget sekitar 3 jam, wajib menyerahkan transkrip AI tanpa diedit. Workflow: Claude untuk review desain, Codex untuk implementasi bertahap. Keputusan penting: limit concurrency per endpoint (supaya satu endpoint yang lambat tidak menyandera semua worker), retry dengan backoff dan counter. Dokumen: README, DECISIONS.md, REFLECTION.md.
3. HR interview, full English.
4. Hiring team interview 23 Okt: diskusi submission dan pengalaman project.
5. Interview Tony 27 Okt (lihat bagian 3).
6. Offer 2 Nov, diterima 3 Nov. Gaji tidak bisa dinego. Ada relocation allowance tetap yang dibayar bersama payroll Desember.

## 7. Background teknis Dzakwan yang relevan

- [fakta] Go (Echo, GORM, goroutines), TypeScript/NestJS, Next.js, SvelteKit, PostgreSQL, Redis, RabbitMQ (di Skoré, peran desain), Docker, GitHub Actions, Tencent Cloud, Cloudflare.
- [fakta] Project Go terkuat: Foldin Space (Next.js + Go + PostgreSQL, Xendit, Google OAuth, Docker/GitHub Actions).
- [fakta] AI tools harian: Claude Code dan Codex. Belum pernah memakai agentic workflow atau sub-agent.
- [fakta] Gap yang sudah diakui: automated testing (unit/integration) masih terbatas, raw SQL tanpa ORM masih jarang, belum ada pengalaman game dev, Python tidak hands-on.
- [fakta] Pernah ikut kelas OpenClaw (setup di VPS, konfigurasi model/context, OpenClaw x Codex).