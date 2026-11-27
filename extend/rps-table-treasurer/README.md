# rps-table-treasurer

Bendahara Liar's Table untuk RPS Arena: Extend **Event Handler** dengan consumer Async Messaging (Go). Keputusan dan kontrak pesannya ada di [ADR 009](../../docs/adr/009-liars-table-di-extend.md).

Dibangun dari template `AccelByte/extend-event-handler-with-am-consumer-go` (commit `1aba490`).

## Yang dikerjakan

Untuk setiap pesan di topic `rps-table-events`:

| Pesan | Tindakan |
| --- | --- |
| `TABLE_FINISHED` | Kredit sisa chip sebagai RPSC, `rps-matches` +1 untuk keduanya, `rps-wins` +1 untuk pemenang, entri baru di `rps-history`, Lobby `rps_table_settled` |
| `TABLE_CANCELLED` | Refund buy-in yang benar-benar terdebit, Lobby `rps_table_settled` |

Pengirimannya at-least-once, jadi semua langkah idempotent:

- Kredit dan refund lewat ledger (`pkg/ledger/`) dengan kunci `tableId|userId|kind`. Entri `pending` yang ditemukan saat pesan datang ulang dicek dulu ke daftar transaksi wallet (`metadata.tableId`).
- Stat dan riwayat ditandai oleh entri `rps-history` untuk meja itu, sama seperti backend Fastify.
- Gangguan sementara dijawab `Unavailable` (pesan diulang). Pesan rusak dijawab `InvalidArgument` (dibuang).

## Konfigurasi

| Variable | Default |
| --- | --- |
| `AB_BASE_URL`, `AB_NAMESPACE`, `AB_CLIENT_ID`, `AB_CLIENT_SECRET` | Diisi CSM |
| `DOCDB_*` | Diisi CSM setelah database `table_treasury` dibuat |
| `LEDGER_STORE` | `mongo` (`memory` untuk uji cepat, satu replica saja) |
| `TABLE_EVENTS_TOPIC` | `rps-table-events` |
| `TABLE_SETTLED_TOPIC` | `rps_table_settled` |
| `TABLE_CURRENCY` | `RPSC` |
| `HISTORY_RECORD_KEY` | `rps-history` |
| `WINS_STAT_CODE`, `MATCHES_STAT_CODE` | `rps-wins`, `rps-matches` |

## Menjalankan dan mengirim pesan uji

```bash
docker compose up --build    # gRPC di localhost:6566
grpcurl -plaintext -d '{"topic":"rps-table-events","body":"{\"type\":\"TABLE_CANCELLED\",\"tableId\":\"t-local\",\"namespace\":\"dzakwan-rpsarena\",\"seats\":[{\"userId\":\"u1\",\"buyIn\":20,\"buyInState\":\"\"},{\"userId\":\"u2\",\"buyIn\":20,\"buyInState\":\"\"}]}"}' \
  localhost:6566 accelbyte.extend.async_messaging.AsyncMessagingConsumerService/onMessage
```

Permission IAM client app ini (`extend-rps-table-treasurer`): update wallet (kredit, lihat transaksi), update stat item, baca dan tulis player record, notifikasi Lobby. Rinciannya di `docs/admin-portal-checklist.md` bagian Phase 11.
