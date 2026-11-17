# Progress: RPS Arena

Status: `TODO` · `IN PROGRESS` · `DONE` · `CUT` (cut-line diambil). Diperbarui Claude di setiap checkpoint setelah user setuju.

| Phase | Fokus | Status | Bukti checkpoint |
| --- | --- | --- | --- |
| 0 | Fondasi repo & environment | DONE | `typecheck` hijau, 6 tes lulus; `:5173` dan `/health` HTTP 200; Chrome 1280/375/320 tanpa error console; `check:env`, `smoke`, `scan:secrets` OK; uji negatif: env dummy `VITE_AB_CLIENT_SECRET` ditolak `check:env` |
| 1 | IAM & token lifecycle | TODO | |
| 2 | Lobby, presence, friends | TODO | |
| 3 | Party, matchmaking, game session | TODO | |
| 4 | Gameplay otoritatif + telemetry | TODO | |
| 5 | Progression | TODO | |
| 6 | Ekonomi | TODO | |
| 7 | Stretch: Extend, chat, AMS | TODO | |
| 8 | Uji curang & refleksi | TODO | |

## Permission `rps-backend` yang ditambahkan

| Phase | Resource (sesuai form IAM client) | Aksi | Alasan |
| --- | --- | --- | --- |

## Cut-line & utang teknis

- Phase 0: `pnpm lint` masih no-op karena belum ada ESLint.
- Phase 0: `scan:secrets` tidak memindai `dist/` (di-gitignore), jadi secret yang bocor lewat bundle belum terdeteksi otomatis.
- Phase 0: `packages/shared` diekspor sebagai source TS; server belum punya build produksi.
- Phase 0: halaman client masih *draft without direction*; `DESIGN.md` (identitas visual, tema, bahasa UI) dikerjakan di awal Phase 1.

## Pertanyaan terbuka

-
