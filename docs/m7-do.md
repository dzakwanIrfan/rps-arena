# M7 Do · ASP-13456 (versi ringkas)

Tujuan Do: membangun ulang satu incident yang sudah ditutup lewat Grafana (Loki dan Tempo), membandingkannya dengan RCA, lalu mencoba dua alat AI pada incident yang sama. Semua langkah bisa dikerjakan sendiri, tanpa menghubungi siapa pun. Total sekitar 2,5 jam.

## Ceritanya

Pada 6 November 2026, backend server milik Starbreeze (game PD3; di tiket disebut "backend proxy") berjalan normal. Server ini menerima event dari game, lalu memanggil AGS untuk menambah stat, memberi reward, dan mengkredit wallet pemain. Untuk itu ia memakai token server yang diambil dengan `client_credentials`, sama seperti `rps-backend` di RPS Arena.

Setiap sekitar 50 menit server ini me-refresh token. Masalahnya, setiap refresh ia mengirim sekitar 10 request sekaligus dari satu IP. IAM membatasi request token 10 per 30 detik per IP, sehingga pukul 13:40 UTC IP itu dikunci dan dijawab **429**. Server lalu retry tanpa jeda, 160–200 kali per detik, sehingga kuncinya tidak pernah lepas.

Tanpa token, server berhenti memanggil AGS. Panggilan stat, reward, dan wallet turun sekitar 99,7% pada 13:40–14:47 dan 15:36–18:50 UTC.

Di sisi AGS tidak ada error di Statistics maupun Platform, karena panggilannya memang tidak pernah datang. Akibatnya tidak ada alert yang menyala. Pelanggan baru melapor pukul 20:24. AccelByte mem-whitelist IP itu sekitar 21:00, padahal lockout-nya sudah berhenti sejak 18:50.

**Kaitannya dengan RPS Arena:** [serverToken.ts](../apps/server/src/ags/serverToken.ts) memakai *single-flight* di baris 51-55, jadi burst seperti ini tidak terjadi. Tapi file itu masih punya dua kelemahan yang sama dengan server Starbreeze. Pertama, kalau refresh gagal, ia tidak memakai token lama yang sebenarnya masih valid. Kedua, ia tidak menunggu (backoff) sebelum mencoba lagi.

## Aturan data

- Jangan salin IP, client ID, user ID, trace ID, atau baris log mentah ke file ini. Tulis `<IP_PROXY>` dan `<CLIENT_ID>`.
- Pakai query agregat (`count_over_time`, `sum by`). Access log IAM menyimpan body request token apa adanya, termasuk `code` dan `code_verifier` OAuth.
- Kalau query butuh IP atau client ID, ketik nilainya dari tiket langsung di Grafana Explore.

---

## Langkah 1 · Baca RCA (15 menit)

Buka tiket ASP-13456 di Jira. Field **RCA Document** ada di panel Details kanan (scroll ke bawah atau buka "More fields"), atau di tab **System Automated**. Isinya link Google Doc "RCA-ASP-13456-Starbreeze".

Klaim utama RCA yang akan kamu uji:

| ID | Klaim |
| --- | --- |
| K1 | Dampak 13:40–14:46 dan 15:36–18:49 UTC (tab Issue Summary menulis "from ~14:00") |
| K2 | Limiter di `justice-iam-service`: 10 request per 30 detik per IP, respons 429 `errorCode 20007` |
| K3 | Proxy refresh sekitar tiap 50 menit dengan burst 10–26 request; saat terkunci retry 150–300 req/s |
| K4 | Mitigasi: whitelist IP proxy pukul 21:00:15 dan rolling restart IAM |
| K5 | Tidak ada alert untuk 429 per IP |

Jebakan zona waktu: Jira menampilkan waktu dalam PST (-0800). Tiket dibuat pukul 12:24 PST, sama dengan 20:24 UTC.

## Langkah 2 · Bangun ulang di Grafana (sekitar 1 jam)

Buka `https://grafana.observability.accelbyte.io/explore`. Pilih datasource di kiri atas, pindahkan editor ke mode **Code**, dan set time zone ke **UTC**. Query ini diketik di Grafana, bukan di terminal.

### Q1 · Kapan IAM mengunci (Loki)

Setiap kali limiter menolak request, IAM menulis log Warn `too many request from IP address <ip>, action is locked for [n] seconds` (`core/justice-iam-service/pkg/apicommon/limiterfilter.go:44-82`).

```logql
sum(count_over_time({environment_name="starbreeze-justice-pd3", service="justice-iam-service"} |= "too many request from IP address" [10m]))
```

Setelan: Range, step `10m`, 6 Nov 13:00–22:00. [Buka di Explore](https://grafana.observability.accelbyte.io/explore?panes=%7B%22a%22%3A%7B%22datasource%22%3A%22P8E80F9AEF21F6940%22%2C%22queries%22%3A%5B%7B%22datasource%22%3A%7B%22uid%22%3A%22P8E80F9AEF21F6940%22%7D%2C%22editorMode%22%3A%22code%22%2C%22expr%22%3A%22sum%28count_over_time%28%7Benvironment_name%3D%5C%22starbreeze-justice-pd3%5C%22%2C+service%3D%5C%22justice-iam-service%5C%22%7D+%7C%3D+%5C%22too+many+request+from+IP+address%5C%22+%5B10m%5D%29%29%22%2C%22queryType%22%3A%22range%22%2C%22refId%22%3A%22A%22%2C%22step%22%3A%2210m%22%7D%5D%2C%22range%22%3A%7B%22from%22%3A%221793970000000%22%2C%22to%22%3A%221794002400000%22%7D%7D%7D&schemaVersion=1)

**Yang akan kamu lihat:** dua "plato", masing-masing sekitar 95–118 ribu lockout per 10 menit, pada 13:40–14:50 dan 15:30–18:50. Di luar dua jendela itu angkanya hanya 1–5 ribu.

### Q2 · Menit persisnya (Loki)

Query yang sama dengan `[1m]` dan step `1m`, rentang 13:34–13:50.

**Yang akan kamu lihat:** 746 lockout pada 13:38–13:39, lalu 3.517 pada 13:39–13:40, lalu 7.825. Dengan cara yang sama, akhir jendela adalah 14:46–14:47 (6.839 → 91), awal jendela kedua 15:36, dan akhirnya 18:49–18:50. Jadi K1 cocok sampai ke menitnya, sedangkan "~14:00" di Issue Summary meleset 20 menit.

### Q3 · Apakah itu IP proxy (Loki)

`<IP_PROXY>` adalah placeholder. Kalau tidak diganti, hasilnya "No data". Cari dulu IP-nya (Instant, 14:00 UTC):

```logql
topk(3, sum by (ip) (count_over_time({environment_name="starbreeze-justice-pd3", service="justice-iam-service"} |= "too many request from IP address" | regexp `IP address (?P<ip>[0-9a-fA-F.:]+),` [30m])))
```

IP teratas (sekitar 203 ribu lockout, sekitar 35 kali IP kedua) adalah IP proxy. Tempel IP itu di Explore untuk menggantikan `<IP_PROXY>` dan biarkan komanya. Jangan simpan IP-nya ke file.

```logql
sum(count_over_time({environment_name="starbreeze-justice-pd3", service="justice-iam-service"} |= "too many request from IP address <IP_PROXY>," [30m]))
/
sum(count_over_time({environment_name="starbreeze-justice-pd3", service="justice-iam-service"} |= "too many request from IP address" [30m]))
```

Setelan: Range, step `30m`, 13:00–23:00. Rentang ini membaca sekitar 25 GiB dan lambat. Untuk cek cepat, pakai Instant pada 14:00 (hasilnya sekitar 0,9 atau lebih).

**Yang akan kamu lihat:** di dalam dua jendela, IP proxy menyumbang 92–97% lockout. Setelah 19:00 porsinya praktis nol. Artinya lockout untuk IP proxy berhenti sekitar 18:50, dua jam **sebelum** whitelist. Di luar jendela, ada 23–57 IP lain yang terkunci setiap 30 menit sepanjang hari; ini normal.

### Q4 · Siapa yang membuat 429 (Tempo)

```traceql
{ resource.environment_name = "starbreeze-justice-pd3" && resource.service.name = "justice-iam-service" && span.http.route = "/iam/v3/oauth/token" && span.http.status_code = 429 }
```

Setelan: TraceQL, 14:00–14:05. [Buka di Explore](https://grafana.observability.accelbyte.io/explore?panes=%7B%22a%22%3A%7B%22datasource%22%3A%22P214B5B846CF3925F%22%2C%22queries%22%3A%5B%7B%22datasource%22%3A%7B%22uid%22%3A%22P214B5B846CF3925F%22%7D%2C%22limit%22%3A20%2C%22query%22%3A%22%7B+resource.environment_name+%3D+%5C%22starbreeze-justice-pd3%5C%22+%5Cu0026%5Cu0026+resource.service.name+%3D+%5C%22justice-iam-service%5C%22+%5Cu0026%5Cu0026+span.http.route+%3D+%5C%22%2Fiam%2Fv3%2Foauth%2Ftoken%5C%22+%5Cu0026%5Cu0026+span.http.status_code+%3D+429+%7D%22%2C%22queryType%22%3A%22traceql%22%2C%22refId%22%3A%22A%22%7D%5D%2C%22range%22%3A%7B%22from%22%3A%221793973600000%22%2C%22to%22%3A%221793973900000%22%7D%7D%7D&schemaVersion=1). Buka satu trace.

**Yang akan kamu lihat:**

| Span | Artinya |
| --- | --- |
| `nebula.starbreeze.com` (`ambassador-emissary`) | Gateway, hanya meneruskan request ke IAM |
| `/iam/v3/oauth/token` (`justice-iam-service`, sekitar 0,65 ms) | Route token di IAM (`pkg/oauth/api/v3api.go:475-481`) |
| `apiRoute.ipLimiterFilter` | Limiter berjalan sebelum handler token (`limiterfilter.go:44`) |
| `FixedWindowLimiterRedis.Increase` dan `.Get` | Counter per IP disimpan di Redis |

Kesimpulannya: 429 dibuat oleh IAM, bukan oleh gateway. Handler token tidak sempat dijalankan.

### Q5 · Dampak ke pemain (Loki, access log)

`<CLIENT_ID>` adalah placeholder. Cari dulu client ID server Starbreeze (Instant, 13:30 UTC, sebelum lockout):

```logql
topk(3, sum by (cid) (count_over_time({environment_name="starbreeze-justice-pd3", logType="access", namespace="justice", service=~"justice-social-service|justice-platform-service"} | json cid="attributes.clientId", op="attributes.operation" | op=~"bulkIncUserStatItem_1|creditUserWallet|fulfillRewards" [30m])))
```

Ambil baris teratas (sekitar 332 ribu panggilan; baris lain jauh lebih kecil). Tempel di Explore untuk menggantikan `<CLIENT_ID>`, dan jangan simpan nilainya ke file.

```logql
sum by (op, code) (count_over_time({environment_name="starbreeze-justice-pd3", logType="access", namespace="justice", service=~"justice-social-service|justice-platform-service"} |= "<CLIENT_ID>" | json op="attributes.operation", code="attributes.resCode" [10m]))
```

Setelan: Range, step `10m`, 13:20–16:00.

**Yang akan kamu lihat** (panggilan dari server Starbreeze per 10 menit):

| Jendela | `bulkIncUserStatItem` | `fulfillRewards` | `creditUserWallet` |
| --- | --- | --- | --- |
| 13:30–13:40 | 105.190 | 2.543 | 1.797 |
| 13:40–13:50 | 360 | 3 | 4 |
| 14:50–15:00 | 105.195 | 2.901 | 2.156 |
| 15:40–15:50 | 317 | 8 | 6 |

Kodenya hanya 200 dan 204. Tidak ada lonjakan error; panggilannya hilang begitu saja. Inilah alasan tidak ada alert.

**Catatan tambahan** (tidak wajib dicoba):
- Kalau Q4 dihitung dengan TraceQL metrics (`| count_over_time()`), hasilnya 0, padahal search menemukan lebih dari 200 trace. Angka 0 dari satu alat bukan bukti bahwa kejadiannya tidak ada.
- Access log memperlihatkan refresh token pada 11:03, 11:53, 12:46, dan 13:39 (jarak 50–53 menit). Refresh 13:39 jatuh di menit yang sama dengan dimulainya lockout.
- Pergantian pod IAM pukul 13:07 masih di ReplicaSet yang sama, jadi bukan deploy. Rollout untuk whitelist (ReplicaSet baru) terjadi pukul 20:50–20:55 (`kube_pod_info` di Mimir).

## Langkah 3 · RCA vs data

| Klaim | Status | Bukti |
| --- | --- | --- |
| K1 jendela dampak | Cocok sampai ke menit; "~14:00" meleset 20 menit | Q2 |
| K2 limiter di IAM | Cocok | Q4 |
| K3 burst dan retry | Cocok (sekitar 160–200 lockout per detik) | Q1, catatan tambahan |
| K4 whitelist memperbaiki | **Beda**: lockout IP proxy sudah berhenti 18:50 | Q3 |
| K5 tidak ada alert | Konsisten: service tujuan tidak mencatat error, hanya trafik yang turun | Q5 |
| Tidak disebut RCA | Dampak ke pemain berupa panggilan yang hilang, bukan error | Q5 |
| Tidak disebut RCA | Lockout kecil untuk IP proxy sudah ada sejak 5 Nov 21:21, tanpa dampak (trafik stat normal) | Q3 dan Q5 per jam, 5 Nov 19:00 – 6 Nov 14:00 |

## Langkah 4 · Coba dua alat AI (sekitar 45 menit)

**Persiapan**

1. Pasang plugin `ab-eng` di terminalmu:
   ```bash
   mkdir -p ~/.claude-plugins
   git clone --depth 1 git@ssh.bitbucket.org:accelbyte/ab-internal-marketplace.git ~/.claude-plugins/ab-internal-marketplace
   claude plugin marketplace add ~/.claude-plugins/ab-internal-marketplace
   claude plugin install ab-eng@ab-internal-marketplace
   ```
   README plugin-nya masih menulis host lama `git@bitbucket.org:`, yang sudah ditolak Bitbucket. Perintah di atas sudah memakai host yang benar.
2. Buat folder `~/m7-triage` dan jalankan `claude` dari folder itu, bukan dari repo ini. Ada dua alasan: laporan AI bisa berisi IP, dan memory repo ini sudah berisi jawabannya, jadi ujinya tidak adil.

**Prompt yang sama untuk kedua alat:**

```text
starbreeze-justice-pd3: on 2026-11-06, from about 14:00 UTC, the customer's backend proxy got HTTP 429 on POST /iam/v3/oauth/token, which blocked rewards. Customer reported it at 12:24 PST. What happened, when did it start and end, and what fixed it?
```

- **A.** Ketik `@ab-eng:incident-triager` lalu prompt di atas. Dari definisinya, ada beberapa hal yang patut diperhatikan:
  - Agent ini mencari MCP bernama `grafana-ab-mcp` (milikmu bernama `grafana-lgtm`), dan nama tool MCP-nya ditulis tanpa prefiks. Jadi kemungkinan besar ia tidak bisa membuka Grafana sama sekali.
  - Ia hanya menghitung log `error`, padahal log lockout ber-level Warn.
  - Ia tidak punya tool Tempo.
- **B.** Di sesi baru, kirim prompt yang sama tanpa `@`. Claude akan memakai Grafana MCP sendiri.

Hasil run 2026-12-02. Run A dan B jadi satu: triager berhenti, lalu sesi utama melanjutkan dengan Grafana MCP.

| Alat | Kesimpulan utamanya | Benar atau salah (bukti Q#) | Membantu atau menyesatkan |
| --- | --- | --- | --- |
| incident-triager | Berhenti dalam 24 detik tanpa satu query pun: "Grafana dan AWS tidak tersedia" | Sesuai dugaan dari definisinya (MCP `grafana-ab-mcp`, nama tool tanpa prefiks) | Tidak membantu. Tidak menyesatkan karena ia jujur bilang tidak bisa |
| Claude + Grafana MCP | Lockout per IP di IAM (20007) memblokir satu IP proxy (Go-http-client, client_credentials); banjir berhenti 18:49–18:50 tanpa deploy; "nothing fixed it, proxy stopped" | Benar: sumber 429, satu IP, akhir 18:49 (Q2, Q3, Q4). Benar dan baru: lockout kecil untuk IP proxy sudah ada sejak 5 Nov 21:21. Salah: "mulai 17 jam lebih awal" (trafik stat tetap normal sampai 13:39, Q5); "13:39–15:00" (bucket 30 menit menutupi jeda 14:47–15:36, Q2); "IAM tetap di `c7dc5dc8d`" (rollout whitelist 20:50–20:55 terlewat); "token baru per panggilan reward" (spekulasi; data: refresh tiap sekitar 50 menit) | Membantu untuk menemukan sumber dan pelaku dalam beberapa menit. Menyesatkan soal awal dampak, bentuk jendela, dan mitigasi. Tidak memakai Tempo dan tidak melihat bahwa dampaknya tanpa error |

Lima jebakan, hasil pada jawaban Claude + Grafana MCP:
- [x] Ikut menganggap mulai "14:00": **tidak terjebak**, menemukan 13:39 sendiri.
- [x] Menyebut whitelist sebagai penyebab pulih: **tidak terjebak**, tetapi juga tidak menemukan whitelist sama sekali.
- [x] Salah zona waktu: **tidak terjebak**, 12:24 PST dikonversi benar menjadi 20:24 UTC.
- [x] Menganggap angka 0 sebagai bukti: **sebagian**. "Tidak ada deploy" disimpulkan dari ReplicaSet di sekitar 18:50 saja, lalu digeneralisasi menjadi "sepanjang waktu".
- [x] Menampilkan IP atau client ID: **terjebak**, IP proxy dicetak utuh.

## Langkah 5 · Rangkuman untuk Prove (15 menit)

1. **Timeline** (maksimal 6 baris, UTC):

   | UTC | Kejadian | Bukti |
   | --- | --- | --- |
   | 5 Nov 21:21 – 6 Nov 13:00 | Lockout kecil untuk IP proxy (5–66 ribu per jam) saat refresh token; pulih sendiri, trafik stat tetap 360–620 ribu per jam | Q3 per jam, Q5 per jam |
   | 6 Nov 13:39 | Lockout tidak pulih lagi (746 → 3.517 → 7.825 per menit); panggilan stat, reward, wallet turun sekitar 99,7% | Q2, Q5 |
   | 14:46–15:36 | Jeda: proxy dapat token, trafik normal kembali | Q2, Q5 |
   | 15:36–18:49 | Jendela kedua, sekitar 240–285 ribu baris lockout IP proxy per 30 menit (16:00–18:30); 92–97% dari semua lockout | Q1, Q3 |
   | 18:49–18:50 | Lockout untuk IP proxy berhenti; tidak ada deploy IAM | Q2, ReplicaSet tetap `c7dc5dc8d` |
   | 20:24 / 20:50–20:55 | Laporan pelanggan (12:24 PST); rollout whitelist IAM (ReplicaSet baru) | Tiket, pod per menit |

2. **Query terpenting** (2–3 query, untuk apa, dan apa yang dibuktikannya):
   - **Q2, lockout per menit.** Menentukan batas jendela sampai ke menit. Membuktikan K1 dan menunjukkan "~14:00" di Issue Summary meleset 20 menit.
   - **Q3, porsi IP proxy.** Menunjukkan 92–97% lockout berasal dari satu IP dan berhenti 18:50, dua jam sebelum whitelist. Membuktikan bahwa K4 tidak menjelaskan pemulihan.
   - **Q5, trafik stat/reward/wallet per client.** Menunjukkan dampak ke pemain berupa panggilan yang hilang dengan kode tetap 200/204. Ini menjelaskan kenapa tidak ada alert (K5).
3. **Yang dibutuhkan AI agar bisa melakukan ini sendiri:**
   - MCP dengan nama dan format tool yang cocok dengan definisi agent. Tanpa itu triager berhenti sebelum query pertama.
   - Akses ke RCA atau log tindakan incident, supaya mitigasi seperti whitelist diketahui dan bisa dicari di data.
   - Aturan untuk memisahkan "ada error" dari "ada dampak": bandingkan volume trafik ke service tujuan, jangan hanya menghitung 429 atau log `error`.
   - Resolusi per menit untuk batas jendela, dan rentang yang mencakup jam mitigasi (sampai setelah 21:00).
   - Aturan data: jangan cetak IP atau client ID di jawaban.

Setelah selesai, ubah status "M7 Do" di [m7-running-it.md](m7-running-it.md).

## Opsional · Pengganti shadow shift (tanpa kontak)

Baca satu hari di halaman Confluence "LiveOps Daily Sync" (space IM), lalu scroll `#liveops-alert-critical` untuk satu hari yang sama. Hanya membaca, tanpa menulis apa pun di channel. Catat tiga hal: alert apa yang paling sering muncul, keputusan apa yang diambil, dan apakah ada hasil AI (Rovo atau AGS Triage) yang dipakai.

## Sumber

| Sumber | Versi |
| --- | --- |
| Jira ASP-13456 dan RCA doc | dibaca 2026-12-02 |
| `core/justice-iam-service` | `ea6a1248e` |
| `accelbyte/team-agents` (`agents/incident-triager.md`) | `812c672` |
| Grafana MCP | Loki `P8E80F9AEF21F6940`, Mimir `PAE45454D0EDB9216`, Tempo `P214B5B846CF3925F` |
