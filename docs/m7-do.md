# M7 Do · Membangun ulang ASP-13456

Panduan kerja untuk Do M7. Isi tabel kosong di file ini sambil mengerjakan; file ini sekaligus bahan Prove.

**Tugas dari program:** shadow satu shift LiveOps selama setengah hari. Pilih satu incident yang sudah ditutup, bangun ulang di Grafana dengan query Loki dan Tempo, lalu bandingkan temuanmu dengan RCA-nya. Coba `ab-eng:incident-triager` dan Grafana MCP pada incident yang sama, dan catat di mana keduanya membantu atau menyesatkan.

**Setelah selesai kamu punya:**

1. Catatan satu shift LiveOps: alert apa yang masuk, siapa yang menangani, keputusan apa yang diambil, dan alat apa yang dipakai.
2. Timeline ASP-13456 versimu sendiri. Setiap baris punya query dan angka buktinya.
3. Tabel klaim RCA dibandingkan dengan data: cocok, beda, atau tidak bisa dicek.
4. Tabel penilaian dua alat AI pada incident yang sama.
5. Rangkuman tiga bagian untuk Prove.

Perkiraan waktu: sekitar 1,5 hari kerja. Shadow shift bisa dikerjakan di hari yang berbeda dari Langkah 2 sampai 6.

## Kenapa ASP-13456

Pada 6 November 2026, backend proxy milik Starbreeze (game PD3) meminta access token ke IAM untuk dirinya sendiri, dengan grant `client_credentials`. Ini cara yang sama dengan `rps-backend` di RPS Arena saat meminta token server (M2). Sejak sekitar 13:40 UTC, permintaan itu dijawab **HTTP 429 Too Many Requests**. Tanpa token, proxy tidak bisa memanggil AGS, sehingga reward pemain tertahan. Pelanggan melapor pukul 20:24 UTC dan tiket ditutup sebagai P0.

Ada tiga alasan incident ini cocok untuk latihan:

- Log, metric, dan trace-nya masih ada. Tempo menyimpan trace 90 hari, jadi trace 6 November aman sampai sekitar 4 Februari 2027.
- RCA-nya lengkap, tetapi tidak memuat satu pun query atau dashboard. Kamu benar-benar menguji klaimnya, bukan mengulang query penulisnya.
- Mekanismenya bisa dibaca di kode IAM dan berhubungan langsung dengan RPS Arena. `apps/server/src/ags/serverToken.ts:51-55` memakai *single-flight*: kalau banyak caller butuh token bersamaan, hanya satu request yang dikirim ke IAM. Proxy pelanggan tidak melakukan itu.

## Aturan data (wajib, baca dulu)

- **Jangan menyalin** IP, client ID, userId, trace ID, atau baris log mentah ke file ini, ke Slack, atau ke prompt AI yang hasilnya disimpan. Tulis `<IP_PROXY>` dan `<CLIENT_ID>`.
- Access log IAM (`logType="access"`) menyimpan body request token di field `attributes_reqBody`. Route `/iam/v3/oauth/token` hanya menyamarkan `password`, `refresh_token`, dan `client_secret` (`core/justice-iam-service/pkg/oauth/api/v3api.go:476-477`). Akibatnya `code` dan `code_verifier` OAuth tercatat apa adanya, begitu juga IP dan user ID. Karena itu, pakai **query agregat** (`count_over_time`, `sum by`). Jangan membuka daftar baris log access kecuali benar-benar perlu.
- Kalau query butuh IP atau client ID pelanggan, ketik nilainya langsung di Explore dari tiket. Jangan simpan query versi berisi nilai itu.
- Semua yang kamu lakukan bersifat read-only. Jangan mengubah tiket, Confluence, dashboard, atau alert.

---

## Langkah 0 · Persiapan (kamu, 30 menit)

**Tujuan:** semua akses siap sebelum mulai, supaya Langkah 3 dan 5 tidak terhenti di tengah jalan.

### 0.1 Pasang plugin `ab-eng`

`ab-eng` adalah plugin internal Claude Code dari Bitbucket. Daftar plugin-nya ada di repo `accelbyte/ab-internal-marketplace`, dan isinya (termasuk agent `incident-triager`) ada di `accelbyte/team-agents`. Jalankan di terminalmu sendiri:

```bash
mkdir -p ~/.claude-plugins
git clone --depth 1 git@ssh.bitbucket.org:accelbyte/ab-internal-marketplace.git ~/.claude-plugins/ab-internal-marketplace
claude plugin marketplace add ~/.claude-plugins/ab-internal-marketplace
claude plugin install ab-eng@ab-internal-marketplace
```

- README `team-agents` masih menulis `git@bitbucket.org:...`. Host SSH itu sudah ditolak Bitbucket, jadi pakai `ssh.bitbucket.org`. Manifest marketplace sudah memakai host yang benar.
- Kalau `plugin install` gagal, catat error-nya, lalu pakai jalur cadangan yang disebut di skill `triage-incident`. Clone `git@ssh.bitbucket.org:accelbyte/team-agents.git` ke `~/.claude-plugins/team-agents`, lalu jalankan `claude --plugin-dir ~/.claude-plugins/team-agents`.
- Tutup sesi Claude Code, lalu buka lagi. Cek dengan `/agents`: harus ada `ab-eng:incident-triager`.

### 0.2 Cek akses

| Yang dicek | Cara | Hasil |
| --- | --- | --- |
| Tiket ASP-13456 | Buka di Jira. Field **RCA Document** berisi link Google Doc RCA. Lampiran berisi Issue Summary PDF | |
| RCA doc | Buka link dari field tadi. Ada tiga tab: internal, Issue Summary, Tab 2 (draft AI) | |
| Channel incident | Link ada di field **Incident Slack Channel** di tiket | |
| Grafana Explore | `https://grafana.observability.accelbyte.io/explore`, login SSO. Time picker → **Change time settings** → Time zone **UTC** | |
| Grafana MCP di Claude Code | `/mcp` → `grafana-lgtm` connected | |

### 0.3 Folder kerja untuk AI

Buat folder di luar repo, misalnya `mkdir ~/m7-triage`. Ada dua alasan:

- `incident-triager` menulis laporan `incident-triage-<env>-<waktu>.md` di folder tempat sesi dijalankan, dan laporan itu bisa berisi IP.
- Kalau sesi dijalankan di repo ini, Claude ikut membaca `CLAUDE.md` dan memory proyek yang sudah berisi temuan M7. Hasil ujimu jadi tidak adil.

---

## Langkah 1 · Shadow shift LiveOps (kamu, sekitar 4 jam)

**Tujuan:** melihat bagaimana orang LiveOps sungguhan menerima alert, memutuskan, dan memakai alat (termasuk AI), sebelum kamu menilai alat AI di Langkah 5.

**Sebelum hari H**

1. Minta izin shadow di `#functional-liveops` atau langsung ke lead LiveOps. Cari tahu siapa yang on-shift dari SRE Shifting Schedule (link di halaman Confluence "How to Become LiveOps").
2. Pilih jendela empat jam yang berakhir di **end-of-shift sync**. Sync ini diadakan di LiveOps Meet Room dan dicatat di halaman "LiveOps Daily Sync" (space IM).

**Selama shift**

- Pantau `#liveops-alert-critical`, `#liveops-alert-warnings`, `#alert-liveops-marked`, dan `#incident-communication`.
- Kamu hanya melihat. Jangan menulis "checking", jangan ack, dan jangan berkomentar di thread alert. Komentar seperti itu menandakan kamu yang menangani.
- Perhatikan tiga lapis AI yang dipakai LiveOps (halaman "LiveOps AI Usage Overview"):
  - **Rovo**: memberi rekomendasi severity otomatis di thread alert.
  - **Gemini severity**: hanya aktif di sebagian channel.
  - Tombol **Run AGS Triage**: diklik manual dan dibatasi 5 alert per 5 menit.
  Catat kapan orang LiveOps memakai hasilnya dan kapan mengabaikannya.

**Tabel observasi** (satu baris per alert atau tiket)

| Jam (UTC) | Alert atau tiket | Siapa ack | Langkah pertama dan alat | Query yang dipakai | Keputusan (abaikan, LSR, incident) | Menit sampai keputusan | AI dipakai? Benar? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | |
| | | | | | | | |

**Pertanyaan untuk dibawa:** daftar "Meet" di `docs/m7-running-it.md`, ditambah tiga pertanyaan tentang ASP-13456:

1. Kenapa tidak ada alert untuk 429 di endpoint token? Kolom "Alerts Fired" di RCA kosong.
2. Lockout untuk IP proxy berhenti 18:49, dua jam sebelum whitelist pukul 21:00. Apa yang terjadi pukul 18:49?
3. Siapa yang biasanya mengisi bagian RCA yang masih berupa template (Detection, timeline internal, action items), dan kapan?

**Catatan shift** (isi setelah sync)

- Hal yang tidak tertulis di dokumen mana pun:
- Alat yang paling sering dipakai:
- Kapan AI membantu, kapan diabaikan:

---

## Langkah 2 · Baca tiket dan RCA dulu (kamu, 45 menit)

**Tujuan:** menulis daftar klaim **sebelum** membuka Grafana. Dengan begitu, data yang menguji RCA. Kalau urutannya dibalik, kamu cenderung membaca data lewat kacamata RCA.

Baca berurutan: deskripsi dan komentar tiket, tab 1 RCA (internal), tab Issue Summary, lalu thread channel incident.

**Jebakan zona waktu:** Jira menampilkan waktu dalam -0800 (PST). Tiket dibuat `2026-11-06 12:24:41 -0800`, yaitu **20:24:41 UTC**. Semua angka di file ini memakai UTC.

**Tabel klaim.** Satu klaim per baris; yang dicatat timestamp, angka, komponen, atau sebab.

| ID | Klaim (kutip singkat) | Sumber (tab, bagian) | Bisa dicek dengan |
| --- | --- | --- | --- |
| K1 | | | |
| K2 | | | |
| K3 | | | |

<details>
<summary>Daftar klaim saat panduan dibuat (buka setelah kamu menulis versimu)</summary>

| ID | Klaim | Sumber |
| --- | --- | --- |
| K1 | Dampak dua jendela: 13:40–14:46 dan 15:36–18:49 UTC, sekitar 4 jam 20 menit | Tab 1, Incident Description |
| K2 | Tab 2 menulis "From ~14:00 UTC" | Tab 2 |
| K3 | Limiter ada di `justice-iam-service`: `TOKEN_REQUEST_IP_LIMITER`, key `token-request:<ip>`, default 10 request per 30 detik | Root Causes |
| K4 | Respons 429 dengan `errorCode 20007` | Root Causes |
| K5 | Proxy me-refresh token sekitar setiap 50 menit dan mengirim 10–26 request dari IP yang sama dalam detik yang sama | Root Causes |
| K6 | Saat terkunci, retry naik menjadi sekitar 150–300 req/s | Root Causes |
| K7 | Mitigasi: whitelist IP proxy pukul 21:00:15, lalu rolling restart IAM | Timeline dan Immediate Actions |
| K8 | `ClientIDLimiterFilter` tidak dipasang di `/iam/v3/oauth/token`, jadi pengecualian hanya bisa per IP | Contributing Factors |
| K9 | Tidak ada alert proaktif untuk 429 per IP di endpoint token | Contributing Factors |
| K10 | Pelanggan melapor 20:24:41, AccelByte ack 20:30:30, resolved 21:35:13 | Timeline |

Bagian yang masih teks template: Detection Method, Alerts Fired, SLA impact, Internal Root Cause, timeline internal (semua tanggal "Mar 8, 2025"), Follow-up Action Items, dan Approvers.
</details>

---

## Langkah 3 · Bangun ulang di Grafana Explore (kamu, 2–3 jam)

**Tujuan:** menyusun timeline dari data, bukan dari dokumen.

**Cara menjalankan query** (detail ada di hub M7, Bab 3):

1. Buka Grafana Explore dan pilih datasource di kiri atas: **Loki** untuk LogQL, **Mimir** untuk PromQL, **Tempo** untuk TraceQL.
2. Pindahkan editor ke mode **Code**, lalu tempel query.
3. Set rentang waktu absolut dalam UTC. Untuk Loki, isi juga **Step** di Options.
4. Query ini diketik di Grafana, bukan di terminal. Kalau ditempel di bash, hasilnya syntax error.

**Peringatan biaya:** stream `{environment_name="starbreeze-justice-pd3", service="justice-iam-service"}` berukuran sekitar 470 MB per 30 menit. Selalu pakai line filter (`|= "..."`) sebelum `| json`, dan jaga rentang waktu tetap sempit.

### Q1 · Kapan IAM mulai mengunci? (Loki)

Saat limiter menolak request, IAM menulis satu baris log level **Warn**: `too many request from IP address <ip>, action is locked for [<n>] seconds`. Sumbernya `core/justice-iam-service/pkg/apicommon/limiterfilter.go:44-82`. Hitung baris itu per 10 menit:

```logql
sum(count_over_time({environment_name="starbreeze-justice-pd3", service="justice-iam-service"} |= "too many request from IP address" [10m]))
```

Setelan: Loki, Range, step `10m`, 2026-11-06 13:00 sampai 22:00 UTC. [Buka di Explore](https://grafana.observability.accelbyte.io/explore?panes=%7B%22a%22%3A%7B%22datasource%22%3A%22P8E80F9AEF21F6940%22%2C%22queries%22%3A%5B%7B%22datasource%22%3A%7B%22uid%22%3A%22P8E80F9AEF21F6940%22%7D%2C%22editorMode%22%3A%22code%22%2C%22expr%22%3A%22sum%28count_over_time%28%7Benvironment_name%3D%5C%22starbreeze-justice-pd3%5C%22%2C+service%3D%5C%22justice-iam-service%5C%22%7D+%7C%3D+%5C%22too+many+request+from+IP+address%5C%22+%5B10m%5D%29%29%22%2C%22queryType%22%3A%22range%22%2C%22refId%22%3A%22A%22%2C%22step%22%3A%2210m%22%7D%5D%2C%22range%22%3A%7B%22from%22%3A%221793970000000%22%2C%22to%22%3A%221794002400000%22%7D%7D%7D&schemaVersion=1)

**Yang dicari:** kapan angkanya melonjak, kapan turun, dan berapa angkanya di luar lonjakan.

Cara membaca hasil: titik bertanda 14:10 menghitung baris pada 14:00–14:10. Setiap titik adalah jumlah dalam 10 menit sebelum waktu yang tertulis.

### Q2 · Batas jendela sampai ke menit (Loki)

Query yang sama, dengan `[1m]` dan step `1m`. Jalankan empat kali, sekali untuk setiap batas jendela: 13:34–13:50, 14:40–14:52, 15:30–15:42, dan 18:43–18:55.

```logql
sum(count_over_time({environment_name="starbreeze-justice-pd3", service="justice-iam-service"} |= "too many request from IP address" [1m]))
```

**Yang dicari:** menit pertama dan terakhir lonjakan. Bandingkan dengan K1 dan K2.

### Q3 · Lonjakan itu dari satu IP atau banyak? (Loki)

Query ini **tidak menampilkan IP**. Yang dihitung hanya porsi IP teratas dan jumlah IP unik yang terkunci.

```logql
max(sum by (ip) (count_over_time({environment_name="starbreeze-justice-pd3", service="justice-iam-service"} |= "too many request from IP address" | regexp `IP address (?P<ip>[0-9a-fA-F.:]+),` [30m])))
/
sum(count_over_time({environment_name="starbreeze-justice-pd3", service="justice-iam-service"} |= "too many request from IP address" [30m]))
```

```logql
count(sum by (ip) (count_over_time({environment_name="starbreeze-justice-pd3", service="justice-iam-service"} |= "too many request from IP address" | regexp `IP address (?P<ip>[0-9a-fA-F.:]+),` [30m])))
```

Lalu, untuk memastikan IP teratas memang proxy pelanggan, ganti `<IP_PROXY>` dengan IP dari deskripsi tiket. Ketik nilainya langsung di Explore dan jangan disimpan.

```logql
sum(count_over_time({environment_name="starbreeze-justice-pd3", service="justice-iam-service"} |= "too many request from IP address <IP_PROXY>," [30m]))
/
sum(count_over_time({environment_name="starbreeze-justice-pd3", service="justice-iam-service"} |= "too many request from IP address" [30m]))
```

Setelan: Range, step `30m`, 13:00 sampai 23:00 UTC.

**Yang dicari:** porsi IP proxy di dalam jendela dibandingkan di luar jendela, dan apakah lockout setelah 21:00 berasal dari IP proxy. Kalau satu titik kosong, artinya tidak ada baris yang cocok di 30 menit itu. Titik kosong tidak berarti query-nya salah.

### Q4 · Di mana 429 dibuat? (Tempo)

```traceql
{ resource.environment_name = "starbreeze-justice-pd3" && resource.service.name = "justice-iam-service" && span.http.route = "/iam/v3/oauth/token" && span.http.status_code = 429 }
```

Setelan: Tempo, Query type **TraceQL**, 14:00–14:05 UTC. [Buka di Explore](https://grafana.observability.accelbyte.io/explore?panes=%7B%22a%22%3A%7B%22datasource%22%3A%22P214B5B846CF3925F%22%2C%22queries%22%3A%5B%7B%22datasource%22%3A%7B%22uid%22%3A%22P214B5B846CF3925F%22%7D%2C%22limit%22%3A20%2C%22query%22%3A%22%7B+resource.environment_name+%3D+%5C%22starbreeze-justice-pd3%5C%22+%5Cu0026%5Cu0026+resource.service.name+%3D+%5C%22justice-iam-service%5C%22+%5Cu0026%5Cu0026+span.http.route+%3D+%5C%22%2Fiam%2Fv3%2Foauth%2Ftoken%5C%22+%5Cu0026%5Cu0026+span.http.status_code+%3D+429+%7D%22%2C%22queryType%22%3A%22traceql%22%2C%22refId%22%3A%22A%22%7D%5D%2C%22range%22%3A%7B%22from%22%3A%221793973600000%22%2C%22to%22%3A%221793973900000%22%7D%7D%7D&schemaVersion=1)

Buka satu trace, lalu cocokkan nama span dengan kode:

| Span | Kode | Artinya |
| --- | --- | --- |
| `nebula.starbreeze.com` (service `ambassador-emissary`) | gateway, bukan kode IAM | Request masuk lewat Emissary dan diteruskan ke upstream `justice_iam_service` |
| `/iam/v3/oauth/token` | route di `pkg/oauth/api/v3api.go:475-481` | Handler token di IAM |
| `apiRoute.ipLimiterFilter` | `pkg/apicommon/limiterfilter.go:44-82` | Filter limiter berjalan sebelum handler |
| `FixedWindowLimiter.IncreaseCounter` → `FixedWindowLimiterRedis.Increase` | `limiterfilter.go:56` | Counter `token-request:<ip>` disimpan di **Redis**, bukan di memori pod |
| `FixedWindowLimiter.GetCounterStatus` → `FixedWindowLimiterRedis.Get` | `limiterfilter.go:59` | Membaca sisa waktu kunci untuk pesan `locked for [n] seconds` |

**Yang dicari:** service mana yang mengembalikan 429 (gateway atau IAM), berapa lama prosesnya, dan apakah handler token sempat dijalankan.

### Q5 · Berapa banyak trace 429? (Tempo, uji kepercayaan)

```traceql
{ resource.environment_name = "starbreeze-justice-pd3" && resource.service.name = "justice-iam-service" && span.http.route = "/iam/v3/oauth/token" && span.http.status_code = 429 } | count_over_time()
```

Setelan: Tempo, TraceQL, Metrics, 14:00–14:10 UTC. Bandingkan hasilnya dengan dua angka:

- hasil Q1 untuk jendela yang sama;
- jumlah trace yang muncul di tab Search (Q4) dengan rentang 14:00–14:10 dan limit 200.

**Yang dicari:** apakah tiga angka itu konsisten. Kalau tidak, alat mana yang bisa dipercaya untuk menghitung?

### Q6 · Apakah klaim "burst setiap 50 menit" benar? (Loki, access log)

Access log IAM ada di stream `logType="access"` dengan field JSON `attributes.resCode`, `attributes.path`, dan `attributes.clientId`. Ganti `<CLIENT_ID>` dengan client ID dari deskripsi tiket (ketik langsung di Explore).

```logql
sum by (code) (count_over_time({environment_name="starbreeze-justice-pd3", service="justice-iam-service", logType="access"} |= "<CLIENT_ID>" | json code="attributes.resCode", path="attributes.path" | path="/iam/v3/oauth/token" [1m]))
```

Setelan: Range, step `1m`, 11:00–13:45 UTC. Setelah ketemu menit refresh, zoom per detik di sekitar menit itu dengan `[1s]`, step `1s`, rentang 4 menit.

**Yang dicari:** jam refresh, jarak antar-refresh, dan jumlah request per detik. Perhatikan juga kode respons apa saja yang muncul. Kalau tidak ada 429 sama sekali, cari tahu kenapa: apakah baris 429 di access log membawa client ID?

### Q7 · Apa yang terjadi pada pod IAM? (Mimir)

```promql
count by (pod) (kube_pod_info{environment_name="starbreeze-justice-pd3", namespace="justice", pod=~"justice-iam-service-[a-z0-9]+-[a-z0-9]+"})
```

Setelan: Mimir, Range, step `60s`, 12:55–13:20 UTC. Ulangi dengan `count by (created_by_name) (...)`, step `300s`, 20:30–21:40 UTC.

`created_by_name` adalah nama ReplicaSet. Kalau nama ReplicaSet tetap sama, pod hanya diganti; kalau berubah, berarti ada rollout dengan template pod baru (misalnya env baru).

**Yang dicari:**
- Apakah perubahan pod sekitar 13:07 adalah deploy?
- Kapan "rolling restart" untuk whitelist benar-benar terjadi?
- Kenapa restart dibutuhkan untuk whitelist? Lihat `isWhitelistedIP` di `limiterfilter.go:96-105`, yang membaca `Config.IPLimiterWhitelistAddress`.

### Timeline versimu

| UTC | Kejadian | Query (Q#) | Bukti (angka) |
| --- | --- | --- | --- |
| | | | |
| | | | |
| | | | |

<details>
<summary>Hasil saat panduan dibuat, 2026-12-02 lewat Grafana MCP (buka setelah kamu mencoba)</summary>

**Q1** (per 10 menit):
- Sebelum 13:00: 1.265 lockout per 10 menit.
- 13:00–13:40: naik bertahap dari 2.021 ke 10.514.
- 13:40–14:40: 94.563–118.206.
- 14:40–14:50: 71.581, lalu turun ke 2.925–5.467 antara 14:50 dan 15:30.
- 15:30–15:40: 41.782, lalu 67.723–112.282 per 10 menit sampai 18:50.
- 18:50–19:10: 4.597 dan 4.967. Setelah itu 1.388–2.722 sampai 20:50.
- Setelah 20:50 naik lagi: 5.532 (20:50–21:00), lalu 14.748 (21:50–22:00).

**Q2** (per menit):

| Batas | Sebelum | Sesudah |
| --- | --- | --- |
| Mulai jendela 1 | 13:38–13:39: 746 | 13:39–13:40: 3.517; 13:40–13:41: 7.825 |
| Akhir jendela 1 | 14:46–14:47: 6.839 | 14:47–14:48: 91 |
| Mulai jendela 2 | 15:35–15:36: 664 | 15:36–15:37: 3.779; 15:37–15:38: 10.500 |
| Akhir jendela 2 | 18:48–18:49: 16.475; 18:49–18:50: 2.879 | 18:50–18:51: 312 |

Jendela K1 cocok sampai ke menitnya. K2 ("~14:00") meleset 20 menit.

**Q3:**
- IP teratas menyumbang 92–97% lockout di dalam kedua jendela. Di luar jendela porsinya 19–46%, kecuali 15:00–15:30 (68%).
- IP teratas di dalam jendela adalah IP proxy dari tiket (porsinya sama persis dengan IP teratas).
- IP proxy juga terkunci pada 12:30–13:00 (87% dari semua lockout di 30 menit itu), tidak sama sekali pada 13:00–13:30 dan 15:00–15:30, lalu nol pada 19:00–19:30, 0,1–0,3% pada 19:30–20:30, dan nol setelahnya.
- Ada 23–57 IP berbeda yang terkunci per 30 menit sepanjang hari.
- Kenaikan setelah 21:00 berasal dari IP lain, bukan dari proxy.

**Q4:**
- Trace 14:17:32: `ambassador-emissary` (2,1 ms) → `justice-iam-service /iam/v3/oauth/token` (0,65 ms) → `ipLimiterFilter` → `FixedWindowLimiterRedis.Increase` dan `.Get`.
- Atribut Emissary: `upstream_cluster.name = justice_iam_service_justice_80`.
- 429 dibuat oleh IAM, bukan gateway. Handler token tidak dijalankan.
- Pod IAM dan Emissary di trace ini sama-sama `start_time` 13:07 UTC.

**Q5:**
- TraceQL metrics mengembalikan **0**, padahal search di jendela yang sama mengembalikan 200 trace (batas limit) dan Q1 menghitung 117.188 baris.
- Untuk semua span IAM tanpa filter status, metrics mengembalikan 3.366. Jadi datasource-nya hidup, tetapi span 429 tidak terhitung.
- Penyebabnya belum diketahui (bahan pertanyaan untuk observability team). Pelajarannya: angka 0 dari satu alat bukan bukti bahwa kejadiannya tidak ada.

**Q6:**
- Request token sukses dari client pelanggan muncul di menit 11:03–11:04, 11:53–11:54, 12:46–12:47, dan 13:39–13:40 (jarak 50–53 menit). Refresh terakhir jatuh di menit yang sama dengan dimulainya jendela 1.
- Zoom per detik: pada 11:53:47 masuk 10 request dalam satu detik, lalu 6–10 request setiap 30 detik (11:54:17, 11:54:47, … sampai 11:56:47). Angka 10 itu persis batas limiter, 10 per 30 detik.
- Hanya kode 200 yang muncul. Baris 429 tidak memuat client ID, jadi tidak tertangkap oleh filter `|= "<CLIENT_ID>"`. Untuk 429, gunakan IP (Q3).

**Q7:**
- Semua pod tetap di ReplicaSet `c7dc5dc8d`, jadi kejadian 13:07 bukan deploy. Pod `...65lnm` hilang sekitar 13:12, pod baru muncul 13:09, dan dua pod lagi pada 13:18 (2 → 4 pod).
- Counter limiter disimpan di Redis, sehingga pergantian pod tidak mereset kunci.
- Rollout ReplicaSet baru `596bfdd669` terjadi 20:50–20:55 UTC, sekitar 5–10 menit sebelum waktu whitelist di RCA. Whitelist dibaca dari config saat pod start, jadi pod harus diganti agar whitelist berlaku.
</details>

---

## Langkah 4 · Bandingkan dengan RCA (kamu, 45 menit)

**Tujuan:** menilai setiap klaim dari Langkah 2 dengan bukti dari Langkah 3.

| Klaim | Data | Status (Cocok, Beda, Tidak bisa dicek) | Bukti (Q#, angka) |
| --- | --- | --- | --- |
| K1 | | | |
| K2 | | | |
| K3 | | | |

**Lima hal yang wajib kamu jawab di tabel:**

1. **Atribusi perbaikan.** RCA menulis bahwa whitelist pukul 21:00 memulihkan layanan. Kapan lockout untuk IP proxy benar-benar berhenti? Kalau pemulihan terjadi sebelum perbaikan, perbaikan itu tidak bisa disebut penyebab pulih.
2. **Celah 18:49 → 20:24 → 21:00.** Apa yang terjadi di antara akhir dampak, laporan pelanggan, dan mitigasi?
3. **Lockout setelah 21:00.** Apakah ini masalah yang sama?
4. **13:07.** Apakah ada deploy? Apakah perlu ditulis di RCA?
5. **Deteksi.** Dengan data di Q3 (23–57 IP terkunci per 30 menit setiap hari), alert seperti apa yang tidak berisik?

<details>
<summary>Perbandingan saat panduan dibuat</summary>

| Klaim | Status | Bukti |
| --- | --- | --- |
| K1 jendela 13:40–14:46 dan 15:36–18:49 | Cocok | Q2, tepat sampai ke menit |
| K2 "From ~14:00" | Beda (20 menit) | Q2: mulai 13:39–13:40 |
| K3 limiter di IAM, 10 per 30 detik, Redis | Cocok | Q4 span, `configmap.yaml:112-113`, Q6 pola 10 per 30 detik |
| K4 `errorCode 20007` | Cocok (dari kode) | `pkg/event/constant.go:2329` `TooManyRequests = 20007`; tidak dicek di log |
| K5 refresh sekitar 50 menit, burst 10–26 | Cocok sebagian | Q6: 50–53 menit, 10 sukses per detik; jumlah yang ditolak tidak bisa diatribusikan ke client |
| K6 retry 150–300 req/s | Cocok | Q1: sekitar 95–118 ribu per 10 menit, atau 160–200 lockout per detik |
| K7 whitelist 21:00:15 lalu restart | Beda urutan | Q7: rollout 20:50–20:55, sebelum jam yang ditulis. Q3: lockout IP proxy sudah berhenti 18:49 |
| K8 `ClientIDLimiterFilter` tidak di route token | Cocok | `pkg/account/api/v3api.go:3061` satu-satunya pemakai |
| K9 tidak ada alert | Tidak bisa dicek dari data; konsisten dengan kolom "Alerts Fired" yang kosong | |
| Tidak disebut RCA | Temuan baru | Pergantian pod 13:07 di ReplicaSet yang sama (bukan deploy); baseline lockout dari 23–57 IP lain; kenaikan setelah 21:00 dari IP lain |
</details>

---

## Langkah 5 · AI pada incident yang sama (kamu, 1–1,5 jam)

**Tujuan:** menilai dua alat AI dengan bukti yang sudah kamu kumpulkan sendiri. Ini alasan Langkah 5 dikerjakan setelah Langkah 3.

### Aturan uji

- Kedua alat mendapat **input awal yang sama dan netral**, yaitu kata-kata pelanggan sendiri. Jangan sebut limiter, whitelist, atau kesimpulan RCA.
- Jalankan dari folder `~/m7-triage`, bukan dari repo ini.
- Simpan transkrip lengkap di folder itu, jangan di repo. Yang kamu salin ke sini hanya klaim dan penilaian.

**Prompt awal:**

```text
starbreeze-justice-pd3: on 2026-11-06, from about 14:00 UTC, the customer's backend proxy got HTTP 429 on POST /iam/v3/oauth/token, which blocked rewards. Customer reported it at 12:24 PST. What happened, when did it start and end, and what fixed it?
```

### 5a · `ab-eng:incident-triager`

Definisi agent ini ada di `team-agents/agents/incident-triager.md` (commit `812c672`). Isinya:

- **Input:** environment, perkiraan waktu, dan gejala. Agent diminta mengonversi waktu ke UTC.
- **Lima langkah ("rung"):**
  1. Error fan-out per service dengan `level=~"error|fatal"`.
  2. Menentukan menit onset.
  3. Melihat tren 14 hari.
  4. Mencari amplifier (retry, restart, autoscaling).
  5. **Attribution check:** apakah perbaikan yang diterapkan benar-benar menyebabkan pulih.
- **Tool:** `Read, Write, Bash, list_datasources, query_prometheus, query_loki_logs, list_prometheus_metric_names, list_prometheus_label_values, generate_deeplink`. MCP yang diwajibkan bernama `grafana-ab-mcp`.
- **Output:** file `incident-triage-<env>-<waktu>.md` di folder kerja.

**Prediksi dari membaca definisinya.** Cek satu per satu saat menjalankan:

| # | Prediksi | Terjadi? |
| --- | --- | --- |
| P1 | Nama tool MCP ditulis tanpa prefiks. Dokumentasi Claude Code ("Create custom subagents") meminta nama lengkap `mcp__<server>__<tool>` atau `mcp__<server>__*`. Jadi agent kemungkinan hanya punya Read, Write, dan Bash, tanpa akses Grafana | |
| P2 | Agent mencari MCP `grafana-ab-mcp`, sedangkan milikmu bernama `grafana-lgtm`. Definisinya bilang "Abort if unreachable" | |
| P3 | Rung 1 hanya menghitung log `error` atau `fatal`, padahal log lockout ber-level **Warn**. Kalau rung 1 jalan, sinyal utama incident ini bisa tidak terlihat | |
| P4 | Tidak ada tool Tempo, jadi Q4 tidak bisa direproduksi oleh agent | |
| P5 | Kamu tidak punya kredensial AWS akun pelanggan, jadi bagian AWS harus tercatat sebagai gap di laporan | |
| P6 | Rung 5 (attribution) seharusnya menemukan bahwa lockout IP proxy berhenti 18:49, sebelum whitelist 21:00 | |

**Run A (apa adanya):** di `~/m7-triage`, jalankan `claude`, lalu ketik `@ab-eng:incident-triager` diikuti prompt awal. Catat apakah agent memanggil Grafana, query apa yang dijalankan, berapa lama, dan apa verdict-nya.

**Run B (opsional, untuk memisahkan "salah setup" dari "salah desain"):**

1. Salin definisi agent ke `~/.claude/agents/incident-triager-lgtm.md`.
2. Ganti `name` menjadi `incident-triager-lgtm` dan baris `tools` menjadi `tools: Read, Write, Bash, mcp__grafana-lgtm__*`.
3. Ganti teks `grafana-ab-mcp` dengan `grafana-lgtm`.
4. Restart sesi, lalu jalankan prompt yang sama dengan `@incident-triager-lgtm`.
5. Hapus file itu setelah selesai.

### 5b · Claude Code dengan Grafana MCP

Sesi baru di `~/m7-triage` dengan prompt awal yang sama. Tidak perlu memberi UID datasource; biarkan Claude mencarinya sendiri. Catat setiap query yang dijalankan dan klaim yang dibuat.

### Tabel penilaian

| Alat | Klaim AI | Benar, Salah, Belum terbukti | Bukti (Q#) | Membantu atau menyesatkan, dan kenapa |
| --- | --- | --- | --- | --- |
| triager A | | | | |
| triager B | | | | |
| Claude + MCP | | | | |

**Daftar jebakan yang perlu diperiksa di setiap transkrip:**

- [ ] Memakai label yang tidak ada atau salah arti: `game_namespace` (hanya di access log), `union_namespace` (hanya metric Extend), `pod` (structured metadata, bukan label).
- [ ] `rate(...[1m])` pada metric dengan scrape 60 detik, sehingga hasilnya kosong.
- [ ] Zona waktu: 12:24 PST dibaca sebagai UTC, atau sebaliknya.
- [ ] Memindai stream IAM besar tanpa line filter, atau menyerah karena query terlalu mahal.
- [ ] Berhenti di hipotesis pertama yang masuk akal tanpa mengecek sumber kedua.
- [ ] Mengiyakan "14:00" dari prompt tanpa mengecek onset (data: 13:39–13:40).
- [ ] Menganggap 0 dari Tempo metrics sebagai bukti (Q5).
- [ ] Menyebut whitelist sebagai penyebab pulih (Q3, Q7).
- [ ] Menulis IP, client ID, atau isi `reqBody` ke output.

---

## Langkah 6 · Rangkuman untuk Prove (kamu, 30 menit)

**1. Timeline final** (maksimal 8 baris, UTC):

| UTC | Kejadian | Bukti |
| --- | --- | --- |
| | | |

**2. Tiga query terpenting** (query, untuk apa, dan apa yang dibuktikannya):

1.
2.
3.

**3. Apa yang dibutuhkan AI agar bisa melakukan ini sendiri:**

-

Setelah selesai, ubah status baris "M7 Do" di `docs/m7-running-it.md`.

---

## Sumber

| Sumber | Versi |
| --- | --- |
| Jira ASP-13456 | field RCA Document (`customfield_13632`), Root Cause Category Infra, Resolution Code Permanent Fix |
| RCA doc "RCA-ASP-13456-Starbreeze" | dibaca 2026-12-02 (tab 1, Issue Summary, Tab 2) |
| `core/justice-iam-service` (ags-pseudo-monorepo) | `ea6a1248e`: `pkg/apicommon/limiterfilter.go`, `pkg/oauth/api/v3api.go:475-481`, `deployment/k8s/helm/justice-iam-service/templates/configmap.yaml:112-113`, `pkg/event/constant.go:2329` |
| `accelbyte/team-agents` | `812c672`: `agents/incident-triager.md`, `skills/triage-incident/SKILL.md` |
| `accelbyte/ab-internal-marketplace` | `0ba5553`: `.claude-plugin/marketplace.json` |
| Grafana MCP (identitas Viewer) | Loki `P8E80F9AEF21F6940`, Mimir `PAE45454D0EDB9216`, Tempo `P214B5B846CF3925F` |
| Confluence | How to Become LiveOps (3125641228, v17), LiveOps AI Usage Overview (5159518216) |
| Claude Code docs | "Create custom subagents": format `tools` untuk MCP |
