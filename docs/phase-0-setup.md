# Phase 0: setup environment & CLI (15 menit pertama)

Prinsip: secret hanya ada di `.env` di mesinmu. Claude Code diblokir membacanya (deny rule + hook `guard-secrets`) dan hanya menjalankan skrip yang memuat `.env` sendiri tanpa mencetak isinya.

## A. Tools lokal (±4 menit)

| Tool | Untuk | Cek |
| --- | --- | --- |
| Node.js ≥ 22 + pnpm | app, skrip verifikasi, hook | `node -v`, `pnpm -v` |
| Git | commit per checkpoint | `git --version` |
| VS Code ≥ 1.94 + ekstensi Claude Code (`anthropic.claude-code`) | panel Claude di editor | Extensions → "Claude Code" |
| Claude Code CLI | `claude` di terminal VS Code, `claude doctor` | `claude --version` |
| AGS CLI `ags` | cek konfigurasi AGS dari terminal | `ags --help` |
| curl + jq | uji REST cepat | `curl --version`, `jq --version` |
| Docker, Go, grpcui | hanya Phase 7 (Extend) | `docker --version` |

```bash
npm install -g pnpm                               # bila pnpm belum ada
curl -fsSL https://claude.ai/install.sh | bash    # Claude Code CLI (native installer)
claude --version && claude doctor
# AGS CLI: unduh binary untuk OS-mu dari https://github.com/AccelByte/accelbyte-ags-cli/releases/latest,
# ekstrak, pindahkan `ags` ke folder di PATH (mis. ~/.local/bin), lalu:
ags --help
```

## B. Admin Portal (±7 menit)

1. Masuk ke environment sandbox → **Your Titles → Create** game namespace (mis. `rpsarena`). Catat ID lengkapnya; di Public Cloud formatnya `<studio>-rpsarena`.
2. **IAM Clients → Create** di game namespace:
   - `rps-web`: type **Public**, template **Player Sign-in**, Redirect URI `http://localhost:5173/callback`. Opsional untuk dev: override expiry access token ke 300 detik.
   - `rps-backend`: type **Confidential**, template **Trusted Backend Tool** (atau Custom), **tanpa permission dulu**. Salin client secret saat itu juga ke `.env`; secret tidak bisa dilihat lagi.
3. IAM client untuk AGS CLI, `rps-cli`: type **Public**, Redirect URI `http://127.0.0.1:8080`. Buat di namespace tempat akun Admin Portal-mu login (umumnya studio/publisher namespace). Jika `ags` mendapat 401/403 untuk perintah admin, cek namespace client ini.
4. Tiga akun pemain uji: pakai operasi IAM `AdminCreateTestUsersV4` (cari di API Explorer atau `ags iam --help`), atau daftar manual lewat halaman login AGS. Tulis username/password langsung ke `.env`, jangan ke chat.

## C. Repo & secret (±2 menit)

```bash
mkdir rps-arena && cd rps-arena && git init
unzip ~/Downloads/rps-arena-starter.zip -d .
cp .env.example .env                        # isi nilainya di editor, bukan lewat Claude
cp CLAUDE.local.md.example CLAUDE.local.md  # base URL + namespace, tanpa secret
pnpm check:env
```

## D. AGS CLI & Claude Code (±2 menit)

Di terminalmu sendiri, bukan lewat Claude:

```bash
export AGS_BASE_URL="https://<env>.accelbyte.io"
export AGS_CLIENT_ID="<client id rps-cli>"   # public client, bukan secret
ags auth login && ags auth status && ags doctor
```

Di Linux, token `ags` disimpan di Secret Service keychain; bila keychain tidak tersedia (atau `AGS_NO_KEYCHAIN=1`), CLI menyimpannya di file di config dir.

Agar Claude bisa menjalankan `ags` tanpa flag berulang, buat `.claude/settings.local.json` (sudah di-gitignore):

```json
{
  "env": {
    "AGS_BASE_URL": "https://<env>.accelbyte.io",
    "AGS_NAMESPACE": "<game-namespace>"
  }
}
```

Di panel Claude Code (VS Code):

1. Terima dialog **workspace trust** saat pertama membuka folder; allow rule proyek baru aktif setelah itu.
2. `/plugin marketplace add AccelByte/ai-plugins`, lalu `/plugin install accelbyte-ai-plugins@accelbyte` (skill `ags` dan `ags-extend`, plus MCP AGS API dan Extend SDK).
3. Cek `/context` (CLAUDE.md termuat), `/skills` (`accelbyte-study-case` muncul), dan `/permissions` (deny rule `.env` aktif).
4. Pakai mode **Manual** agar setiap edit tampil sebagai diff untuk kamu review; gunakan `/plan` di awal setiap fase.
5. Mulai dengan `/accelbyte-study-case phase-0`.

## E. Definition of done Phase 0

- `pnpm check:env` → 0 error
- `pnpm smoke` → JWKS dan token server OK
- `pnpm smoke --user 1` → login, refresh, revoke OK (atau dicatat bila password grant ditolak environment)
- `ags doctor` → sehat
- `pnpm scan:secrets` → OK
