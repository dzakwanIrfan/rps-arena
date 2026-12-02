# M7 · Running it

Checklist untuk menyelesaikan M7 New Engineer Program. Tracker: Notion → database **Checklist**, item M7 di kolom `Dzakwan`.

**Goal M7:** investigate a production problem, read-only, with the tools LiveOps uses.

## Status

| Item | Tipe | Isi | Status |
| --- | --- | --- | --- |
| Persiapan | Setup | Grafana MCP (`grafana/mcp-grafana`, `--disable-write`, service account Viewer) terdaftar di scope user | terverifikasi 2026-12-01: Loki, Mimir, Tempo sehat |
| M7.1 | Learn | LGTM stack: label Loki, structured metadata, `game_namespace` (hanya access log di Loki) dan `union_namespace` (hanya metric Extend), retensi, sampling trace, scrape interval | materi siap 2026-12-01 (Bab 2) |
| M7.2 | Learn | Incident Management Handbook: Sev 1/2/3, tiga peran, status ASP, Log Incident Action, milestone `/sm-incident-milestone`, Incident Summary vs Issue Summary vs RCA | materi siap 2026-12-01 (Bab 4) |
| M7.3 | Learn | Kerja LiveOps sehari-hari (pengganti "LiveOps Process Onboarding" yang tidak ada), jalur alert (Grafana → JSM Ops → Slack, rule di Git), triage Alert Trace Analyzer | materi siap 2026-12-01 (Bab 5-6) |
| M7 Do | Do | Bangun ulang incident tertutup di Grafana (Loki + Tempo + Mimir); bandingkan dengan RCA; coba `ab-eng:incident-triager` dan Grafana MCP | selesai 2026-12-02 (tabel AI dan Prove terisi; triager gagal tanpa query, Claude + Grafana MCP dinilai): [m7-do.md](m7-do.md), incident ASP-13456 (429 token IAM, 6 Nov 2026). Shadow shift diganti observasi pasif (opsional). Semua query sudah diverifikasi lewat Grafana MCP. `incident-triager` ada di plugin `ab-eng@ab-internal-marketplace` (Bitbucket) |
| M7 Prove | Prove | Timeline + query + "apa yang AI butuhkan" | draft Confluence [07. The Incident Rebuilt (ASP-13456)](https://accelbyte.atlassian.net/wiki/spaces/AI/pages/5275582487) (English, 2026-12-02), di folder yang sama dengan M5/M6; 4 grafik Remix (Q1, Q2, Q3, Q5) dari hasil MCP + link "Open in Explore". Menunggu publish oleh user |
| Meet | Meet | LiveOps | dilewati (keputusan user 2026-12-02: tanpa menghubungi karyawan lain) |

## Materi

| Artifact | Isi |
| --- | --- |
| [Membangun Ulang Satu Incident](https://claude.ai/artifact/XsRngcYCJPfAmQzS6M62ET) | **Mulai di sini.** Satu cerita (sekitar 25 menit, versi 2): incident deploy Dreamhaven 14 Juli 2026 dibangun ulang dari Grafana, proses incident, alert LiveOps, dan perbandingan klaim post-mortem (hasil investigasi AI) dengan data. Tabel rangkuman = jawaban Prove |
| [m7-do.md](m7-do.md) | Panduan Do ringkas untuk incident ASP-13456: baca RCA, lima query Grafana dengan hasil yang diharapkan, RCA vs data, uji dua alat AI, rangkuman Prove |

## Contoh berjalan

Post-mortem "DH Production Deployment, 2026-07-14" (Confluence 4977328166, v1). Timeline setelah dicek ulang lewat Grafana MCP (UTC; 08:00 UTC = epoch 1784016000):

| UTC | Kejadian | Bukti |
| --- | --- | --- |
| 07:04-07:09 | Enam menit tanpa `OnDSStatusChanged`, sebelum deploy | `sum(increase(ab_session_event_sent_total{environment_name="dreamhaven-justice-prod",message_topic="OnDSStatusChanged"}[2m]))` |
| 07:15-07:16 | Fleet Commander (`86794cb8ff`→`5ccccd5949`), Session (`f668559f7`→`6b9978c458`), Lobby (`69d5f47bb9`→`69d4b4dbb`) berganti pod | `count by (pod) (...)` step 60s |
| 07:17-07:20 | Empat menit tanpa notifikasi; tidak bisa dibedakan dari trafik sepi | grafik di hub; log "rebalance/partition/consumer": 0 baris |
| 07:00-07:40 | Error baru "terminate game session custom grpc" (11) | `sum by (msg) (count_over_time({...level="error"} \| json ...))`, dibandingkan 06:40 dan kemarin |
| 07:30-08:00 | 5xx Lobby 56 | `increase(response_total{status_code=~"5.."}[30m])` |
| 12:00-12:20 | Rollback: Session `77bb8569bc` lalu `6b9978c458`, FC `86794cb8ff` | `count by (pod) (...)` |

Post-mortem menulis deploy 08:00-08:15, gap 08:04-08:08, rollback 11:23-11:44, dan urutan ReplicaSet Lobby terbalik. Query `rate(...[1m])` di appendix tidak mengembalikan data karena scrape 60 detik.

## Sumber terkunci

| Sumber | Versi |
| --- | --- |
| `ags-pseudo-monorepo` | `9495e22` |
| RPS Arena | `1d2dff8` |
| Grafana MCP | identitas Viewer; datasource Mimir `PAE45454D0EDB9216`, Loki `P8E80F9AEF21F6940`, Tempo `P214B5B846CF3925F` |
| `core/justice-iam-service` (Do) | `ea6a1248e` |
| `accelbyte/team-agents` / `ab-internal-marketplace` (Do) | `812c672` / `0ba5553` |
| Jira ASP-13456 (Do) | field RCA Document (`customfield_13632`), dibaca 2026-12-02 |

File monorepo yang dipakai (di bawah `observability/internal-observability-lgtm/`): `clusters/accelbyte-observability-us-east-2-prod/workloads/lgtm-stack-loki/values.yaml` (label L140-216, retensi 4320h L126), `.../lgtm-stack-tempo/values.yaml:69` (2160h), `platforms/workloads/opentelemetry-collector-edge/v2/components/opentelemetry-gateway/traces-sampled/relay-sampled.yaml` (tail sampling L131-212), `grafana-alerts/LiveOps/LoginErrorRate.yaml`.

Confluence (dibaca 2026-12-01): space IMH: Live Incident Response Steps (2959638917), Roles (2959639228), Incident Severity Decision Tree (3622731814), New Incident Workflow (3628073056), Incident Communicator Onboarding and FAQ (2958953050), Logging Incident Action (4163895299), Incident Milestones (3429662835), LiveOps Process: Alert Trace Analyzer Triage (5205458961), How to connect Claude Code to our Grafana instances via MCP (4941774919), Incident Summary Guidelines (2989129845), How to Become LiveOps (3125641228). Space IM: LiveOps Alert Routing (3636297922), LiveOps 2025 End of Year Onboarding Recap (4433379360).

## Pertanyaan terbuka (tidak wajib, tidak ditanyakan)

1. Post-mortem menulis "Severity: P2". Di handbook, P2 hanya prioritas alert (warning); severity incident adalah Sev 1/2/3 (Sev 2 = P1). Apakah incident ini tercatat di ASP, dan dengan severity apa?
2. Timeline post-mortem meleset sekitar 50 menit dari data pod. Apakah koreksi seperti ini dikirim ke penulisnya, dan lewat jalur apa? (Tidak ada yang ditulis ke Confluence dari sini.)
3. Apakah consumer lag Kafka untuk topic DS status sekarang sudah dikumpulkan?
4. ~~Apa `ab-eng:incident-triager` dan di mana mendapatkannya?~~ Terjawab 2026-12-02: plugin `ab-eng@ab-internal-marketplace` (Bitbucket `accelbyte/team-agents`). Pertanyaan lanjutan: agent itu mewajibkan MCP bernama `grafana-ab-mcp` dan menulis nama tool MCP tanpa prefiks. Nama dan setup MCP apa yang dipakai tim LiveOps?
5. Program menyebut `union_namespace` sebagai label Loki. Di konfigurasi, label ini hanya ada di metric Extend. Apakah program perlu diperbarui?
6. Channel alert yang benar `#alerts-liveops-critical` (halaman routing) atau `#liveops-alert-critical` (How to Become LiveOps)?
7. Bisakah ikut satu shift LiveOps, termasuk end-of-shift sync, untuk melihat triage Alert Trace Analyzer?
8. (ASP-13456) Kenapa tidak ada alert untuk 429 di `/iam/v3/oauth/token`? Data menunjukkan 23-57 IP terkunci per 30 menit setiap hari, jadi alert pada total 429 akan berisik. Apakah alert per IP atau per porsi IP teratas pernah dipertimbangkan?
9. (ASP-13456) Lockout untuk IP proxy berhenti 18:49 UTC, sekitar dua jam sebelum whitelist (rollout ReplicaSet baru 20:50-20:55). Apa yang terjadi pukul 18:49?
10. (Observability) TraceQL metrics `count_over_time()` untuk span 429 di `justice-iam-service` mengembalikan 0 pada 6 Nov 14:00-14:10, padahal search menemukan lebih dari 200 trace di jendela yang sama. Apakah metrics hanya menghitung sebagian block?
11. (IAM/keamanan) Route `POST /iam/v3/oauth/token` hanya menyamarkan `password,refresh_token,client_secret` di access log (`pkg/oauth/api/v3api.go:477`), sehingga `code` dan `code_verifier` tersimpan apa adanya di Loki. Route token platform menyamarkan `code_verifier`. Apakah ini disengaja?

## Catatan

- Program menyebut halaman "LiveOps Process Onboarding"; halaman dengan judul itu tidak ada. Bab 5 hub dirangkum dari "How to Become LiveOps" (3125641228) dan "LiveOps 2025 End of Year Onboarding Recap" (4433379360).
- "Incident Summary" (internal, metrik Time To, 2989129845) dan "Issue Summary" (untuk pelanggan, dulu Incident Report, 3628073056) adalah dua dokumen berbeda.
- `{union_namespace="dzakwan"}` ada di Mimir (`foundations-justice-internal`): metric CSM egress dan `custom_extend_metrics:aws_sqs_*` dari app Extend M5.
- Halaman depan Incident Management Handbook (2901279198) kosong; isi ada di halaman anak.
- README repo observability menulis scrape default 30 detik; data menunjukkan 60 detik untuk job `k8s/services/annotated`.
- Panduan Grafana MCP di Confluence masih menyebut Grafana Cloud yang sudah pensiun.
- Trace 14 Juli sudah hilang (retensi Tempo 90 hari). Karena itu Do memakai ASP-13456 (6 Nov 2026); trace-nya aman sampai sekitar 4 Feb 2027.
- Incident tertutup yang punya RCA bisa dicari lewat JQL `project = ASP AND issuetype = "Incident Ticket" AND cf[13632] is not EMPTY`. RCA berbentuk Google Doc; post-mortem di Confluence jarang. Plugin Grafana Incident/OnCall tidak terpasang di Grafana observability (404).
- Tidak ada dashboard, alert, tiket, atau halaman Confluence yang diubah. Access log berisi IP dan userId pemain; nilai itu tidak dimuat di materi.
