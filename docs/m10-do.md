# M10 Do · ags-assistant lokal, satu eval case, satu skill, satu PR

Tugas Do dari program: *Run ags-assistant locally with one projectconfig project. Write one new eval case for it. Write one Claude Code skill that encodes something you learned in weeks 1–9.*

Prove M10 yang menyusul: *A sketch of how the AI tools connect, and your skill and eval in a PR.* Karena itu eval dan skill di Do ini ditulis untuk repo tim (ags-assistant) dan berakhir di satu PR, bukan latihan di repo pribadi.

## Kenapa Do ini ada

Goal M10: *know every AI tool we run: how it is built, who uses it, how it fails, and how it is kept safe.* Di Learn kamu membaca tool-tool itu. Di Do kamu memegang tiga hal yang dipakai tim AI setiap hari:

| Bagian | Yang kamu buktikan | Pelajaran Learn yang dipakai |
| --- | --- | --- |
| A · Jalankan ags-assistant | Satu prompt lewat pipeline asli: API → main processor (`query()` Claude Agent SDK) → internal MCP → jawaban + session log + biaya | M10.1a-d, M10.6b, M10.6c |
| B · Eval case | Satu kasus promptfoo yang gagal kalau agent menjawab dari ingatan, bukan dari file docs | M10.1b, M10.3d (trust), M10.6a |
| C · Skill | Pelajaran minggu 8 (quality dan evals) plus jebakan yang kamu temui di A dan B, dikemas supaya Claude Code di repo ini menulis eval dengan benar | M8 (evals), M10.4e (content tree → skill) |
| D · PR | B dan C masuk satu PR ke ags-assistant, siap direview | M6 (how code ships) |

Hasil tiap bagian ditulis di tabel bukti (A7, B5, C4, D3). Empat tabel itu bahan Prove M10.

## Yang dipilih

- **Project: `ags-docs-search`.** Project ini paling kecil yang tetap memakai pipeline lengkap: hanya main processor, satu internal MCP (`worktree-tools`), tool read-only (`Read`, `Grep`, `Glob`), tanpa Grafana, Jira, atau MCP dari database. Data yang dibacanya (repo docs AccelByte) sudah ada di laptop kamu.
- **Model: Bedrock lewat profile `code-reviewer-agent-dev`.** Profile IAM Roles Anywhere ini sudah ada di `~/.aws/config`. Role-nya ada di akun yang sama dengan role inference ags-assistant (us-east-2). Panggilan uji "Reply OK" ke `us.anthropic.claude-sonnet-5` sudah berhasil pada 2026-12-08.
- **Eval: DOCS-01** untuk `ags-docs-search`, dengan jawaban acuan dari file docs.
- **Skill: `add-promptfoo-eval`** di `.claude/skills/` ags-assistant. Repo itu sudah punya empat skill repo (`run-test-playbook`, `decision-log`, dan dua lainnya), jadi ini mengikuti pola yang ada.
- **PR: satu PR ke ags-assistant**, branch `feat/docs-search-eval-skill` tanpa tiket, sama seperti `feat/alert-scoring-skill` yang pernah di-merge (keputusan kamu 2026-12-08).

Kenapa skill ini, dan bukan skill tentang error AGS: skill di repo tim dipakai orang yang bekerja di repo itu. Orang yang mengerjakan ags-assistant sering menambah eval (riwayat commit: `test(promptfoo): add sanitize marker opt-out eval`, `test(promptfoo): add ags-support JIRA framing A/B eval`). Padahal `tests/promptfoo/README.md` sudah usang: README itu menyebut `promptfooconfig.yaml`, `projects.yaml`, `incident-scenarios.yaml`, dan `simple-provider`, yang tidak dipakai lagi. Konvensi yang benar tersebar di sembilan config. Ditambah jebakan yang kamu temui sendiri di A6 (ToolSearch selalu pertama, session anak, `dist/` harus di-build), itu pengetahuan yang belum tertulis di satu tempat.

Kenapa PR ini aman untuk repo:

- Isinya aditif: dua file eval, satu baris `package.json`, satu folder skill. Tidak ada yang menyentuh `src/`.
- Tidak ada CI yang menjalankan promptfoo. Jest hanya mengambil `*.test.ts` (`jest.config.js`), dan image test hanya mengecualikan `tests/promptfoo/output`.
- Merge butuh review. Sebelum di-merge, PR tidak mengubah apa pun di `main`.
- Skill hanya dimuat di sesi Claude Code yang dibuka di repo itu. Risiko satu-satunya adalah `description` yang terlalu luas, dan itu diuji di C3.

Jadwal (semua selesai sebelum makan siang):

| WIB | Apa |
| --- | --- |
| 08:30-09:30 | Bagian A (selesai 2026-12-08) |
| 09:30-10:15 | Bagian B |
| 10:15-10:45 | Bagian C |
| 10:45-11:15 | Bagian D, cleanup |

"Selesai hari ini" berarti PR terbuka dengan hasil run di deskripsinya. Merge tergantung reviewer.

Biaya model: satu prompt docs search sekitar $0,23 di Sonnet 5 (A6). Total A6 + tiga run eval di bawah $1,5.

## Aturan

- Claude tidak membaca atau menulis file `.env` ags-assistant. Kamu yang membuatnya di editor.
- Password admin lokal dibaca dengan `read -s`, tidak diketik di command line dan tidak masuk history.
- Tidak ada perintah yang menulis ke AWS atau AGS. Satu-satunya tulisan ke remote adalah `git push` branch `feat/docs-search-eval-skill` di Bagian D, yang kamu jalankan sendiri.
- Isi `~/.aws/config` (path sertifikat) tidak disalin ke catatan bukti atau deskripsi PR.

## Peta tempat

| Apa | Di mana |
| --- | --- |
| ags-assistant | `~/projects/ags-pseudo-monorepo/extend/ags-assistant` (`main` = `4fb4b084` saat run) |
| Repo docs | `~/projects/ags-pseudo-monorepo/ags-docs/accelbyte-documentation` (`697f2aecb`, 5.845 file, ±300 MB) |
| Folder lokal baru | `~/ags-local/repo` (REPO_BASE_PATH), `~/ags-local/workspaces` (PROJECT_WORKSPACE_PATH), `~/ags-local/attachments` |
| Server lokal | `http://localhost:3000` (port 3000 kosong; RPS Arena memakai 5173 dan 3001) |
| Eval | `tests/promptfoo/promptfooconfig-ags-docs-search.yaml`, `tests/promptfoo/test-cases/ags-docs-search.yaml` |
| Skill | `.claude/skills/add-promptfoo-eval/SKILL.md` (di ags-assistant) |

---

## Bagian A · Jalankan ags-assistant lokal

### A1 · Cek Bedrock (2 menit)

```bash
aws bedrock-runtime converse --profile code-reviewer-agent-dev --region us-east-2 \
  --model-id us.anthropic.claude-sonnet-5 \
  --messages '[{"role":"user","content":[{"text":"Reply OK"}]}]' \
  --query '[output.message.content[?text].text | [0], usage.totalTokens]' --output text
```

Harapan: `OK	15` (angka token bisa berbeda). Query mengambil blok teks pertama, bukan `content[0]`: kadang model mengirim blok lain lebih dulu, dan `content[0].text` lalu tercetak `None` (2026-12-08: `None	52`). `None` berarti panggilan tetap berhasil; yang menandakan gagal hanya `AccessDeniedException`. Kalau `AccessDeniedException`, role kamu tidak boleh memanggil model itu. Berhenti di sini dan catat pesan error-nya, karena tanpa akses model Bagian A dan B tidak bisa jalan.

### A2 · Install dan build (10 menit)

```bash
cd ~/projects/ags-pseudo-monorepo/extend/ags-assistant
npm ci
npm run build
```

`npm ci` memasang versi persis dari `package-lock.json`, termasuk `@anthropic-ai/claude-agent-sdk` ^0.3.198 dan `promptfoo`. `npm run build` membuat `dist/`. Bagian B butuh `dist/`, karena provider eval memuat `dist/service/ai.js`.

### A3 · Siapkan folder repo (5 menit)

Tool `get_doc_repo_path` selalu menjawab `${REPO_BASE_PATH}/documentation/accelbyte-documentation/master` (`src/internaltools/worktree.ts:336`). Folder itu harus berisi checkout repo docs.

```bash
mkdir -p ~/ags-local/repo/documentation/accelbyte-documentation ~/ags-local/workspaces
git -C ~/projects/ags-pseudo-monorepo/ags-docs/accelbyte-documentation \
  worktree add --detach ~/ags-local/repo/documentation/accelbyte-documentation/master HEAD
ls ~/ags-local/repo/documentation/accelbyte-documentation/master/docs/docs-ags | head -3
```

Kenapa worktree dan bukan symlink: pengecekan `readPaths` memakai `fs.realpathSync` (`src/security/readpaths.ts:41,69`). Symlink akan di-resolve ke `~/projects/...`, di luar folder yang diizinkan, lalu ditolak. Worktree juga cara yang sama dengan produksi (M10.1d): satu folder per branch atau versi, di bawah `{REPO_BASE_PATH}/{category}/{repo}/{branch}`.

### A4 · Tulis `.env` (5 menit)

Buat file `.env` baru di folder ags-assistant dengan editor kamu. Jangan menyalin `.env.example` utuh (601 baris, banyak fitur yang tidak dipakai). Ganti `<kamu>` dengan nama folder home kamu.

```dotenv
CLAUDE_CODE_USE_BEDROCK=1
AWS_REGION=us-east-2
AWS_PROFILE=code-reviewer-agent-dev
ANTHROPIC_MODEL=us.anthropic.claude-sonnet-5

PROJECT_WORKSPACE_PATH=/home/<kamu>/ags-local/workspaces
REPO_BASE_PATH=/home/<kamu>/ags-local/repo/
ALLOWED_PROJECT_IDS=ags-docs-search

PORT=3000
DATABASE_TYPE=sqlite
DATABASE_PATH=./data/incidents.db
ADMIN_USERNAME=admin
ADMIN_PASSWORD=<isi sendiri>
ATTACHMENT_TMP_BASE=/home/<kamu>/ags-local/attachments
```

Lalu tambahkan key enkripsi tanpa menampilkannya di layar, dan buat folder attachment:

```bash
cd ~/projects/ags-pseudo-monorepo/extend/ags-assistant
node -e "process.stdout.write('AGS_IAM_ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('hex') + '\n')" >> .env
mkdir -p ~/ags-local/attachments && chmod 700 ~/ags-local/attachments
```

Arti tiap baris:

- `AGS_IAM_ENCRYPTION_KEY` mengenkripsi field rahasia di database (AES-256-GCM, `src/util/fieldencryption.ts`). Server memeriksanya setiap startup, bahkan saat database kosong (`src/api/server.ts:2504-2520`). Tanpa key ini, startup berhenti dengan `STARTUP FAILED` (2026-12-08). Untuk lokal cukup key acak sekali pakai. Jangan dipakai ulang di tempat lain.
- `ATTACHMENT_TMP_BASE` menentukan folder tempat lampiran ditulis. Tanpa variabel ini, server memakai default produksi `/home/ab/...` dan menulis peringatan di log.

- `ANTHROPIC_API_KEY` sengaja tidak ada. Startup gate (`src/index.ts:41-64`) menerima Bedrock + `AWS_PROFILE` sebagai pengganti.
- `AWS_PROFILE` lolos ke subprocess SDK lewat allowlist env (`buildSdkSubprocessEnv`, M10.6c). Access key statis tidak ikut.
- `ANTHROPIC_MODEL` harus memakai ID Bedrock. `claude-sonnet-5` tanpa prefix `us.anthropic.` dijawab 400 oleh Bedrock (`.env.example:34-39`).
- `REPO_BASE_PATH` harus path absolut. `~` tidak di-expand di `.env`. `readPaths.allow` di `projectconfig/ags-docs-search.yaml` memakai `${REPO_BASE_PATH}`, jadi nilai ini juga menjadi batas folder yang boleh dibaca agent.
- `ALLOWED_PROJECT_IDS` membatasi project yang dilayani instance ini. Project lain tetap dimuat (supaya sub-agent bisa di-resolve), tetapi dijawab 404 dan trigger-nya tidak didaftarkan.

### A5 · Nyalakan server (5 menit)

Terminal 1:

```bash
cd ~/projects/ags-pseudo-monorepo/extend/ags-assistant
npm run dev
```

Di log, cari tiga hal:

- `aws_credential_check_ok`: `credential_process` profile berhasil (cek ini tidak memanggil model).
- `API server running` dengan `port: 3000`.
- Tidak ada `fatal`. Kalau ada error YAML untuk project lain, catat saja. Project yang gagal di-parse di-drop diam-diam (gotcha yang dibahas di M10.1b).

Terminal 2:

```bash
cd ~/projects/ags-pseudo-monorepo/extend/ags-assistant
read -s -p 'ADMIN_PASSWORD: ' AA_PW; echo
curl -s localhost:3000/health; echo
curl -s -u "admin:$AA_PW" localhost:3000/api/projects | jq -r '.[].id' | head
curl -s -u "admin:$AA_PW" localhost:3000/api/projects/ags-docs-search | jq '{id, tools: .config.tools, internalMcp: .config.internalMcp}'
```

Harapan: `{"status":"ok",...}`, daftar project hanya berisi `ags-docs-search` (sisanya disaring `ALLOWED_PROJECT_IDS`, `src/service/project.ts:23-26`), lalu konfigurasi `ags-docs-search` dengan `internalMcp: ["worktree-tools"]` dan `tools` tanpa `Bash`, `Write`, atau `Edit`.

### A6 · Kirim satu prompt (5 menit)

Pertanyaannya punya jawaban pasti di repo docs, `docs/docs-ags/modules/02-online/cloud-save/index.mdx:41`:

> We recommend limiting the size of each record to 1 MB or less for optimal performance. If your game requires more, we recommend storing records in Binary Cloud Save instead.

```bash
T0=$(date +%s)
curl -s -u "admin:$AA_PW" -H 'Content-Type: application/json' \
  -d '{"prompt":"What is the recommended maximum size of one Cloud Save record, and what should a game use if it needs more?","metadata":{"source":"m10-do"}}' \
  localhost:3000/api/projects/ags-docs-search/prompt > ~/ags-local/a6.json
echo "durasi: $(( $(date +%s) - T0 )) s"
jq -r .result ~/ags-local/a6.json
SID=$(jq -r .sessionId ~/ags-local/a6.json); echo "session $SID"
```

Route ini synchronous (`src/api/server.ts:981`), jadi `curl` menunggu sampai agent selesai. Respons berisi `{ result, sessionId }`.

Jawaban yang benar memuat: **1 MB**, **Binary Cloud Save**, path `modules/02-online/cloud-save/index.mdx:41`, dan URL `https://docs.accelbyte.io/gaming-services/modules/online/cloud-save/` (dibuat `build_doc_portal_url`: prefix angka dibuang, file `index` menjadi URL folder).

Lihat apa yang terjadi di dalam. Satu request menghasilkan **dua session**: `sessionId` dari respons hanya mencatat guardrail input dan output, sedangkan run SDK (main processor) ada di session anaknya (`parent_id` = `SID`, `is_main_session` = 1). Jadi cari anaknya dulu:

```bash
MAIN=$(curl -s -u "admin:$AA_PW" "localhost:3000/api/projects/ags-docs-search/sessions?limit=20" \
  | jq --argjson p "$SID" '[.. | objects | select(.parent_id? == $p) | .id][0]'); echo "main session $MAIN"
curl -s -u "admin:$AA_PW" localhost:3000/api/projects/ags-docs-search/sessions/$MAIN | jq '{id, parent_id, is_main_session, status, usage}'
curl -s -u "admin:$AA_PW" "localhost:3000/api/projects/ags-docs-search/sessions/$MAIN/logs?limit=500" \
  | jq -r 'reverse | .[].data | select(.type=="assistant") | .message.content[]? | select(.type=="tool_use") | .name'
```

Log disimpan dari yang terbaru (`src/repository/sql/session.ts:162-165`), jadi `reverse` mengembalikannya ke urutan kejadian. Biaya ada di `usage` milik session main (tabel `costs`), bukan di session induk.

Run 2026-12-08 (session 1 → main session 2, 73 detik, $0,2317, Sonnet 5, 152.877 token dibaca dari cache):

```text
ToolSearch, ToolSearch                      memuat skema tool MCP (deferred) sebelum dipakai
mcp__worktree-tools__get_doc_repo_path      langkah 1 di system prompt
Grep, Glob x4 di root repo                  DITOLAK tool policy (search_scope)
Glob, Glob, Grep, Grep di docs/             berhasil setelah menyempit
Read (02-online/cloud-save/index.mdx)       langkah 4
mcp__worktree-tools__build_doc_portal_url   langkah terakhir
```

Jawabannya juga menyebut batas Binary Cloud Save 100 MB (baris 47), dan menulis bahwa batas keras dari server tidak ditemukan. Itu aturan "list what was NOT found" di system prompt.

### A7 · Tabel bukti A

Diisi dari run 2026-12-08:

| Item | Nilai |
| --- | --- |
| Commit ags-assistant | `4fb4b084` |
| Session induk / session main | 1 / 2 |
| Durasi | 73 detik end-to-end (SDK `duration_ms` 65.416, `duration_api_ms` 68.510, `num_turns` 15) |
| Biaya | $0,2317, Sonnet 5 (`us.anthropic.claude-sonnet-5`). Input 2.736, output 2.930, cache read 152.877, cache write 35.656 token |
| Urutan tool | ToolSearch ×2 → `get_doc_repo_path` → Grep → Glob ×6 → Grep ×2 → Read `02-online/cloud-save/index.mdx` → `build_doc_portal_url` |
| Jawaban memuat 1 MB + path + URL? | Ya. Ditambah batas Binary Cloud Save 100 MB (baris 47) dan catatan "batas keras tidak ditemukan" |

Ke mana 73 detik itu (timestamp tiap baris log session 2):

| Rentang | Lama | Isinya |
| --- | --- | --- |
| 0,0-7,7 s | 7,6 s | SDK menyalakan subprocess Claude Code dan server MCP `worktree-tools` sampai `system/init` |
| 7,7-21,7 s | 14 s | thinking, ToolSearch, `get_doc_repo_path`, Grep, Glob pertama |
| 16,7-51,7 s | 35 s | lima pencarian di root repo ditolak `search_scope`, lalu pencarian di `docs/` berhasil |
| 51,7-63,9 s | 12 s | Read file Cloud Save, lalu `build_doc_portal_url` |
| 63,9-73,1 s | 9,2 s | menulis jawaban akhir beserta Evidence Block |

Eksekusi tool sendiri hampir nol (semua di bawah 0,1 s, karena hanya membaca disk lokal). Waktu habis di 15 putaran model: setiap tool call adalah satu round trip ke Bedrock, sekitar 4-5 detik, termasuk thinking. Effort tidak di-set (`AGENT_EFFORT` kosong), jadi model memakai default-nya dan masih berpikir di beberapa putaran. Jalur paling pendek (path → Grep → Read → URL → jawaban) kira-kira 5 putaran, sekitar 30 detik. Selisihnya datang dari penolakan tool policy, bukan dari model yang bingung:

- `get_doc_repo_path` mengembalikan **root** repo docs.
- Root itu berisi `.mcp.json` dan beberapa `.env.example` / `.env.docker` (di `tests/`, `apps/main-app/`, `apps/typesense/`, `scripts/cli/`).
- `ReadPathPolicy.validateSearch` (`src/security/readpaths.ts:80-98`) menolak pencarian di folder yang punya turunan bernama `.env*` atau `.mcp.json`, dengan rule `search_scope`.
- Jadi setiap Grep/Glob di root pasti ditolak, dan agent baru berhasil setelah menyempit ke `docs/`.

Di run eval B3 polanya sama tapi lebih parah: 21 dari 36 tool call ditolak policy (19 `search_scope`, 1 `repeat_refused`, 1 `evaluation_failed`), 182 detik, $0,45. Kode, YAML, dan repo docs-nya sama dengan produksi, jadi besar kemungkinan setiap run `ags-docs-search` di produksi juga membuang putaran yang sama (belum diverifikasi di produksi).

Hubungkan dengan Learn:

- **M10.1a:** project ini tidak punya pre atau post processor, jadi yang jalan hanya main processor. Bandingkan dengan `ags-support.yaml`, yang punya `citationVerifier` di post.
- **M10.1b:** semua yang kamu lihat (prompt, tools, readPaths) datang dari satu file YAML.
- **M10.1c:** `worktree-tools` adalah server MCP in-process yang dibuat baru untuk setiap request.
- **M10.6b:** tidak ada tool yang bisa menulis, jadi prompt injection di file docs paling jauh hanya membuat jawaban salah, tidak bisa mengubah apa pun.

---

## Bagian B · Eval case DOCS-01

File-file di bagian ini sudah disiapkan Claude pada 2026-12-08 di branch lokal `feat/docs-search-eval-skill`, belum di-commit. Tugasmu: baca, jalankan, buktikan eval-nya bisa gagal, lalu commit.

### B1 · Cek branch dan file (5 menit)

```bash
cd ~/projects/ags-pseudo-monorepo/extend/ags-assistant
git branch --show-current          # feat/docs-search-eval-skill
git status --short
git diff package.json
```

Harapan:

```text
 M package.json
?? .claude/skills/add-promptfoo-eval/
?? tests/promptfoo/promptfooconfig-ags-docs-search.yaml
?? tests/promptfoo/test-cases/ags-docs-search.yaml
```

`package.json` hanya bertambah satu baris, setelah `eval:loki-refusal`:

```json
"eval:ags-docs-search": "npm run build && cd tests/promptfoo && promptfoo eval -c promptfooconfig-ags-docs-search.yaml",
```

Script ini mengikuti pola tiga script eval terbaru (`eval:memory-env`, `eval:env-switch`, `eval:loki-refusal`): build dulu, karena provider memuat `dist/`.

### B2 · Baca config dan case (10 menit)

`tests/promptfoo/promptfooconfig-ags-docs-search.yaml` mengikuti pola config terbaru di repo:

- Header PURPOSE / USAGE / NEEDS / COST, seperti `promptfooconfig-loki-refusal.yaml`. COST diisi angka run A6 ($0,23, 73 detik), bukan tebakan.
- Provider `agent-provider.mjs` dengan `projectId: ags-docs-search`. Provider ini membuat class `AI` asli dari `dist/` dengan repository tiruan, jadi tidak butuh server HTTP (`tests/promptfoo/providers/agent-provider.mjs:395-440`).
- `maxConcurrency: 1`, `timeout: 300000`, `outputPath: output/results-ags-docs-search.json` (`output/` di-ignore).
- Tidak ada `llm-rubric`. Semua cek deterministik, jadi tidak perlu grader.

`tests/promptfoo/test-cases/ags-docs-search.yaml` berisi satu case, DOCS-01. Header-nya mengutip kalimat acuan beserta file:barisnya. Lima assertion, masing-masing dengan `metric:` supaya tabel hasil menyebut aturan mana yang gagal:

| metric | Assertion | Gagal kalau |
| --- | --- | --- |
| `exact_value` | `regex 1\s?MB` | angkanya salah atau tidak disebut |
| `alternative_named` | `icontains Binary Cloud Save` | saran untuk data lebih besar hilang |
| `source_path` | `contains cloud-save/index.mdx` | jawaban tanpa sumber file |
| `portal_url` | `contains` URL portal | URL dikarang sendiri, tidak lewat `build_doc_portal_url` |
| `tool_order` | `javascript` pada `metadata.toolCalls` | tool pertama setelah ToolSearch bukan `get_doc_repo_path`, URL tidak dibuat, atau ada tool di luar toolset project |
| `policy_denials` | `javascript`, selalu lulus | tidak pernah gagal. Reason-nya mencatat berapa tool call yang ditolak tool policy, per rule. Ditambahkan setelah run B3 (keputusan kamu 2026-12-08) |

Yang sudah dicek sebelum file ini diserahkan:

- Keempat assertion teks lulus terhadap jawaban A6 (session 1).
- `tool_order` lulus terhadap trace asli A6, dan gagal untuk empat urutan buatan: "Grep sebelum get_doc_repo_path", "ada Bash", "tanpa build_doc_portal_url", "tanpa tool".
- Versi pertama `tool_order` mensyaratkan `names[0]` = `get_doc_repo_path`, dan gagal terhadap run A6 yang benar, karena tool pertama selalu `ToolSearch`. Pelajarannya masuk ke skill di Bagian C (langkah 6.2).

### B3 · Jalankan (5 menit)

Server dari A5 boleh dimatikan. Worktree docs dari A3 harus masih ada.

```bash
npm run eval:ags-docs-search
```

Harapan: `1 passed, 0 failed`. Run pertama 2026-12-08: lulus, 182 detik, $0,45, dengan 21 dari 36 tool call ditolak policy (lihat penjelasan di A7). Lihat detailnya:

```bash
jq '.results.results[0] | {success, sessionCost: .response.metadata.sessionCost, reasons: [.gradingResult.componentResults[] | {metric: .assertion.metric, pass, reason}]}' \
  tests/promptfoo/output/results-ags-docs-search.json
```

### B4 · Break run, lalu commit (10 menit)

Eval yang belum pernah terlihat merah belum terbukti bisa menangkap apa-apa. Di `tests/promptfoo/test-cases/ags-docs-search.yaml`, ubah sementara `"1\\s?MB"` menjadi `"2\\s?MB"`, lalu:

```bash
npm run eval:ags-docs-search      # harus 0 passed, 1 failed, metric exact_value
```

Kembalikan ke `"1\\s?MB"`, jalankan sekali lagi (harus lulus), lalu commit:

```bash
git diff --stat                   # test-cases kembali tanpa perubahan
git add package.json tests/promptfoo/promptfooconfig-ags-docs-search.yaml tests/promptfoo/test-cases/ags-docs-search.yaml
git commit -m "test(promptfoo): add ags-docs-search grounded answer eval (DOCS-01)"
```

### B5 · Tabel bukti B

| Item | Nilai kamu |
| --- | --- |
| Commit eval | |
| Run 1: pass/fail, `sessionCost` | lulus, $0,4536, 182 detik (2026-12-08) |
| Run 1: `policy_denials` | 21 dari 36 (search_scope 19, repeat_refused 1, evaluation_failed 1) |
| Break run: metric yang gagal + reason | `exact_value`: Expected output to match regex "2\s?MB" (jawaban tetap "1 MB"); 63 detik, $0,12, policy_denials 3 dari 12 |
| Run 3: pass? | lulus, 93 detik, $0,38, policy_denials 8 dari 19 |

---

## Bagian C · Skill `add-promptfoo-eval`

### C1 · Baca skill-nya (10 menit)

File: `.claude/skills/add-promptfoo-eval/SKILL.md`. Ditulis dalam English, karena repo dan skill lain di sana juga English. Isinya tujuh langkah, dan setiap langkah merujuk file nyata di repo:

| Langkah | Isi | Asal pelajarannya |
| --- | --- | --- |
| 1 | Tulis klaim dalam satu kalimat. Kalau tidak butuh model, pakai Jest guard di `tests/projectconfig/` | M8: eval vs test deterministik |
| 2 | Nilai acuan dari file sumber dengan path dan baris, bukan dari jawaban agent sebelumnya | M8 + DOCS-01 |
| 3 | Pilih provider: `agent-provider.mjs`, `mcpClientsFromDb`, atau provider khusus + fake MCP | konfigurasi yang ada di repo |
| 4 | Header PURPOSE/USAGE/NEEDS/COST, `output/`, `maxConcurrency: 1`, timeout 660000 untuk project dengan sub-agent, script `eval:<name>` | pola config terbaru |
| 5 | Assertion deterministik dengan `metric:`, `toolCalls`, ToolSearch dilewati, `llm-rubric` lewat `bedrock-grader.mjs`, helper `.cjs` + Jest, fixture produksi tidak di-commit | A6 + config yang ada |
| 6 | Run hijau, cek assertion terhadap trace asli, break run merah, hijau lagi | M8 + kesalahan versi pertama `tool_order` |
| 7 | Isi deskripsi PR, laporan di `docs/tests/reports/` untuk run besar | riwayat repo (`AFT-320-JIRA-FRAMING-EVAL-REPORT-...`) |

Skill ini juga mencatat bahwa `tests/promptfoo/README.md` sudah usang. README-nya sendiri tidak diubah di PR ini, supaya PR tetap kecil. Sebut saja di deskripsi PR sebagai catatan.

### C2 · Uji: skill terpicu (10 menit)

Buka sesi Claude Code **baru** dengan folder `~/projects/ags-pseudo-monorepo/extend/ags-assistant` (skill dibaca saat sesi mulai). Ketik:

> Plan a promptfoo eval case for the ags-private-docs-search project that checks the answer quotes its source file. Only describe the plan, do not write any files.

Lulus kalau Claude memuat skill `add-promptfoo-eval` (terlihat di transcript) dan rencananya menyebut nilai acuan dari file:baris, `agent-provider.mjs`, script `eval:<name>`, dan break run.

### C3 · Uji: skill tidak terpicu (3 menit)

Tutup sesi C2 (`/exit`), lalu buka sesi **baru** lagi di folder yang sama. Di sesi C2 skill sudah ada di context, jadi Claude tidak perlu memuatnya ulang dan hasil uji ini tidak berarti apa-apa. Ketik:

> Why would tests/metering/pipeline-run-budget.test.ts fail? Only explain, do not change files.

Lulus kalau skill **tidak** dimuat. Ini Jest test, dan `description` skill sengaja menulis "Not for Jest unit tests".

Lalu commit:

```bash
git add .claude/skills/add-promptfoo-eval/SKILL.md
git commit -m "feat(skills): add-promptfoo-eval for writing eval cases"
```

### C4 · Tabel bukti C

| Item | Nilai kamu |
| --- | --- |
| Commit skill | |
| Prompt pemicu: skill dimuat? isi rencana sesuai? | ya, `Skill(add-promptfoo-eval)` dimuat sebelum membaca file (2026-12-08). Rencana memuat `agent-provider.mjs`, script `eval:ags-private-docs-search`, metric per assertion, ToolSearch dilewati di `tool_order`, `policy_denials`, helper `.cjs` + Jest, break run, biaya dari `sessionCost`. Langkah 2 (nilai acuan file:baris) disesuaikan karena docs privat berada di bawah NDA: tidak ada nilai yang di-hardcode, kutipan dicocokkan dengan hasil Read di run itu sendiri. Tidak ada file yang ditulis |
| Prompt non-pemicu: skill tidak dimuat? | ya, tidak dimuat (2026-12-08, sesi baru). Claude menemukan test itu gagal di lokal karena `ALLOWED_PROJECT_IDS` dari A4 terbaca lewat `.env` |

---

## Bagian D · PR ke ags-assistant

### D1 · Push (2 menit)

```bash
git log --oneline main..HEAD      # dua commit: test(promptfoo)... dan feat(skills)...
git push -u origin feat/docs-search-eval-skill
```

Output push dari Bitbucket memuat link "Create pull request". Buka link itu. Target branch `main`, reviewer mengikuti default reviewers repo.

### D2 · Judul dan deskripsi (5 menit)

Judul:

```text
Add ags-docs-search grounded-answer eval and add-promptfoo-eval skill
```

Deskripsi (siap tempel, teks polos tanpa Markdown supaya tampil rapi di editor Bitbucket):

```text
What

- tests/promptfoo/promptfooconfig-ags-docs-search.yaml and tests/promptfoo/test-cases/ags-docs-search.yaml: one live case, DOCS-01. ags-docs-search must answer the Cloud Save record limit from docs/docs-ags/modules/02-online/cloud-save/index.mdx line 41, with the file path and the portal URL, and follow its own steps (get_doc_repo_path first after ToolSearch, build_doc_portal_url, read-only tools only).
- package.json: new script eval:ags-docs-search, same shape as the other eval scripts.
- .claude/skills/add-promptfoo-eval/SKILL.md: how to write an eval case in this repo (expected values from source, provider choice, config conventions, toolCalls and the ToolSearch quirk, llm-rubric via bedrock-grader, break run).

Why

There was no eval for ags-docs-search, which other projects call for doc lookups. Writing evals here depends on conventions spread over nine configs, and tests/promptfoo/README.md still describes an older layout (promptfooconfig.yaml, projects.yaml, simple-provider).

How to run

Run "npm run eval:ags-docs-search". It needs REPO_BASE_PATH with documentation/accelbyte-documentation/master (a worktree, not a symlink: the readPaths check compares real paths).

Results (local, Sonnet 5 on Bedrock)

- Run: 1 passed, 182 s, sessionCost $0.45, policy_denials 21 of 36.
- Break run (regex 1\s?MB changed to 2\s?MB): failed on exact_value only (the answer still said 1 MB), 63 s, $0.12.
- Re-run after revert: 1 passed, 93 s, $0.38, policy_denials 8 of 19.
- Skill: loaded for "plan a promptfoo eval case for ags-private-docs-search", not loaded for a Jest question.

Finding (not fixed here)

get_doc_repo_path returns the docs repo root, which holds .mcp.json and several .env.example / .env.docker files. ReadPathPolicy.validateSearch (src/security/readpaths.ts) refuses any search in a directory with such descendants (rule search_scope), so every root-level Grep/Glob is denied until the agent narrows to docs/. Local runs: 5 denials (73 s, $0.23), then 3 of 12, 8 of 19 and 21 of 36 calls denied (63 s / $0.12, 93 s / $0.38, 182 s / $0.45). The same config runs in production, so it likely wastes turns there too (not checked). Possible fix: point the project's search at <path>/docs in the system prompt, or have get_doc_repo_path return the docs subtree. The new policy_denials metric reports the count on every run so the effect of a fix is visible.

Risk

Additive only, nothing under src/. No CI job runs promptfoo, and Jest only collects *.test.ts.
```

Deskripsi ini untuk reviewer tim, jadi ditulis dalam English dan tidak menyebut program onboarding.

### D3 · Tabel bukti D

| Item | Nilai kamu |
| --- | --- |
| Link PR | https://bitbucket.org/accelbyte/ags-assistant/pull-requests/316 |
| Commit di PR | `adcee718` test(promptfoo): add ags-docs-search grounded answer eval (DOCS-01); `3633012c` feat(skills): add-promptfoo-eval for writing eval cases |
| Status (open / approved / merged) | open (2026-12-08) |
| Review AI-reviewer (2026-12-08 09:16 UTC, push #1) | 1 MEDIUM + 3 LOW, tidak ada yang memblokir merge. Diperbaiki di `ce8ca5c6`: commit sumber docs dipin (`697f2aecb`) + perintah cek ulang, assertion `verbatim_quote` (tiga run sebelumnya sudah memuat kalimatnya), komentar sinkron allowlist, pointer README ke skill. `policy_denials` tetap informasional (rentang 25–58% dari tiga run, ambang 50% akan menggagalkan run yang jawabannya benar) |

---

## Cleanup (5 menit)

```bash
# server A5: Ctrl+C di terminal 1
unset AA_PW
git -C ~/projects/ags-pseudo-monorepo/ags-docs/accelbyte-documentation \
  worktree remove ~/ags-local/repo/documentation/accelbyte-documentation/master
git -C ~/projects/ags-pseudo-monorepo/extend/ags-assistant switch main
```

Hapus worktree baru setelah PR selesai direview. Kalau reviewer minta perubahan, kamu masih perlu menjalankan eval lagi. `node_modules`, `dist`, `data/` dan `.env` di ags-assistant di-ignore git dan boleh dibiarkan, kecuali baris `ALLOWED_PROJECT_IDS` di `.env`: hapus sendiri setelah Do selesai, karena baris itu membuat sebagian Jest test gagal di lokal (lihat "Kalau macet").

## Kalau macet

| Gejala | Penyebab | Langkah |
| --- | --- | --- |
| Startup `fatal` "one of AWS_BEARER_TOKEN_BEDROCK, AWS_PROFILE..." | `CLAUDE_CODE_USE_BEDROCK=1` tanpa `AWS_PROFILE` | Cek baris `AWS_PROFILE` di `.env` |
| Startup `fatal` "AGS_IAM_ENCRYPTION_KEY is not set" | Key enkripsi field belum ada | Jalankan perintah `node -e ... >> .env` di A4 |
| Startup `fatal` "unable to resolve AWS credentials for profile" | `credential_process` gagal dalam 5 detik | Jalankan lagi A1. Kalau A1 juga gagal, sertifikat Roles Anywhere bermasalah |
| `curl` mencetak `000` | Server tidak menyala | Lihat terminal 1, jalankan `npm run dev` lagi, `curl` di tab lain |
| Semua `curl` dengan password gagal walau password benar | Blok berisi `read -s` ditempel sekaligus, sehingga baris berikutnya terbaca sebagai password | Jalankan `read` sendirian dulu |
| Jest test di ags-assistant gagal dengan `project not found` di lokal, hijau di CI | `ALLOWED_PROJECT_IDS` dari A4 masuk ke test lewat `dotenv.config()` di `src/tracing.ts`, lalu `AI.prompt()` menolak project id test (`src/service/ai.ts:321`) | `ALLOWED_PROJECT_IDS= npx jest <file>`, atau hapus baris itu dari `.env` setelah Do selesai |
| Perintah urutan tool di A6 tidak mencetak apa pun | Membaca log session induk | Pakai session main (`MAIN`) |
| Jawaban "No documentation found for: ..." | Folder di A3 kosong atau `REPO_BASE_PATH` salah | `ls $REPO_BASE_PATH/documentation/accelbyte-documentation/master/docs` |
| Tool `Read` ditolak di session log | Path yang dibaca ada di luar `readPaths.allow` | Pastikan A3 memakai worktree, bukan symlink |
| 400 dari Bedrock soal model | `ANTHROPIC_MODEL` tanpa prefix `us.anthropic.` | Pakai `us.anthropic.claude-sonnet-5` |
| Eval: `Failed to initialize agent provider` | `dist/` gagal di-build | Jalankan `npm run build` dan baca error-nya |
| Eval: `no tool calls recorded` | Agent menjawab tanpa tool, atau run error | Buka `output/results-ags-docs-search.json`, baca `response.error` |

## Selesai kalau

**Bagian A** (selesai 2026-12-08)

- [x] `aws_credential_check_ok` dan `boot_complete` di log.
- [x] Satu session `ags-docs-search` dengan jawaban 1 MB + path + URL portal.
- [x] Urutan tool, durasi, dan biaya tercatat di A7.

**Bagian B**

- [x] DOCS-01 lulus, break run gagal di `exact_value`, lalu lulus lagi.
- [x] Commit `test(promptfoo): ...` di `feat/docs-search-eval-skill`.

**Bagian C**

- [x] Prompt pemicu memuat skill, prompt Jest tidak.
- [x] Commit `feat(skills): ...` di branch yang sama.

**Bagian D**

- [x] PR terbuka ke `main` dengan deskripsi berisi hasil run, break run, dan biaya.

Tabel A7, B5, C4, dan D3 adalah bahan Prove M10. Sketsa hubungan antar AI tool untuk Prove bisa memakai halaman hub Learn M10 sebagai daftar kotaknya.

<details>
<summary>Sumber</summary>

- `extend/ags-assistant` `de73097` (riset) dan `4fb4b084` (run): `projectconfig/ags-docs-search.yaml`; `src/index.ts:41-64`; `src/internaltools/worktree.ts:331-385`; `src/security/readpaths.ts:41,69`; `src/api/server.ts:981-1030,1136-1180,2500-2520`; `src/service/project.ts:23-30`; `src/repository/sql/session.ts:155-171,217-221`; `src/util/fieldencryption.ts:30-45`; `tests/promptfoo/providers/agent-provider.mjs:395-535`; `tests/promptfoo/providers/bedrock-grader.mjs`; `tests/promptfoo/promptfooconfig-{alert-triage,sanitize-markers,loki-refusal,env-switch}.yaml`; `tests/promptfoo/README.md`; `tests/projectconfig/alert-triage-checks.test.ts`; `jest.config.js`; `Dockerfile.test.dockerignore`; `.claude/skills/run-test-playbook/SKILL.md`; `docs/aws-permissions.md` §6; `.env.example:1-39,370-399`.
- `ags-docs/accelbyte-documentation` `697f2aecb`: `docs/docs-ags/modules/02-online/cloud-save/index.mdx:1-8,41,47`.
- Bedrock: `aws bedrock-runtime converse` dengan profile `code-reviewer-agent-dev` → `OK`, 15 token (2026-12-08).
- Run A6 2026-12-08: `data/incidents.db` lokal, session 1 dan 2, tabel `logs` dan `costs`.

</details>
