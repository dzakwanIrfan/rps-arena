# 04 · Menjalankan, menguji, dan sisi client

> **Intinya:** ada tiga tingkat uji. Unit test Go (`pnpm extend:test`) tidak butuh AGS sama sekali. Jalan lokal dengan Docker menguji satu app dengan Mongo lokal. Uji end-to-end (`node scripts/e2e-table.mjs`) memakai ketiga app yang sudah ter-deploy di AGS dan dua akun uji.

## 1. Unit test: `pnpm extend:test`

[extend-test.mjs:16-36](../../scripts/extend-test.mjs#L16-L36)

```js
// vet targets: the template's pkg/utils/envelope in rps-house-rules carries an upstream lostcancel finding marked
// nolint for golangci-lint, which plain go vet does not honour, so only our packages are vetted there.
const apps = [
  { dir: 'extend/rps-liars-table', vet: ['./...'] },
  { dir: 'extend/rps-table-treasurer', vet: ['./...'] },
  { dir: 'extend/rps-house-rules', vet: ['./pkg/server/...', '.'] },
];

let failed = false;
for (const app of apps) {
  for (const args of [['vet', ...app.vet], ['test', './...']]) {
    console.log(`\n> ${app.dir}: go ${args.join(' ')}`);
    const run = spawnSync(go, args, { cwd: join(root, app.dir), env, stdio: 'inherit' });
    if (run.error) {
      console.error(`Go was not found (${run.error.code}). Install Go 1.26+ or download it to .tools/go.`);
      process.exit(1);
    }
    if (run.status !== 0) failed = true;
  }
}
process.exit(failed ? 1 : 0);
```

Untuk setiap app: `go vet` (analisis statis: mencari bug umum seperti format string salah atau `context` yang tidak di-cancel), lalu `go test ./...` (semua package). Go diambil dari `.tools/go` kalau ada, kalau tidak dari `PATH`.

Kenapa dijalankan dari root repo? Test paritas `TestPlayHandParityVectors` membaca `packages/shared/test-vectors/liars-table.json` lewat path relatif ke repo. Di dalam build Docker file itu tidak ada, jadi test-nya `Skip` (bab 02 §10).

Tidak ada test yang memanggil AGS. Semua AGS, database, dan jam diganti fake lewat interface.

## 2. Jalan lokal dengan Docker

Setiap app punya `docker-compose.yaml` yang menyalakan app + MongoDB lokal. Kredensial IAM untuk lokal ada di `.env` folder app (gitignored, tidak pernah dibaca atau ditulis di dokumen ini).

| App | Port host | Catatan |
| --- | --- | --- |
| `rps-liars-table` | gRPC 6565, metrics 8080, **REST 8000**, Mongo 27017 | `ASYNC_MESSAGING_PUBLISHER_ENABLED=false`: pesan meja hanya di-log |
| `rps-table-treasurer` | gRPC **6566**, metrics 8081, Mongo 27018 | port dibedakan supaya bisa jalan bersamaan dengan wasit |
| `rps-house-rules` | gRPC 6565 | tidak berguna dijalankan lokal: yang memanggilnya adalah Session service AGS |

Mengirim pesan uji ke Bendahara lokal dengan `grpcurl` (dari [README Bendahara](../../extend/rps-table-treasurer/README.md)):

```bash
grpcurl -plaintext -d '{"topic":"rps-table-events","body":"{\"type\":\"TABLE_CANCELLED\",\"tableId\":\"t-local\",\"namespace\":\"dzakwan-rpsarena\",\"seats\":[{\"userId\":\"u1\",\"buyIn\":20,\"buyInState\":\"\"},{\"userId\":\"u2\",\"buyIn\":20,\"buyInState\":\"\"}]}"}' \
  localhost:6566 accelbyte.extend.async_messaging.AsyncMessagingConsumerService/onMessage
```

`grpcurl` bisa memanggil method tanpa file `.proto` karena app mendaftarkan **gRPC reflection** (`reflection.Register(s)` di `main.go`). Pesan di atas aman: kedua kursi `buyInState: ""`, jadi tidak ada refund dan tidak ada panggilan wallet.

Mode tanpa database: `TABLE_STORE=memory` dan `LEDGER_STORE=memory`. Cocok untuk coba cepat, tetapi state hilang saat restart dan hanya aman dengan satu replica.

## 3. Konfigurasi di AGS (ringkasan)

Langkah lengkapnya ada di [admin-portal-checklist.md](../admin-portal-checklist.md) bagian Phase 11. Yang penting untuk dipahami:

| Langkah | Kenapa |
| --- | --- |
| Buat 3 app di Admin Portal dengan nama persis | nama menjadi bagian URL (`/ext-dzakwan-rpsarena-<nama>`), nama IAM client (`extend-<nama>`), dan dirujuk template session |
| NoSQL: cluster di namespace studio, database `liars_table` dan `table_treasury` | CSM mengisi `DOCDB_*` ke app masing-masing |
| Topic `rps-table-events` + subscribe Bendahara | tanpa subscribe, pesan wasit tidak sampai ke mana pun |
| `ASYNC_MESSAGING_PUBLISHER_ENABLED=true` di wasit | default lokal `false` |
| `ags extend image-upload` + `deploy-app` dari **folder app** | `Dockerfile` dibaca relatif ke folder terminal |
| Permission per IAM client `extend-<nama>` (`pnpm ags:setup --apply`) | tanpa ini panggilan SDK dijawab 403 |
| Template + pool `rps-table` (`pnpm ags:setup --apply`) | template menunjuk ke `rps-house-rules` dengan `functionFlag: 1` |
| **Stop** ketiga app dan cluster NoSQL setelah uji | ditagih per VM-hour dan per DCU-hour |

## 4. Sisi client

Client tidak memakai SDK AccelByte untuk Liar's Table, karena endpoint ini milik kita sendiri. Panggilannya `fetch` biasa di [apps/client/src/ags/liarsTable.ts](../../apps/client/src/ags/liarsTable.ts).

[liarsTable.ts:71-90](../../apps/client/src/ags/liarsTable.ts#L71-L90)

```ts
async function call(path: string, init: RequestInit = {}): Promise<TableView> {
  const headers = new Headers(init.headers);
  // SECURITY: the player's own token; the referee takes the player's identity from its `sub` claim, never from a body.
  const token = currentAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body) headers.set('Content-Type', 'application/json');
  const res = await fetch(`${BASE}/v1/tables/${path}`, { ...init, headers, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw await refusal(res);
  return parseTableView(await res.json());
}

const post = (path: string, body: object = {}): Promise<TableView> => call(path, { method: 'POST', body: JSON.stringify(body) });
const id = (sessionId: string): string => encodeURIComponent(sessionId);

export const getTable = (sessionId: string): Promise<TableView> => call(id(sessionId));
// AGS: sitting debits the RPSC buy-in from the player's wallet, once per table (the referee checks its ledger).
export const sitAtTable = (sessionId: string): Promise<TableView> => post(`${id(sessionId)}/sit`);
export const declareMove = (sessionId: string, hand: number, move: Move): Promise<TableView> => post(`${id(sessionId)}/hands/${hand}/declare`, { move });
export const lockMove = (sessionId: string, hand: number, move: Move): Promise<TableView> => post(`${id(sessionId)}/hands/${hand}/lock`, { move });
export const callBluff = (sessionId: string, hand: number, accuse: boolean): Promise<TableView> => post(`${id(sessionId)}/hands/${hand}/call`, { call: accuse });
```

- `BASE` = `/table` di dev. Proxy Vite meneruskan `/table/...` ke `{AB_BASE_URL}/ext-dzakwan-rpsarena-rps-liars-table/...` ([vite.config.ts:54-59](../../apps/client/vite.config.ts#L54-L59)), jadi tidak butuh CORS.
- Token pemain dikirim sebagai Bearer. Tidak ada `userId` di body mana pun.
- Error dari gateway berbentuk `{ code, message }` dengan `code` = nomor gRPC. `refusal` ([liarsTable.ts:53-69](../../apps/client/src/ags/liarsTable.ts#L53-L69)) menerjemahkan nomor itu ke nama (`9` → `failed_precondition`) supaya UI bisa bercabang.
- `parseTableView` memeriksa respons field per field, termasuk `phaseDeadlineMs` yang datang sebagai string (bab 02 §7).

Notifikasi Lobby ditangani di [tableStore.ts:150-161](../../apps/client/src/table/tableStore.ts#L150-L161):

| Topic | Dari | Client melakukan |
| --- | --- | --- |
| `rps_table_update` | wasit, setiap meja berubah | `refresh()` = panggil `GetTable` lagi |
| `rps_table_settled` | Bendahara, setelah bayar/refund | tandai `settled`, baca ulang wallet dan progres |

Client juga melakukan polling berkala, karena notifikasi Lobby bisa hilang (mis. WebSocket putus sebentar).

## 5. Uji end-to-end: `scripts/e2e-table.mjs`

Butuh `pnpm dev`, ketiga app berjalan di AGS, dan test user 1 dan 2 masing-masing punya minimal 20 RPSC. Skrip membuka dua browser headless dan memainkan meja sungguhan:

1. Kedua pemain antre di pool `rps-table` dan masuk ke satu session.
2. Keduanya duduk: setiap wallet berkurang 20.
3. Hand dimainkan sampai meja selesai. Dicek bahwa declare lawan tersembunyi sampai keduanya declare, lock lawan tidak pernah tampil sebelum reveal, dan Pemain A menuduh B setiap hand.
4. Kedua layar sepakat soal hasil, total chip = 40, dan setelah `rps_table_settled` setiap wallet = awal − 20 + chip akhir.
5. Meja yang hanya diduduki satu pemain batal setelah 60 detik, dan buy-in pemain itu kembali.

Exit code 2 berarti **BLOCKED**: konfigurasi atau saldo kurang, jadi hasilnya belum membuktikan apa pun soal kode. `--skip-cancel` melewati langkah 5 (yang butuh menunggu 60 detik).

Hasil terakhir yang tercatat: 21/21 pada 2026-11-27, dan `--skip-cancel` 17/17 pada 2026-11-29.

## 6. Jebakan yang ditemui saat deploy

Dari [m5-extend.md](../m5-extend.md) dan checklist Phase 11:

| Jebakan | Pelajaran |
| --- | --- |
| `ags extend image-upload` dari root repo gagal `open Dockerfile` | jalankan dari folder app |
| `sudo ags` tidak bisa | user harus anggota grup `docker`; login `ags` milik user biasa |
| app crash loop tapi status `deployment-running` | lihat jumlah replica siap dan log, bukan badge |
| deploy baru ditolak `deployment-in-progress` | stop app yang crash loop dulu |
| `connection reset by peer` ke NoSQL | masalah jaringan platform (diperbaiki SRE). `ConnectWithRetry` mencegah crash loop selama database belum siap |
| "Live app logs" di Admin Portal 404 atau toast "No running pods available" | toast muncul untuk setiap 404; baca `errorCode` di DevTools (`20024` tidak ada pod `Running`, `13102` app tidak ditemukan), lalu bandingkan dengan `ags extend logs stream --app <nama>`. Per 2026-11-30, AP memanggil host apex sehingga ditolak `20030 subdomain mismatch` walaupun pod Running. Pakai CLI |
| Logs dibuka tepat setelah start app | tombol Start sudah aktif selama `deployment-in-progress` walaupun pod belum ada; tunggu status running |
| "Environment Configuration" menampilkan awal nilai secret | jangan ikutkan di screenshot |

---

Sebelumnya: [03 · rps-table-treasurer](03-rps-table-treasurer.md) · Kembali ke [README](README.md)
