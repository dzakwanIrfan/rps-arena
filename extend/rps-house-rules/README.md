# rps-house-rules

Aturan rumah Liar's Table untuk RPS Arena: Extend **Override** Session Manager (Go). Keputusannya ada di [ADR 009](../../docs/adr/009-liars-table-di-extend.md).

Dibangun dari template `AccelByte/session-manager-grpc-plugin-server-go` (commit `f60cdc9`). File proto adalah milik AccelByte dan tidak diubah.

## Yang dikerjakan

`OnSessionCreated` untuk session dari template `rps-table` menulis attribute:

| Attribute | Nilai | Peluang |
| --- | --- | --- |
| `house_rule` | `NONE` | 40% |
| | `INVERSION` | 20% |
| | `DOUBLE_STAKES` | 20% |
| | `BANNED_MOVE` | 20% |
| `banned_move` | `rock`, `paper`, atau `scissors` | hanya saat `BANNED_MOVE` |

Session lain dikembalikan apa adanya. AGS mengganti session dengan respons hook ini, jadi handler selalu mengembalikan session yang masuk utuh. Kalau app mati, AGS tetap membuat session tanpa attribute, dan wasit bermain `NONE`.

## Mendaftarkan

Session template `rps-table` di Admin Portal: Use Custom Session Function → AccelByte Hosted → `rps-house-rules`. Lewat API: `grpcSessionConfig {appName: "rps-house-rules", functionFlag: 1}` (hanya hook create). Rinciannya di `docs/admin-portal-checklist.md` bagian Phase 11.

## Konfigurasi

| Variable | Default |
| --- | --- |
| `AB_BASE_URL`, `AB_NAMESPACE`, `AB_CLIENT_ID`, `AB_CLIENT_SECRET` | Diisi CSM |
| `PLUGIN_GRPC_SERVER_AUTH_ENABLED` | `true` |
| `TABLE_SESSION_TEMPLATE` | `rps-table` |
