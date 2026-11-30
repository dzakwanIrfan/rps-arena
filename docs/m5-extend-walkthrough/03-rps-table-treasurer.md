# 03 · rps-table-treasurer (Event Handler, Bendahara)

> **Intinya:** app ini tidak dipanggil client. Ia **mendengarkan** topic Async Messaging `rps-table-events`. Setiap kali wasit menerbitkan `TABLE_FINISHED` atau `TABLE_CANCELLED`, Bendahara membayar chip akhir sebagai RPSC (atau me-refund buy-in), menambah stat, menulis riwayat, dan memberi tahu kedua pemain. Karena satu pesan bisa datang lebih dari sekali, setiap pembayaran dicatat dulu di **ledger** supaya tidak pernah dibayar dua kali.

| | |
| --- | --- |
| Jenis Extend | **Event Handler** dengan consumer Async Messaging |
| Template asal | `extend-event-handler-with-am-consumer-go` @ `1aba490` |
| Kode yang kita tulis | `pkg/service/treasurer.go`, `pkg/ledger/`, `pkg/agsapi/`; potongan di `main.go` |
| Database | Extend NoSQL, database `table_treasury` (milik Bendahara sendiri, terpisah dari wasit) |
| Permission IAM client `extend-rps-table-treasurer` | Wallet Read, Update · Statistics User's Statistics Value Update · Cloud Save Player Records Read, Update · Lobby Notification Create |

## 1. Skenario dulu

Meja dari bab 02 selesai dengan chip `[12, 28]`. Saldo awal Pemain A dan B masing-masing 50 RPSC; setelah buy-in jadi 30.

Yang harus terjadi:

| Untuk | Aksi AGS | Hasil |
| --- | --- | --- |
| Pemain A | kredit 12 RPSC | saldo 30 → **42** |
| Pemain B | kredit 28 RPSC | saldo 30 → **58** |
| keduanya | stat `rps-matches` +1 | |
| Pemain B | stat `rps-wins` +1 | |
| keduanya | entri baru di Cloud Save `rps-history` dengan `mode: "liars-table"` | |
| keduanya | Lobby `rps_table_settled` | client membaca ulang wallet |

Rumus yang dicek `e2e-table`: saldo akhir = saldo awal − 20 + chip akhir. Pemain A: 50 − 20 + 12 = 42.

**Kenapa ini tidak dikerjakan wasit saja?** ADR 009 memisahkan peran: wasit menentukan hasil, Bendahara memindahkan uang. Pesan Async Messaging membawa semua data yang dibutuhkan, jadi Bendahara tidak perlu membaca database wasit. CSM juga memberi satu database per app; berbagi kredensial antar app rapuh saat rotasi.

### Masalah utama: pesan bisa datang dua kali

Async Messaging menjamin **at-least-once**: setiap pesan sampai minimal sekali, mungkin lebih. Wasit juga bisa menerbitkan ulang (bab 02 §6h). Tanpa pengaman:

| Waktu | Kejadian | Saldo Pemain B |
| --- | --- | --- |
| t1 | pesan `TABLE_FINISHED` datang; kredit 28 | 30 → 58 |
| t2 | kredit A gagal (AGS 503); handler menjawab error | |
| t3 | Async Messaging mengirim ulang pesan yang sama | |
| t4 | handler mengulang dari awal: kredit B **lagi** | 58 → **86** |

Wallet AGS tidak punya kunci idempotensi (tidak ada parameter "jangan proses kalau ID ini sudah pernah"). Jadi idempotensi harus dibuat sendiri: **ledger**.

### Yang sering tertukar

| Anggapan | Yang sebenarnya |
| --- | --- |
| Event Handler jalan saat permainan selesai | ✅ benar. App selalu menyala, tapi hanya bekerja saat ada pesan `TABLE_FINISHED` atau `TABLE_CANCELLED` |
| Selama permainan Bendahara mencatat di ledger | ❌ yang mencatat selama permainan adalah **wasit**, di database meja (`liars_table`). Ledger hanya ditulis Bendahara saat membayar |
| Event berisi ledger, kredit RPSC, statistics, Cloud Save | ❌ event hanya berisi **fakta hasil meja** (pemain, chip akhir, menang/kalah, status buy-in). Bendahara sendiri yang memutuskan apa yang dikerjakan |
| Bendahara mengirim event ke server untuk update stat | ❌ **wasit** yang mengirim event **ke** Bendahara. Bendahara lalu **langsung** memanggil API AGS lewat Go SDK |

Dari fakta ke keputusan:

| Fakta di event | Keputusan Bendahara |
| --- | --- |
| `finalChips: 28` | kredit 28 RPSC ke Pemain B, dicatat dulu di ledger |
| `outcome: "win"` | `rps-wins` +1 untuk Pemain B |
| meja `FINISHED` | `rps-matches` +1 untuk keduanya, entri baru di `rps-history` |
| `type: "TABLE_CANCELLED"` + `buyInState` | refund buy-in yang benar-benar terdebit |

Kenapa dipisah begini? Wasit cukup tahu aturan permainan dan tidak perlu tahu cara membayar. Kalau aturan bayaran berubah (misalnya bonus untuk house rule tertentu), yang diubah hanya Bendahara. Format event tetap.

```text
SELAMA PERMAINAN
  Browser ──REST──► wasit (rps-liars-table) ──► simpan meja di NoSQL wasit
                         └──► Lobby rps_table_update ke kedua pemain

SAAT MEJA BERAKHIR
  wasit ──publish TABLE_FINISHED──► topic rps-table-events
                                          │
                                          ▼ (sidecar memanggil onMessage)
                                  Bendahara (rps-table-treasurer)
                                     1. ledger: klaim "payout" ──► NoSQL Bendahara
                                     2. kredit RPSC            ──► AGS Wallet      (panggil API langsung)
                                     3. ledger: tandai "done"  ──► NoSQL Bendahara
                                     4. rps-matches / rps-wins ──► AGS Statistics  (panggil API langsung)
                                     5. entri rps-history      ──► AGS Cloud Save  (panggil API langsung)
                                     6. rps_table_settled      ──► AGS Lobby → browser kedua pemain
```

## 2. Kontrak: `consumer_service.proto`

Berbeda dengan Service Extension, kontrak Event Handler **ditentukan AGS**. Kita hanya mengimplementasikannya.

[consumer_service.proto:19-31](../../extend/rps-table-treasurer/pkg/proto/async_messaging/consumer_service.proto#L19-L31)

```proto
message ReceivedMessage {
  string body = 1;
  string topic = 2;

  // SentTimestamp and possibly TraceId
  map<string, string> metadata = 3;
}

service AsyncMessagingConsumerService {
  rpc onMessage(ReceivedMessage) returns (google.protobuf.Empty) {
    option (topics_subscription) = "PlayerKilled, PlayerSaved, PlayerJoined"; // list of Async Messaging topics to subscribe from
  };
}
```

- Sidecar Async Messaging di dalam pod mengambil pesan dari topic, lalu memanggil `onMessage` di app kita lewat gRPC.
- `body` adalah string bebas. Wasit mengisinya dengan JSON `TableEvent` (bab 02 §6h).
- Jawaban sukses = `Empty`. Jawaban error = pesan dianggap gagal (lihat §4).

**Catatan `topics_subscription`.** Option ini masih berisi contoh dari template (`PlayerKilled, ...`) dan tidak kita ubah. Langganan yang benar-benar berlaku dibuat lewat CSM: `ags csm topics subscribe --app rps-table-treasurer` dengan `rps-table-events` (checklist Phase 11 langkah 4). Sebagai pengaman, handler juga mengabaikan pesan dari topic lain (§4). Apakah AGS membaca option ini sama sekali untuk Async Messaging belum diverifikasi.

### Apakah topic ini Kafka?

Bukan. `rps-table-events` adalah topic **Async Messaging**. Dari kode template, di belakangnya terlihat **AWS SNS**, kemungkinan besar dengan SQS:

- [publisher_service.proto:17-19](../../extend/rps-liars-table/pkg/proto/async_messaging/publisher_service.proto#L17-L19): nama topic digabung dengan `MANAGED_QUEUE_SNS_TOPIC_ARN_BASE` menjadi ARN topic SNS.
- [consumer_service.proto:19-24](../../extend/rps-table-treasurer/pkg/proto/async_messaging/consumer_service.proto#L19-L24): metadata `SentTimestamp`, nama atribut pesan khas SQS.

Ini kesimpulan dari kode template, belum dicocokkan dengan dokumentasi resmi. Bagi kode kita detail ini tidak terlihat, karena app hanya bicara gRPC ke sidecar di `localhost`.

Kafka dipakai di jenis Event Handler yang **lain**:

| | Event Handler untuk **event AGS** | Event Handler **Async Messaging** (punya kita) |
| --- | --- | --- |
| Sumber event | layanan AGS: stat ter-update, user login, item dibeli, dll. | app Extend kita sendiri (wasit) |
| Siapa membuat topic | AGS (sudah ada) | kita (`ags csm topics create`) |
| Format pesan | ditentukan AGS (protobuf per jenis event) | bebas, kita yang menentukan (JSON `TableEvent`) |
| Transport | **Kafka**, diteruskan lewat `kafka-connect-grpc-bridge` | Async Messaging (SNS/SQS menurut kode template) lewat sidecar |
| Template | `extend-event-handler-go` | `extend-event-handler-with-am-consumer-go` |

Kita memilih Async Messaging karena payload event AGS hanya berisi key (misalnya "record Cloud Save X ditulis"). Bendahara harus membaca ulang datanya, dan kontraknya jadi implisit. Dengan Async Messaging, wasit mengirim pesan bertipe berisi semua yang dibutuhkan (ADR 009).

## 3. Struct dan tipe

[treasurer.go:47-68](../../extend/rps-table-treasurer/pkg/service/treasurer.go#L47-L68)

```go
type Config struct {
	Namespace    string
	Topic        string // rps-table-events
	SettledTopic string // Lobby rps_table_settled
	WinsStat     string // rps-wins
	MatchesStat  string // rps-matches
}

type Treasurer struct {
	pb.UnimplementedAsyncMessagingConsumerServiceServer
	Config   Config
	Ledger   ledger.Ledger
	Wallet   agsapi.Wallet
	Stats    agsapi.Stats
	History  agsapi.History
	Notifier agsapi.Notifier
	Log      *slog.Logger
}

func transient(format string, args ...any) error {
	return status.Errorf(codes.Unavailable, format, args...)
}
```

Pola yang sama dengan wasit: embedding `Unimplemented...Server`, semua ketergantungan sebagai interface (primer §9, §19).

`transient` = helper kecil untuk error **sementara**. `args ...any` menerima argumen variadic, lalu `args...` meneruskannya (sama seperti `Log` di bab 02 §8d). Kenapa perlu nama khusus? Karena jenis error menentukan nasib pesan (§4).

`TableEvent` dan `EventSeat` ([treasurer.go:28-45](../../extend/rps-table-treasurer/pkg/service/treasurer.go#L28-L45)) adalah salinan persis struct di wasit. Go tidak punya cara mudah berbagi tipe antar module terpisah, jadi kontrak disalin dan diberi komentar "mirrors rps-liars-table/pkg/service.TableEvent".

## 4. `OnMessage`: pintu masuk

[treasurer.go:70-116](../../extend/rps-table-treasurer/pkg/service/treasurer.go#L70-L116)

```go
func (t *Treasurer) OnMessage(ctx context.Context, msg *pb.ReceivedMessage) (*emptypb.Empty, error) {
	if msg.Topic != t.Config.Topic {
		t.Log.Info("ignoring message from another topic", "topic", msg.Topic)
		return &emptypb.Empty{}, nil
	}
	var ev TableEvent
	if err := json.Unmarshal([]byte(msg.Body), &ev); err != nil {
		return nil, status.Errorf(codes.InvalidArgument, "table event is not valid JSON: %v", err)
	}
	if err := validate(ev); err != nil {
		return nil, status.Error(codes.InvalidArgument, err.Error())
	}
	if ev.Namespace != t.Config.Namespace {
		t.Log.Warn("ignoring table event from another namespace", "table", ev.TableID, "namespace", ev.Namespace)
		return &emptypb.Empty{}, nil
	}

	var err error
	switch ev.Type {
	case "TABLE_FINISHED":
		err = t.settleFinished(ctx, ev)
	case "TABLE_CANCELLED":
		err = t.settleCancelled(ctx, ev)
	}
	if err != nil {
		t.Log.Error("table settlement incomplete; it will be retried", "table", ev.TableID, "error", err)
		return nil, err
	}
	t.notify(ctx, ev)
	t.Log.Info("table settled", "table", ev.TableID, "type", ev.Type)
	return &emptypb.Empty{}, nil
}

func validate(ev TableEvent) error {
	if ev.Type != "TABLE_FINISHED" && ev.Type != "TABLE_CANCELLED" {
		return fmt.Errorf("unknown table event type %q", ev.Type)
	}
	if ev.TableID == "" || len(ev.Seats) != 2 {
		return fmt.Errorf("table event needs a tableId and two seats")
	}
	for _, s := range ev.Seats {
		if s.UserID == "" || s.FinalChips < 0 || s.BuyIn < 0 {
			return fmt.Errorf("table event has an invalid seat")
		}
	}
	return nil
}
```

Tiga jenis jawaban, dan artinya bagi Async Messaging (menurut komentar paket di [treasurer.go:5-7](../../extend/rps-table-treasurer/pkg/service/treasurer.go#L5-L7)):

| Jawaban | Kapan | Akibat |
| --- | --- | --- |
| `Empty`, tanpa error | sukses, atau pesan bukan untuk kita (topic/namespace lain) | pesan selesai |
| `InvalidArgument` | JSON rusak, tipe tak dikenal, kursi tidak valid | pesan **dibuang**. Mengulang tidak akan pernah berhasil |
| `Unavailable` (`transient`) | AGS atau database gangguan | pesan **dikirim ulang** nanti |

Membedakan keduanya penting. Kalau pesan rusak dijawab `Unavailable`, ia akan dikirim ulang selamanya dan menyumbat antrean (*poison message*). Kalau gangguan AGS dijawab `InvalidArgument`, pembayaran hilang.

Syntax:

- `[]byte(msg.Body)`: konversi string ke byte slice, karena `json.Unmarshal` menerima `[]byte`.
- `%q` di `fmt.Errorf`: menulis string dengan tanda kutip, berguna untuk melihat string kosong atau berspasi.
- `var err error` lalu diisi di `switch`: variabel dideklarasikan di luar supaya terlihat setelah `switch` selesai.
- `validate` mengecek `FinalChips < 0` dan `BuyIn < 0`: pesan yang meminta kredit negatif ditolak, walaupun asalnya dari wasit kita sendiri.

`notify` hanya dipanggil setelah semua langkah uang berhasil. Kalau notifikasi Lobby gagal, ia hanya dicatat di log ([treasurer.go:234-242](../../extend/rps-table-treasurer/pkg/service/treasurer.go#L234-L242)): uangnya sudah beres, dan client juga membaca ulang wallet sendiri.

## 5. Ledger

### 5a. Konsep

Ledger = buku catatan "pembayaran mana yang sudah dikerjakan". Setiap pembayaran punya kunci unik:

[ledger.go:10-24](../../extend/rps-table-treasurer/pkg/ledger/ledger.go#L10-L24)

```go
type State string

const (
	Pending State = "pending" // claimed; the credit may or may not have reached AGS
	Done    State = "done"
)

// Key identifies one movement: a table, a player, and a kind (payout or refund).
func Key(tableID, userID, kind string) string { return tableID + "|" + userID + "|" + kind }

type Ledger interface {
	// Claim records key as Pending if it is new. It returns the state the key had before the call: "" for new.
	Claim(ctx context.Context, key string) (State, error)
	MarkDone(ctx context.Context, key string) error
}
```

Contoh kunci: `a1b2c3|<user ID Pemain B>|payout`.

Setiap kunci melewati tiga keadaan:

| Keadaan | Arti |
| --- | --- |
| tidak ada (`""`) | belum pernah dicoba |
| `pending` | sudah diklaim, kredit **mungkin** sudah atau belum sampai ke AGS |
| `done` | kredit pasti sudah terjadi |

`Claim` melakukan dua hal dalam satu langkah atomik: kalau kunci baru, tandai `pending`; lalu kembalikan keadaan **sebelumnya**. Pemanggil tahu apakah dia yang pertama.

### 5b. Implementasi Mongo

[mongo.go:74-98](../../extend/rps-table-treasurer/pkg/ledger/mongo.go#L74-L98)

```go
func (m *Mongo) Claim(ctx context.Context, key string) (State, error) {
	_, err := m.entries.InsertOne(ctx, bson.D{{Key: "_id", Value: key}, {Key: "state", Value: Pending}, {Key: "claimedAt", Value: time.Now().UTC()}})
	if err == nil {
		return "", nil
	}
	if !mongo.IsDuplicateKeyError(err) {
		return "", err
	}
	var doc struct {
		State State `bson:"state"`
	}
	if err := m.entries.FindOne(ctx, bson.D{{Key: "_id", Value: key}}).Decode(&doc); err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return "", fmt.Errorf("ledger entry %s vanished", key)
		}
		return "", err
	}
	return doc.State, nil
}

func (m *Mongo) MarkDone(ctx context.Context, key string) error {
	_, err := m.entries.UpdateOne(ctx, bson.D{{Key: "_id", Value: key}},
		bson.D{{Key: "$set", Value: bson.D{{Key: "state", Value: Done}, {Key: "doneAt", Value: time.Now().UTC()}}}})
	return err
}
```

Triknya: kunci ledger dijadikan `_id` dokumen. MongoDB selalu punya **unique index** di `_id`, jadi:

- `InsertOne` berhasil → kunci baru, kita yang pertama → kembalikan `""`.
- `InsertOne` gagal dengan duplicate key → sudah ada yang mengklaim → baca keadaannya (`pending` atau `done`) dan kembalikan.

Dua replica yang memproses pesan yang sama bersamaan tidak bisa sama-sama "menang": database yang memutuskan. Tidak perlu lock atau transaksi.

- `bson.D{{Key: "$set", Value: ...}}` = update Mongo `{ $set: { state: "done", doneAt: ... } }`.
- `var doc struct { State State ... }`: anonymous struct untuk membaca satu field saja.

`Memory` ([ledger.go:26-55](../../extend/rps-table-treasurer/pkg/ledger/ledger.go#L26-L55)) melakukan hal yang sama dengan map + mutex, untuk test dan `LEDGER_STORE=memory`.

Koneksi Mongo (`ConnectionString`, `NewMongo`, `ConnectWithRetry`) identik dengan milik wasit (bab 02 §4d), hanya collection-nya `ledger` dan tanpa index tambahan (index `_id` sudah cukup).

## 6. `credit`: membayar tepat sekali

[treasurer.go:118-157](../../extend/rps-table-treasurer/pkg/service/treasurer.go#L118-L157)

```go
// credit pays once per ledger key. A key found "pending" was interrupted between claiming and recording the credit;
// the wallet's recent transactions tell whether the credit reached AGS.
func (t *Treasurer) credit(ctx context.Context, tableID, userID, kind string, amount int, source string) error {
	if amount <= 0 {
		return nil
	}
	key := ledger.Key(tableID, userID, kind)
	prev, err := t.Ledger.Claim(ctx, key)
	if err != nil {
		return transient("ledger claim %s: %v", key, err)
	}
	if prev == ledger.Done {
		return nil
	}
	meta := map[string]string{"tableId": tableID, "kind": kind}
	if prev == ledger.Pending {
		paid, err := t.Wallet.HasTransaction(ctx, userID, "CREDIT", meta)
		if err != nil {
			return transient("check earlier %s for %s: %v", kind, userID, err)
		}
		if paid {
			return t.done(ctx, key)
		}
	}
	reason := "Liar's Table payout"
	if kind == "refund" {
		reason = "Liar's Table buy-in refund"
	}
	if err := t.Wallet.Credit(ctx, userID, amount, source, reason, meta); err != nil {
		return transient("%s for %s: %v", kind, userID, err)
	}
	return t.done(ctx, key)
}

func (t *Treasurer) done(ctx context.Context, key string) error {
	if err := t.Ledger.MarkDone(ctx, key); err != nil {
		return transient("ledger mark %s: %v", key, err)
	}
	return nil
}
```

Keputusan berdasarkan keadaan sebelumnya:

| `prev` | Arti | Tindakan |
| --- | --- | --- |
| `""` | pertama kali | kredit, lalu `done` |
| `done` | sudah dibayar | tidak melakukan apa-apa |
| `pending` | percobaan sebelumnya terputus | tanya wallet: ada `CREDIT` dengan `metadata.tableId` dan `kind` ini? Ada → cukup tandai `done`. Tidak ada → kredit, lalu `done` |

Kasus `pending` adalah inti ketahanannya. Timeline crash:

| Waktu | Kejadian | Ledger | Saldo B |
| --- | --- | --- | --- |
| t1 | `Claim` | `pending` | 30 |
| t2 | `Credit` 28 berhasil di AGS | `pending` | 58 |
| t3 | **pod mati** sebelum `MarkDone` | `pending` | 58 |
| t4 | pesan dikirim ulang ke pod baru; `Claim` → `pending` | `pending` | 58 |
| t5 | `HasTransaction("CREDIT", {tableId, payout})` → `true` | `done` | **58** (tidak dobel) |

Sama dengan pola `Sit` di wasit (bab 02 §6e): wallet tanpa idempotensi diakali dengan **metadata di transaksi** + status `pending` di database sendiri + kredit tanpa retry otomatis SDK.

`amount <= 0` → tidak ada yang dibayar. Pemain yang berakhir dengan 0 chip tidak mendapat kredit 0 (AGS akan menolaknya).

`source` adalah sumber transaksi wallet: `REWARD` untuk payout, `REFUND` untuk refund. Terlihat di riwayat transaksi pemain di Admin Portal.

## 7. `settleFinished` dan `record`

[treasurer.go:159-209](../../extend/rps-table-treasurer/pkg/service/treasurer.go#L159-L209)

```go
func (t *Treasurer) settleFinished(ctx context.Context, ev TableEvent) error {
	for _, s := range ev.Seats {
		if err := t.credit(ctx, ev.TableID, s.UserID, "payout", s.FinalChips, "REWARD"); err != nil {
			return err
		}
	}
	for i, s := range ev.Seats {
		if err := t.record(ctx, ev, s, ev.Seats[1-i].UserID); err != nil {
			return err
		}
	}
	return nil
}

// record adds the table to the player's stats and rps-history once. The history entry is the durable marker, as in
// the backend's progression: a player whose history already lists the table is skipped. If the process stops
// between the stat increment and the history write, a retry counts the table twice; the same known gap as Phase 5.
func (t *Treasurer) record(ctx context.Context, ev TableEvent, s EventSeat, opponentID string) error {
	matches, err := t.History.Get(ctx, s.UserID)
	if err != nil {
		return transient("read history of %s: %v", s.UserID, err)
	}
	for _, m := range matches {
		if id, _ := m["sessionId"].(string); id == ev.TableID {
			return nil
		}
	}
	incs := []agsapi.StatInc{{UserID: s.UserID, StatCode: t.Config.MatchesStat, Inc: 1}}
	if s.Outcome == "win" {
		incs = append(incs, agsapi.StatInc{UserID: s.UserID, StatCode: t.Config.WinsStat, Inc: 1})
	}
	if err := t.Stats.Increment(ctx, incs); err != nil {
		return transient("stats of %s: %v", s.UserID, err)
	}
	resolvedAt := ev.FinishedAt
	if resolvedAt == "" {
		resolvedAt = time.Now().UTC().Format(time.RFC3339)
	}
	entry := map[string]any{
		"sessionId": ev.TableID, "mode": "liars-table", "outcome": s.Outcome, "opponentId": opponentID,
		"finalChips": s.FinalChips, "houseRule": ev.HouseRule, "resolvedAt": resolvedAt,
	}
	next := append([]map[string]any{entry}, matches...)
	if len(next) > historyLimit {
		next = next[:historyLimit]
	}
	if err := t.History.Put(ctx, s.UserID, next); err != nil {
		return transient("write history of %s: %v", s.UserID, err)
	}
	return nil
}
```

Urutan: **uang dulu**, baru stat dan riwayat. Kalau pencatatan stat gagal, uang tetap aman di ledger; pesan diulang, `credit` melihat `done` dan melewatinya, lalu `record` dicoba lagi.

`record` tidak memakai ledger. Penandanya adalah **riwayat itu sendiri**: kalau `rps-history` pemain sudah berisi entri dengan `sessionId` meja ini, stat dan riwayat dianggap sudah tercatat. Ini pola yang sama dengan backend Fastify untuk mode klasik.

Celah yang diketahui (komentar di kode): kalau proses mati **di antara** `Increment` dan `Put`, retry menambah stat sekali lagi. Stat bisa lebih satu; uang tidak pernah salah. Celah yang sama sudah tercatat sejak Phase 5.

Syntax:

- `ev.Seats[1-i].UserID`: lawan dari kursi `i`, trik dua kursi yang sama dengan `PlayHand`.
- `if id, _ := m["sessionId"].(string); id == ev.TableID`: type assertion dua nilai di dalam `if` (primer §18). `m` adalah `map[string]any` hasil decode JSON.
- `[]agsapi.StatInc{{...}}`: slice berisi satu struct; tipe elemen tidak perlu ditulis ulang di dalam.
- `append([]map[string]any{entry}, matches...)`: entri baru di **depan**, lalu semua entri lama (`matches...` = spread). Riwayat terbaru di indeks 0.
- `next[:historyLimit]`: simpan maksimal 20 entri.

Entri riwayat Pemain B:

```json
{
  "sessionId": "a1b2c3",
  "mode": "liars-table",
  "outcome": "win",
  "opponentId": "<Pemain A>",
  "finalChips": 28,
  "houseRule": "NONE",
  "resolvedAt": "2026-11-27T10:04:30Z"
}
```

## 8. `settleCancelled`: refund hanya yang benar-benar terdebit

[treasurer.go:211-232](../../extend/rps-table-treasurer/pkg/service/treasurer.go#L211-L232)

```go
func (t *Treasurer) settleCancelled(ctx context.Context, ev TableEvent) error {
	for _, s := range ev.Seats {
		switch s.BuyInState {
		case "done":
		case "pending":
			// The referee stopped mid-debit. Refund only a debit that actually happened.
			debited, err := t.Wallet.HasTransaction(ctx, s.UserID, "DEBIT", map[string]string{"tableId": ev.TableID, "kind": "buyin"})
			if err != nil {
				return transient("check buy-in of %s: %v", s.UserID, err)
			}
			if !debited {
				continue
			}
		default:
			continue
		}
		if err := t.credit(ctx, ev.TableID, s.UserID, "refund", s.BuyIn, "REFUND"); err != nil {
			return err
		}
	}
	return nil
}
```

Contoh: Pemain A duduk (bayar 20), Pemain B tidak pernah duduk. Setelah 60 detik wasit menerbitkan:

```json
{ "type": "TABLE_CANCELLED", "seats": [
  { "userId": "<Pemain A>", "buyIn": 20, "buyInState": "done" },
  { "userId": "<Pemain B>", "buyIn": 20, "buyInState": "" } ] }
```

| `buyInState` | Arti | Tindakan |
| --- | --- | --- |
| `done` | pasti terdebit | refund 20 |
| `pending` | wasit terputus di tengah debit | cek wallet: ada `DEBIT` dengan `{tableId, kind: buyin}`? Ada → refund. Tidak → lewati |
| `""` | tidak pernah duduk | lewati |

Syntax `switch` Go: `case "done":` yang kosong **tidak** jatuh ke case berikutnya (tidak ada fall-through, primer §11). Ia hanya keluar dari `switch` lalu lanjut ke `t.credit(...)`. `continue` di dalam `switch` melompati sisa iterasi `for`.

Refund juga lewat `credit`, dengan kind `refund`. Jadi refund pun dilindungi ledger.

## 9. `pkg/agsapi`

[agsapi.go:25-50](../../extend/rps-table-treasurer/pkg/agsapi/agsapi.go#L25-L50)

```go
type Wallet interface {
	// Credit adds RPSC. source is REWARD (payout) or REFUND. Never retried automatically: a lost reply must not
	// become a second credit; the ledger and HasTransaction settle it instead.
	Credit(ctx context.Context, userID string, amount int, source, reason string, meta map[string]string) error
	HasTransaction(ctx context.Context, userID, action string, meta map[string]string) (bool, error)
}

type StatInc struct {
	UserID   string
	StatCode string
	Inc      float64
}

type Stats interface {
	Increment(ctx context.Context, incs []StatInc) error
}

// History is the server-owned player record rps-history: {"matches":[entry, ...]}, newest first.
type History interface {
	Get(ctx context.Context, userID string) ([]map[string]any, error)
	Put(ctx context.Context, userID string, matches []map[string]any) error
}

type Notifier interface {
	Notify(ctx context.Context, userID, topic, message string) error
}
```

Implementasi singkat:

| Method | Baris | Endpoint SDK | Catatan |
| --- | --- | --- | --- |
| `Credit` | [62-73](../../extend/rps-table-treasurer/pkg/agsapi/agsapi.go#L62-L73) | `CreditUserWalletShort` | `MaxTries: 1` seperti `Debit` di wasit; metadata `{tableId, kind}` |
| `HasTransaction` | [75-89](../../extend/rps-table-treasurer/pkg/agsapi/agsapi.go#L75-L89) | `ListUserCurrencyTransactionsShort` | 20 transaksi terakhir, sama dengan wasit |
| `MetadataMatches` | [91-107](../../extend/rps-table-treasurer/pkg/agsapi/agsapi.go#L91-L107) | | round-trip JSON (bab 02 §8c). Huruf besar karena dipakai test |
| `Increment` | [109-122](../../extend/rps-table-treasurer/pkg/agsapi/agsapi.go#L109-L122) | `BulkIncUserStatItemValueShort` | satu panggilan untuk beberapa stat |
| `Get` | [124-146](../../extend/rps-table-treasurer/pkg/agsapi/agsapi.go#L124-L146) | `AdminGetPlayerRecordHandlerV1Short` | 404 → riwayat kosong; isi yang tak terbaca → mulai list baru |
| `Put` | [148-158](../../extend/rps-table-treasurer/pkg/agsapi/agsapi.go#L148-L158) | `AdminPutPlayerRecordHandlerV1Short` | `__META.set_by: SERVER` |
| `Notify` | [160-165](../../extend/rps-table-treasurer/pkg/agsapi/agsapi.go#L160-L165) | Lobby free-form | topic `rps_table_settled` |

Dua yang perlu dilihat lebih dekat:

[agsapi.go:109-122](../../extend/rps-table-treasurer/pkg/agsapi/agsapi.go#L109-L122)

```go
func (a *AGS) Increment(ctx context.Context, incs []StatInc) error {
	body := make([]*socialclientmodels.BulkUserStatItemInc, 0, len(incs))
	for _, inc := range incs {
		userID, statCode := inc.UserID, inc.StatCode
		body = append(body, &socialclientmodels.BulkUserStatItemInc{UserID: &userID, StatCode: &statCode, Inc: inc.Inc})
	}
	_, err := a.Statistics.BulkIncUserStatItemValueShort(&user_statistic.BulkIncUserStatItemValueParams{
		Namespace: a.Namespace, Body: body, Context: ctx,
	})
	if err != nil {
		return fmt.Errorf("increment stats: %w", err)
	}
	return nil
}
```

- `make([]T, 0, n)`: slice kosong dengan kapasitas `n`. `append` tidak perlu mengalokasi ulang memori.
- `userID, statCode := inc.UserID, inc.StatCode` **di dalam** loop, lalu `&userID`: model SDK butuh `*string`. Mengambil alamat variabel lokal per iterasi memastikan setiap elemen menunjuk ke string-nya sendiri.

[agsapi.go:148-158](../../extend/rps-table-treasurer/pkg/agsapi/agsapi.go#L148-L158)

```go
func (a *AGS) Put(ctx context.Context, userID string, matches []map[string]any) error {
	// AGS: set_by SERVER keeps the record read-only for the player, matching the backend's writes.
	body := map[string]any{"matches": matches, "__META": map[string]any{"set_by": "SERVER", "is_public": false}}
	_, err := a.Records.AdminPutPlayerRecordHandlerV1Short(&admin_player_record.AdminPutPlayerRecordHandlerV1Params{
		Namespace: a.Namespace, UserID: userID, Key: a.HistoryKey, Body: body, Context: ctx,
	})
	if err != nil {
		return fmt.Errorf("write %s: %w", a.HistoryKey, err)
	}
	return nil
}
```

`__META.set_by: "SERVER"` adalah konsep Cloud Save: record yang ditulis server **tidak bisa diubah pemain** lewat endpoint publik. Tanpa ini, pemain bisa menulis sendiri riwayat menang palsu. `is_public: false` = hanya pemilik (dan server) yang bisa membaca.

## 10. `main.go` (ringkas)

Pola yang sama dengan wasit. Bagian yang kita tulis:

[main.go:180-224](../../extend/rps-table-treasurer/main.go#L180-L224)

```go
	// Ledger (ADR 009): the treasurer's own Extend NoSQL database, or memory for a quick local run
	// (LEDGER_STORE=memory; double payment protection then lasts only as long as the process).
	var ldg ledger.Ledger
	if common.GetEnv("LEDGER_STORE", "mongo") == "memory" {
		ldg = ledger.NewMemory()
		logger.Warn("using in-memory ledger; do not use with more than one replica")
	} else {
		host, caFile := common.GetEnv("DOCDB_HOST", "mongodb:27017"), common.GetEnv("DOCDB_CA_CERT_FILE_PATH", "")
		database := common.GetEnv("DOCDB_DATABASE_NAME", "table_treasury")
		uri := ledger.ConnectionString(host, common.GetEnv("DOCDB_USERNAME", "admin"), common.GetEnv("DOCDB_PASSWORD", "password"), caFile)
		logger.Info("opening the ledger", "host", host, "database", database, "tls", caFile != "")
		budget := time.Duration(common.GetEnvInt("DOCDB_CONNECT_SECONDS", 120)) * time.Second
		mongoLedger, err := ledger.ConnectWithRetry(context.Background(), uri, database, budget, logger)
		if err != nil {
			logger.Error("failed to open the ledger", "error", err)
			os.Exit(1)
		}
		defer func() {
			closeCtx, closeCancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer closeCancel()
			_ = mongoLedger.Close(closeCtx)
		}()
		ldg = mongoLedger
	}

	ags := &agsapi.AGS{
		Namespace:  namespace,
		Currency:   common.GetEnv("TABLE_CURRENCY", "RPSC"),
		HistoryKey: common.GetEnv("HISTORY_RECORD_KEY", "rps-history"),
		Wallets:    &platform.WalletService{Client: factory.NewPlatformClient(configRepo), TokenRepository: tokenRepo},
		Statistics: &social.UserStatisticService{Client: factory.NewSocialClient(configRepo), TokenRepository: tokenRepo},
		Records:    &cloudsave.AdminPlayerRecordService{Client: factory.NewCloudsaveClient(configRepo), TokenRepository: tokenRepo},
		Lobby:      &lobby.NotificationService{Client: factory.NewLobbyClient(configRepo), TokenRepository: tokenRepo},
	}
	treasurer := &service.Treasurer{
		Config: service.Config{
			Namespace:    namespace,
			Topic:        common.GetEnv("TABLE_EVENTS_TOPIC", "rps-table-events"),
			SettledTopic: common.GetEnv("TABLE_SETTLED_TOPIC", "rps_table_settled"),
			WinsStat:     common.GetEnv("WINS_STAT_CODE", "rps-wins"),
			MatchesStat:  common.GetEnv("MATCHES_STAT_CODE", "rps-matches"),
		},
		Ledger: ldg, Wallet: ags, Stats: ags, History: ags, Notifier: ags, Log: logger,
	}
	pb.RegisterAsyncMessagingConsumerServiceServer(s, treasurer)
```

Perbedaan dengan wasit:

- **Tidak ada auth interceptor.** Yang memanggil `onMessage` adalah sidecar di dalam pod yang sama, bukan pemain dari internet. Port gRPC app ini tidak diekspos keluar.
- **Tidak ada gateway HTTP.** Event Handler tidak punya REST API.
- Stat (`rps-wins`, `rps-matches`) dan key Cloud Save (`rps-history`) sama dengan yang dipakai backend Fastify. Liar's Table ikut mengisi statistik dan riwayat yang sudah ada, sehingga leaderboard dan achievement ikut bergerak.
- Login client_credentials ([main.go:162-176](../../extend/rps-table-treasurer/main.go#L162-L176)) memakai IAM client `extend-rps-table-treasurer` yang dibuat CSM.

## 11. Test

[treasurer_test.go](../../extend/rps-table-treasurer/pkg/service/treasurer_test.go) memakai `fakeAGS` (wallet, stat, riwayat, notifikasi dalam map) dan `ledger.NewMemory()`:

| Test | Yang dibuktikan |
| --- | --- |
| `TestFinishedTablePaysAndRecordsOnceEvenWhenDelivered3Times` | pesan yang sama dikirim 3× → alice dibayar 28 **sekali**, bob 12 sekali; `rps-wins` hanya alice; riwayat satu entri `mode: liars-table` |
| `TestPendingLedgerEntryIsCheckedAgainstTheWallet` | ledger `pending` + kredit sudah ada di wallet → tidak membayar ulang, ledger jadi `done` |
| `TestTransientFailureIsRetriedWithoutDoublePay` | kredit pertama gagal → `Unavailable`; pengiriman ulang membayar tepat sekali |
| `TestCancelledTableRefundsOnlyRealBuyIns` | dua kursi `pending`: carol yang terbukti terdebit di-refund 20 tepat sekali (pesan dikirim 2×), dave yang tidak pernah terdebit tidak mendapat apa-apa. Meja batal tidak menambah stat atau riwayat |
| `TestBrokenAndForeignMessages` | JSON rusak → `InvalidArgument`; topic/namespace lain → diabaikan tanpa error |

[treasurer_test.go:126-146](../../extend/rps-table-treasurer/pkg/service/treasurer_test.go#L126-L146)

```go
func TestFinishedTablePaysAndRecordsOnceEvenWhenDelivered3Times(t *testing.T) {
	f := newFake()
	tr := newTreasurer(f, ledger.NewMemory())
	for i := 0; i < 3; i++ {
		if _, err := tr.OnMessage(context.Background(), message(t, finished())); err != nil {
			t.Fatal(err)
		}
	}
	if n, total := f.credits("alice", "payout"); n != 1 || total != 28 {
		t.Fatalf("alice paid %d times, %d RPSC", n, total)
	}
	if n, total := f.credits("bob", "payout"); n != 1 || total != 12 {
		t.Fatalf("bob paid %d times, %d RPSC", n, total)
	}
	if f.stats["alice|rps-wins"] != 1 || f.stats["alice|rps-matches"] != 1 || f.stats["bob|rps-matches"] != 1 || f.stats["bob|rps-wins"] != 0 {
		t.Fatalf("stats %v", f.stats)
	}
	if len(f.history["alice"]) != 1 || f.history["alice"][0]["mode"] != "liars-table" || f.history["alice"][0]["opponentId"] != "bob" {
		t.Fatalf("history %v", f.history["alice"])
	}
}
```

Test ini adalah definisi "idempotent" dalam bentuk kode: hasil setelah tiga pengiriman = hasil setelah satu pengiriman.

`if n, total := f.credits(...); n != 1 || total != 28`: function dengan dua nilai kembali, dideklarasikan dan dicek dalam satu `if`.

## 12. Ringkasan kegagalan dan pengamannya

| Kejadian | Pengaman |
| --- | --- |
| Pesan sama datang berkali-kali | ledger `tableId\|userId\|kind` dengan `_id` unik |
| Pod mati sesudah kredit, sebelum ledger `done` | `pending` → cek `HasTransaction` dengan metadata |
| SDK mengulang kredit otomatis | `RetryPolicy MaxTries: 1` |
| AGS gangguan sementara | `Unavailable` → pesan dikirim ulang; langkah yang sudah `done` dilewati |
| Pesan rusak | `InvalidArgument` → dibuang, tidak menyumbat antrean |
| Pesan dari topic/namespace lain | diabaikan |
| Meja batal saat debit setengah jalan | `buyInState: pending` + cek `DEBIT` sebelum refund |
| Stat tercatat dua kali | riwayat `rps-history` sebagai penanda. Celah sempit (mati di antara stat dan riwayat) diketahui dan diterima |
| Pemain memalsukan riwayat | Cloud Save `set_by: SERVER` |
| Notifikasi Lobby gagal | hanya di-log; uang sudah beres, client membaca wallet sendiri |

---

Sebelumnya: [02 · rps-liars-table](02-rps-liars-table.md) · Berikutnya: [04 · Menjalankan dan menguji](04-jalan-dan-uji.md)
