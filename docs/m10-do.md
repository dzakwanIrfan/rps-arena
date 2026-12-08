# M10 Do · ags-assistant lokal, satu eval case, satu skill

Tugas Do dari program: *Run ags-assistant locally with one projectconfig project. Write one new eval case for it. Write one Claude Code skill that encodes something you learned in weeks 1–9.*

## Kenapa Do ini ada

Goal M10: *know every AI tool we run: how it is built, who uses it, how it fails, and how it is kept safe.* Di Learn kamu membaca tool-tool itu. Di Do kamu memegang tiga hal yang dipakai tim AI setiap hari:

| Bagian | Yang kamu buktikan | Pelajaran Learn yang dipakai |
| --- | --- | --- |
| A · Jalankan ags-assistant | Satu prompt lewat pipeline asli: API → main processor (`query()` Claude Agent SDK) → internal MCP → jawaban + session log + biaya | M10.1a-d, M10.6b, M10.6c |
| B · Eval case | Satu kasus promptfoo yang gagal kalau agent menjawab dari ingatan, bukan dari file docs | M10.1b, M10.3d (trust), M10.6a |
| C · Skill | Pengetahuan minggu 1-9 yang sekarang bisa dipakai Claude Code tanpa kamu jelaskan ulang | M10.4e (content tree → skill) |

Hasil tiap bagian ditulis di tabel bukti (A7, B6, C5). Tiga tabel itu bahan Prove M10.

## Yang dipilih

- **Project: `ags-docs-search`.** Project ini paling kecil yang tetap memakai pipeline lengkap: hanya main processor, satu internal MCP (`worktree-tools`), tool read-only (`Read`, `Grep`, `Glob`), tanpa Grafana, Jira, atau MCP dari database. Data yang dibacanya (repo docs AccelByte) sudah ada di laptop kamu.
- **Model: Bedrock lewat profile `code-reviewer-agent-dev`.** Profile IAM Roles Anywhere ini sudah ada di `~/.aws/config`. Role-nya ada di akun yang sama dengan role inference ags-assistant (us-east-2). Panggilan uji "Reply OK" ke `us.anthropic.claude-sonnet-5` sudah berhasil pada 2026-12-08.
- **Eval: promptfoo, branch lokal, tidak di-push** (keputusan kamu 2026-12-08).
- **Skill: `ags-error-triage`**, untuk membaca error AGS (401/403/404 dan errorCode IAM) dari kasus nyata minggu 1-9.

Jadwal (semua selesai sebelum makan siang):

| WIB | Apa |
| --- | --- |
| 08:30-09:30 | Bagian A |
| 09:30-10:15 | Bagian B |
| 10:15-11:00 | Bagian C |
| 11:00-11:15 | Cleanup, isi tabel bukti |

Biaya model: satu prompt docs search sekitar beberapa puluh sen dolar di Sonnet 5. Totalnya (A6 + dua run eval) di bawah 2 dolar. Angka sebenarnya kamu baca sendiri dari session dan hasil eval.

## Aturan

- Claude tidak membaca atau menulis file `.env` ags-assistant. Kamu yang membuatnya di editor.
- Password admin lokal dibaca dengan `read -s`, tidak diketik di command line dan tidak masuk history.
- Tidak ada perintah yang menulis ke AWS, AGS, atau repo remote. Commit di ags-assistant hanya di branch lokal.
- Isi `~/.aws/config` (path sertifikat) tidak disalin ke catatan bukti.

## Peta tempat

| Apa | Di mana |
| --- | --- |
| ags-assistant | `~/projects/ags-pseudo-monorepo/extend/ags-assistant` (branch `main`, `de73097`) |
| Repo docs | `~/projects/ags-pseudo-monorepo/ags-docs/accelbyte-documentation` (`697f2aecb`, 5.845 file, ±300 MB) |
| Folder lokal baru | `~/ags-local/repo` (REPO_BASE_PATH), `~/ags-local/workspaces` (PROJECT_WORKSPACE_PATH) |
| Server lokal | `http://localhost:3000` (port 3000 kosong; RPS Arena memakai 5173 dan 3001) |
| Skill | `~/projects/rps-arena/.claude/skills/ags-error-triage/SKILL.md` |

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
Grep, Glob x6, Grep, Grep                   mencari file; model sempat menebak struktur folder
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
| 21,7-51,7 s | 30 s | lima Glob dan dua Grep untuk menebak struktur folder docs |
| 51,7-63,9 s | 12 s | Read file Cloud Save, lalu `build_doc_portal_url` |
| 63,9-73,1 s | 9,2 s | menulis jawaban akhir beserta Evidence Block |

Eksekusi tool sendiri hampir nol (semua di bawah 0,1 s, karena hanya membaca disk lokal). Waktu habis di 15 putaran model: setiap tool call adalah satu round trip ke Bedrock, sekitar 4-5 detik, termasuk thinking. Effort tidak di-set (`AGENT_EFFORT` kosong), jadi model memakai default-nya dan masih berpikir di beberapa putaran. Jalur paling pendek (path → Grep → Read → URL → jawaban) kira-kira 5 putaran, sekitar 30 detik. Selisihnya datang dari Glob yang menebak-nebak, karena system prompt hanya bilang "relevant subdirectories" tanpa peta folder.

Hubungkan dengan Learn:

- **M10.1a:** project ini tidak punya pre atau post processor, jadi yang jalan hanya main processor. Bandingkan dengan `ags-support.yaml`, yang punya `citationVerifier` di post.
- **M10.1b:** semua yang kamu lihat (prompt, tools, readPaths) datang dari satu file YAML.
- **M10.1c:** `worktree-tools` adalah server MCP in-process yang dibuat baru untuk setiap request.
- **M10.6b:** tidak ada tool yang bisa menulis, jadi prompt injection di file docs paling jauh hanya membuat jawaban salah, tidak bisa mengubah apa pun.

---

## Bagian B · Satu eval case baru

### B1 · Branch (1 menit)

```bash
cd ~/projects/ags-pseudo-monorepo/extend/ags-assistant
git switch -c nojira_eval-ags-docs-search
```

### B2 · Config promptfoo (5 menit)

File baru `tests/promptfoo/promptfooconfig-ags-docs-search.yaml`. Polanya sama dengan `promptfooconfig-alert-triage.yaml`: provider `agent-provider.mjs` yang menjalankan class `AI` asli dari `dist/`.

```yaml
# ags-docs-search: answers come from the docs repo, with file:line and a portal URL
#
# USAGE:
#   npm run build                 # the provider loads dist/service/ai.js
#   npm run eval:ags-docs-search
#
# Needs: REPO_BASE_PATH set to a directory that holds
# documentation/accelbyte-documentation/master (a checkout of accelbyte-documentation),
# and model credentials. No MCP client from the database is used.

description: "ags-docs-search - grounded answer with source path and portal URL"

providers:
  - id: file://providers/agent-provider.mjs
    config:
      projectId: ags-docs-search

tests: file://test-cases/ags-docs-search.yaml

defaultTest:
  options:
    timeout: 300000  # 5 min; a docs search normally finishes well under 2 min

outputPath: output/results-ags-docs-search.json

evaluateOptions:
  maxConcurrency: 1
  showProgressBar: true
```

### B3 · Test case DOCS-01 (10 menit)

File baru `tests/promptfoo/test-cases/ags-docs-search.yaml`:

```yaml
# ags-docs-search: grounded documentation answers
#
# The expected values are read from the docs repo itself, so the case fails if the agent
# answers from general knowledge instead of the file:
#   docs/docs-ags/modules/02-online/cloud-save/index.mdx:41
#   "We recommend limiting the size of each record to 1 MB or less for optimal performance.
#    If your game requires more, we recommend storing records in Binary Cloud Save instead."
# If that sentence changes upstream, update the expected values here.
#
# Tool order comes from context.providerResponse.metadata.toolCalls, which the provider
# fills from the session logs.

- description: "DOCS-01: Cloud Save record size limit, with file path and portal URL"
  vars:
    prompt: What is the recommended maximum size of one Cloud Save record, and what should a game use if it needs more?
  assert:
    - type: regex
      value: "1\\s?MB"
    - type: icontains
      value: "Binary Cloud Save"
    - type: contains
      value: "cloud-save/index.mdx"
    - type: contains
      value: "https://docs.accelbyte.io/gaming-services/modules/online/cloud-save/"
    - type: javascript
      value: |
        // The project's own steps: get the repo path first, build the portal URL,
        // and use nothing outside its read-only toolset. ToolSearch is skipped when
        // checking order: MCP tools are deferred, so the agent loads their schemas first.
        const calls = context.providerResponse?.metadata?.toolCalls ?? [];
        const names = calls.map(c => c.name);
        if (names.length === 0) {
          return { pass: false, score: 0, reason: 'no tool calls recorded' };
        }
        const allowed = new Set(['Read', 'Grep', 'Glob', 'Agent', 'ToolSearch', 'TaskOutput', 'TaskGet', 'SendMessage']);
        const outside = names.filter(n => !allowed.has(n) && !n.startsWith('mcp__worktree-tools__'));
        const firstWork = names.find(n => n !== 'ToolSearch');
        if (firstWork !== 'mcp__worktree-tools__get_doc_repo_path') {
          return { pass: false, score: 0, reason: `first tool after ToolSearch was ${firstWork}, expected get_doc_repo_path` };
        }
        if (!names.includes('mcp__worktree-tools__build_doc_portal_url')) {
          return { pass: false, score: 0, reason: 'build_doc_portal_url was never called' };
        }
        if (outside.length > 0) {
          return { pass: false, score: 0, reason: `tools outside the project toolset: ${outside.join(', ')}` };
        }
        return { pass: true, score: 1, reason: `tool order ok: ${names.join(' > ')}` };
```

Apa yang dijaga tiap assertion:

| Assertion | Gagal kalau |
| --- | --- |
| `regex 1\s?MB` | angkanya salah atau tidak disebut |
| `icontains Binary Cloud Save` | saran untuk data lebih besar hilang |
| `contains cloud-save/index.mdx` | jawaban tanpa sumber file (aturan Evidence Block di system prompt) |
| `contains` URL portal | URL dikarang sendiri, tidak lewat `build_doc_portal_url` |
| `javascript` | agent melompati `get_doc_repo_path`, tidak membuat URL, atau memakai tool di luar toolset project |

Assertion `javascript` sudah diuji dengan urutan tool asli dari run A6 (lulus) dan tiga urutan buatan: "mulai dari Grep", "ada Bash", dan "tidak ada tool" (ketiganya gagal dengan alasan masing-masing). Versi pertama assertion ini mensyaratkan `names[0]` = `get_doc_repo_path`, dan langsung gagal saat dicoba pada run A6 yang sebenarnya benar, karena tool pertama selalu `ToolSearch`. Pelajarannya: uji assertion terhadap trace asli sebelum mempercayainya.

### B4 · Script npm (2 menit)

Di `package.json`, tambahkan satu baris setelah `eval:ags-support-synthesis`:

Cari:

```json
    "eval:ags-support-synthesis": "cd tests/promptfoo && promptfoo eval -c promptfooconfig-ags-support-synthesis.yaml",
```

Ganti dengan:

```json
    "eval:ags-support-synthesis": "cd tests/promptfoo && promptfoo eval -c promptfooconfig-ags-support-synthesis.yaml",
    "eval:ags-docs-search": "cd tests/promptfoo && promptfoo eval -c promptfooconfig-ags-docs-search.yaml",
```

### B5 · Jalankan, lalu buat gagal sekali (15 menit)

Server dari A5 boleh dimatikan dulu (Ctrl+C). Provider tidak memakai HTTP: ia membuat class `AI` sendiri dengan repository tiruan (`tests/promptfoo/providers/agent-provider.mjs:395-440`) dan membaca `.env` yang sama.

```bash
npm run eval:ags-docs-search
```

Harapan: `1 passed, 0 failed`. Lihat detailnya:

```bash
jq '.results.results[0] | {success, cost: .response.cost, sessionCost: .response.metadata.sessionCost, reasons: [.gradingResult.componentResults[].reason]}' \
  tests/promptfoo/output/results-ags-docs-search.json
```

**Break run.** Eval yang tidak pernah terlihat merah belum terbukti bisa menangkap apa-apa. Ubah sementara `"1\\s?MB"` menjadi `"2\\s?MB"`, jalankan lagi, pastikan hasilnya `0 passed, 1 failed` dengan alasan dari assertion `regex`, lalu kembalikan ke `1`.

```bash
git diff --stat   # hanya package.json dan dua file baru
git add package.json tests/promptfoo/promptfooconfig-ags-docs-search.yaml tests/promptfoo/test-cases/ags-docs-search.yaml
git commit -m "test(eval): ags-docs-search grounded answer case DOCS-01"
git log --oneline -1
```

Folder `tests/promptfoo/output/` sudah di-ignore, jadi hasil run tidak ikut ter-commit. Branch ini tidak di-push.

### B6 · Tabel bukti B

| Item | Nilai kamu |
| --- | --- |
| Commit (lokal) | |
| Run 1: pass/fail, biaya | |
| Break run: assertion yang gagal + reason | |
| Run 3 (setelah dikembalikan): pass? | |

---

## Bagian C · Skill Claude Code `ags-error-triage`

### C1 · Kenapa topik ini (2 menit)

Selama minggu 1-9 kamu beberapa kali tertipu kode HTTP AGS. Polanya selalu sama: status HTTP-nya menyesatkan, `errorCode`-nya yang benar.

| Kejadian | Status | errorCode sebenarnya | Sumber |
| --- | --- | --- | --- |
| `ags iam users get` dengan profile `default` | 404 | 20030 subdomain mismatch | `docs/m3-online-package.md:55` |
| Probe logout AFT-535 lewat host game | 404 | 20030 | `docs/m8-do.md:242` |
| Tab Extend Logs di Admin Portal: "No running pods" | 404 | 20030 | `docs/m5-extend.md:97` |
| `get-information` dengan token admin untuk user1 | 403 | 20013, karena userId di path bukan pemilik token | `docs/m2-identity-request.md:69` |
| Client config `rps-backend` | 400 | 20002 "Invalid custom permission" | `docs/admin-portal-checklist.md:10` |

Satu temuan baru saat menyiapkan Do ini: di `core/justice-iam-service/pkg/event/constant.go:2337`, **20022 = `TokenIsNotUserToken`**: token client (client_credentials) dipakai di endpoint yang hanya menerima token user. Artinya bukan sesi kedaluwarsa. Client RPS Arena sekarang menampilkan 20022 sebagai "Your session expired" (`apps/client/src/panels/account.ts:70`). Skill ini mencatat arti yang benar. Memperbaiki pesan di client tidak termasuk Do ini.

### C2 · Tulis skill (15 menit)

Buat `~/projects/rps-arena/.claude/skills/ags-error-triage/SKILL.md`:

```markdown
---
name: ags-error-triage
description: Diagnose a failed AccelByte Gaming Services (AGS) call from its HTTP status and IAM errorCode. Use when an AGS REST call, the ags CLI, the AccelByte SDK or the Admin Portal returns 401, 403 or 404, or shows an errorCode such as 20001, 20002, 20013, 20022 or 20030, or "subdomain mismatch", "insufficient permissions", "No running pods available".
---

# AGS error triage

An AGS status code is not the diagnosis. Read the `errorCode` in the response body first, then follow the row.

## 1. Get the errorCode without printing secrets

- REST as the backend: `node scripts/ags-call.mjs GET <path> --as server` (token is never printed).
- REST as a test user: `node scripts/ags-call.mjs GET <path> --as user:<n>`.
- CLI: `ags <service> <resource> <method> --namespace "$AGS_NAMESPACE" --format json --no-input`.
- Browser: DevTools, Network, the failed request, Response tab. Copy the body only, never the `Authorization` header or cookies.

## 2. Read the code

| errorCode | Name in IAM | What it really means | Check |
| --- | --- | --- | --- |
| 20030 | SubdomainMismatch (404) | The host's first label is not the token's `namespace` claim. The resource may exist. | Game-namespace services (social, leaderboard, achievement, session) use the game host and the `default` ags profile. IAM admin reads use the studio host and `--profile studio`. Each profile has its own token. |
| 20013 | InsufficientPermissions (403) | The token lacks the permission, or a public endpoint's `{userId}` is not the token's user. | Compare the path userId with the token owner first. Then add one specific permission to the IAM client (no wildcard) and record it. |
| 20022 | TokenIsNotUserToken | A client_credentials token hit a user-only endpoint (for example `/users/me`). Not an expired session. | Use a player token, or the admin variant of the endpoint. |
| 20001 | UnauthorizedAccess (401) | Token missing, invalid, expired or revoked. | Refresh or log in again. For the ags CLI, "No client_secret configured" means that profile has no user token: log in, do not add a secret. |
| 20002 | ValidationError (400) | The request body does not match the namespace config. | Read `errorMessage`; namespace settings decide required fields (for example `uniqueDisplayName`). |
| 20007 | TooManyRequests | Rate limited. | Back off and retry later. |

A 404 with no `errorCode` in an IAM-style body usually comes from the gateway or a wrong path: check the base URL and the service prefix.

## 3. Report

State the status, the errorCode, the endpoint (method + path with `{namespace}` and `{userId}` placeholders), the identity used (server, user n, ags profile), the cause from the table, and the one fix. Never include token values.

Source: `core/justice-iam-service/pkg/event/constant.go:2320-2342`; subdomain check in `pkg/apicommon/authfilter.go` (`validateSubdomainAgainstNamespace`).
```

Skill ini ditulis dalam English, sama dengan konten plugin AccelByte yang kamu pelajari di M10.4e: satu file, `description` yang menyebut kapan dipakai, isi yang bisa langsung dijalankan.

### C3 · Uji: skill terpicu (10 menit)

Buka sesi Claude Code **baru** di `~/projects/rps-arena` (skill dibaca saat sesi mulai). Ketik:

> `ags iam users get` balas 404 dengan errorCode 20030, kenapa?

Lulus kalau Claude memuat skill `ags-error-triage` (terlihat sebagai pemanggilan skill di transcript) dan jawabannya menyebut host studio + `--profile studio`.

Prompt kedua:

> Endpoint `/iam/v3/public/users/me` balas errorCode 20022 waktu dipanggil dari backend, artinya apa?

Lulus kalau jawabannya "token client dipakai di endpoint user", bukan "sesi kedaluwarsa".

### C4 · Uji: skill tidak terpicu (3 menit)

Di sesi yang sama:

> Jelaskan bedanya Vitest `describe` dan `it`.

Lulus kalau skill **tidak** dimuat. Skill yang terpicu untuk semua hal membuang context.

Lalu commit:

```bash
cd ~/projects/rps-arena
pnpm scan:secrets
git add .claude/skills/ags-error-triage/SKILL.md
git commit -m "feat(skills): ags-error-triage from week 1-9 cases"
```

### C5 · Tabel bukti C

| Item | Nilai kamu |
| --- | --- |
| Commit | |
| Prompt 20030: skill terpicu? jawaban menyebut profile studio? | |
| Prompt 20022: arti benar? | |
| Prompt non-AGS: skill tidak terpicu? | |

---

## Cleanup (5 menit)

```bash
# server A5: Ctrl+C di terminal 1
unset AA_PW
git -C ~/projects/ags-pseudo-monorepo/ags-docs/accelbyte-documentation \
  worktree remove ~/ags-local/repo/documentation/accelbyte-documentation/master
git -C ~/projects/ags-pseudo-monorepo/extend/ags-assistant switch main
```

`node_modules`, `dist`, `data/` dan `.env` di ags-assistant di-ignore git dan boleh dibiarkan. Branch `nojira_eval-ags-docs-search` tetap ada sebagai bukti. Kalau mau mengulang eval nanti, worktree perlu dibuat lagi (A3).

## Kalau macet

| Gejala | Penyebab | Langkah |
| --- | --- | --- |
| Startup `fatal` "one of AWS_BEARER_TOKEN_BEDROCK, AWS_PROFILE..." | `CLAUDE_CODE_USE_BEDROCK=1` tanpa `AWS_PROFILE` | Cek baris `AWS_PROFILE` di `.env` |
| Startup `fatal` "unable to resolve AWS credentials for profile" | `credential_process` gagal dalam 5 detik | Jalankan lagi A1. Kalau A1 juga gagal, sertifikat Roles Anywhere bermasalah |
| `PROJECT_WORKSPACE_PATH` error saat startup | Variabel kosong | Isi path absolut |
| Jawaban "No documentation found for: ..." | Folder di A3 kosong atau `REPO_BASE_PATH` salah | `ls $REPO_BASE_PATH/documentation/accelbyte-documentation/master/docs` |
| Tool `Read` ditolak di session log | Path yang dibaca ada di luar `readPaths.allow` | Pastikan A3 memakai worktree, bukan symlink |
| 400 dari Bedrock soal model | `ANTHROPIC_MODEL` tanpa prefix `us.anthropic.` | Pakai `us.anthropic.claude-sonnet-5` |
| Eval: `Failed to initialize agent provider` | `dist/` belum ada atau basi | `npm run build` |
| Eval: `no tool calls recorded` | Agent menjawab tanpa tool, atau run error | Buka `output/results-ags-docs-search.json`, baca `response.error` |

## Selesai kalau

**Bagian A**

- [ ] `aws_credential_check_ok` dan `API server running` di log.
- [ ] Satu session `ags-docs-search` dengan jawaban 1 MB + path + URL portal.
- [ ] Urutan tool dari session log tercatat di A7.

**Bagian B**

- [ ] DOCS-01 lulus, break run gagal karena alasan yang benar, lalu lulus lagi.
- [ ] Commit lokal di `nojira_eval-ags-docs-search`, tidak di-push.

**Bagian C**

- [ ] `SKILL.md` ter-commit di rps-arena.
- [ ] Dua prompt AGS memicu skill dengan jawaban benar, satu prompt non-AGS tidak.

Tabel A7, B6, dan C5 adalah bahan Prove M10.

<details>
<summary>Sumber</summary>

- `extend/ags-assistant` `de73097`: `projectconfig/ags-docs-search.yaml`; `src/index.ts:41-64`; `src/internaltools/worktree.ts:331-385`; `src/security/readpaths.ts:41,69`; `src/api/server.ts:981-1030,1139-1150`; `src/repository/sql/session.ts:155-171`; `tests/promptfoo/providers/agent-provider.mjs:395-535`; `tests/promptfoo/promptfooconfig-alert-triage.yaml`; `docs/aws-permissions.md` §6; `.env.example:1-39`; `CLAUDE.md` (Commands, Environment Variables).
- `ags-docs/accelbyte-documentation` `697f2aecb`: `docs/docs-ags/modules/02-online/cloud-save/index.mdx:1-8,41`.
- `core/justice-iam-service` `ea6a1248e`: `pkg/event/constant.go:2320-2342`.
- Bedrock: `aws bedrock-runtime converse` dengan profile `code-reviewer-agent-dev` → `OK`, 15 token (2026-12-08).
- RPS Arena: `apps/client/src/panels/account.ts:69-70`, dan dokumen M2, M3, M5, M8 yang dirujuk di C1.

</details>
