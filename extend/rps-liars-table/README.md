# rps-liars-table

Wasit Liar's Table untuk RPS Arena: Extend **Service Extension** (Go). Keputusan dan kontraknya ada di [ADR 009](../../docs/adr/009-liars-table-di-extend.md); aturan satu hand ada di [`packages/shared/src/liars.ts`](../../packages/shared/src/liars.ts).

Dibangun dari template `AccelByte/extend-service-extension-with-am-publisher-go` (commit `74512ea`) dengan patch NoSQL dari skill `ags-extend`.

## Endpoint

Semua memakai token pemain (Bearer). Pemain selalu diambil dari claim `sub`, tidak pernah dari body.

| Method | Path (di bawah `BASE_PATH`) | Isi |
| --- | --- | --- |
| POST | `/v1/tables/{sessionId}/sit` | Duduk dan bayar buy-in 20 RPSC (sekali) |
| POST | `/v1/tables/{sessionId}/hands/{hand}/declare` | `{"move":"rock"}` |
| POST | `/v1/tables/{sessionId}/hands/{hand}/lock` | `{"move":"paper"}` |
| POST | `/v1/tables/{sessionId}/hands/{hand}/call` | `{"call":true}` |
| GET | `/v1/tables/{sessionId}` | Meja seperti yang boleh dilihat pemain ini |

Swagger: `{BASE_PATH}/apidocs/`. Setelah deploy, `BASE_PATH` = `/ext-dzakwan-rpsarena-rps-liars-table`.

## Struktur

| Path | Isi |
| --- | --- |
| `pkg/table/` | Aturan hand dan state machine meja. Murni, tanpa I/O |
| `pkg/store/` | Satu dokumen per session, simpan dengan cek `version`. `Memory` untuk tes, `Mongo` untuk Extend NoSQL |
| `pkg/agsapi/` | Session, wallet (debit tanpa retry otomatis), Lobby, publisher Async Messaging |
| `pkg/service/` | Server gRPC, `View` (apa yang boleh dilihat tiap pemain), sweeper |
| `pkg/common/claims.go` | `sub` dari token yang sudah divalidasi interceptor |

## Konfigurasi

| Variable | Default | Keterangan |
| --- | --- | --- |
| `AB_BASE_URL`, `AB_NAMESPACE`, `AB_CLIENT_ID`, `AB_CLIENT_SECRET` | | Diisi CSM saat deploy |
| `DOCDB_HOST`, `DOCDB_USERNAME`, `DOCDB_PASSWORD`, `DOCDB_DATABASE_NAME`, `DOCDB_CA_CERT_FILE_PATH` | lokal: container `mongodb` | Diisi CSM setelah database NoSQL dibuat |
| `TABLE_STORE` | `mongo` | `memory` untuk uji cepat tanpa database (satu replica saja) |
| `TABLE_SESSION_TEMPLATE` | `rps-table` | |
| `TABLE_EVENTS_TOPIC` | `rps-table-events` | Topic Async Messaging |
| `TABLE_UPDATE_TOPIC` | `rps_table_update` | Topic Lobby |
| `TABLE_CURRENCY` | `RPSC` | |
| `TABLE_SWEEP_SECONDS` | `10` | |
| `ASYNC_MESSAGING_PUBLISHER_ENABLED` | `true` | `false` di lokal: pesan hanya di-log |
| `CORS_ENABLED`, `CORS_ALLOWED_ORIGINS` | mati | Lokal: `http://localhost:5173` |

## Menjalankan

```bash
pnpm extend:test                       # dari root repo: vet + test ketiga app (vektor paritas ikut)
docker compose up --build              # dari folder ini; secret di .env folder ini (gitignored)
```

Permission IAM client app ini (`extend-rps-liars-table`): baca game session, update wallet (debit, lihat transaksi), notifikasi Lobby. Rinciannya di `docs/admin-portal-checklist.md` bagian Phase 11.
