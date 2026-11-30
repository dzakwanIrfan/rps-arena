# 01 · rps-house-rules (Override Session Manager)

> **Intinya:** saat AGS membuat game session dari template `rps-table`, AGS bertanya dulu ke app ini lewat gRPC. App ini mengundi satu **house rule** (aturan tambahan meja), menuliskannya ke `attributes` session, lalu mengembalikan session itu. Session lain dikembalikan apa adanya.

| | |
| --- | --- |
| Jenis Extend | **Override** (dulu disebut "gRPC plugin"): AGS yang memanggil app kita |
| Fitur yang di-override | Session Manager, hook `OnSessionCreated` |
| Template asal | `session-manager-grpc-plugin-server-go` @ `f60cdc9` |
| Kode yang kita tulis | [pkg/server/grpcserver.go](../../extend/rps-house-rules/pkg/server/grpcserver.go) (seluruhnya) dan [grpcserver_test.go](../../extend/rps-house-rules/pkg/server/grpcserver_test.go). Di `main.go` hanya satu baris yang diubah |
| Memanggil AGS? | Tidak. App ini hanya menjawab |

## 1. Skenario dulu

Pemain A dan Pemain B menekan "Play Liar's Table · 20 RPSC". Matchmaking pool `rps-table` mempertemukan mereka. Session service lalu membuat game session dari template `rps-table`.

Template itu punya konfigurasi khusus (dipasang `pnpm ags:setup`, [ags-setup.mjs:128-139](../../scripts/ags-setup.mjs#L128-L139)):

```js
grpcSessionConfig: { appName: 'rps-house-rules', functionFlag: 1 },
```

Artinya: "sebelum session ini jadi, panggil app Extend `rps-house-rules`, hanya untuk event *created*". `functionFlag` adalah bitmask; `1` = `OnSessionCreated` saja.

Urutannya:

```text
Matchmaking ──(buat session rps-table)──► Session service
                                              │
                                              │ gRPC OnSessionCreated(session)
                                              ▼
                                        rps-house-rules
                                              │ undi: DOUBLE_STAKES
                                              │ attributes.house_rule = "DOUBLE_STAKES"
                                              ▼
                                        Session service menyimpan session HASIL jawaban
                                              │
                                              ▼
                              Pemain A, Pemain B, dan wasit membaca attributes
```

Contoh hasil di session:

```json
{
  "configurationName": "rps-table",
  "attributes": { "house_rule": "BANNED_MOVE", "banned_move": "paper" }
}
```

Dengan `BANNED_MOVE`, tidak ada pemain yang boleh memakai `paper` di meja itu. Wasit (bab 02) membaca attribute ini dan menolak move yang dilarang.

### Empat house rule

| Rule | Bobot | Efek di wasit |
| --- | --- | --- |
| `NONE` | 40% | normal |
| `INVERSION` | 20% | pemenang suit dibalik: yang biasanya kalah justru menang |
| `DOUBLE_STAKES` | 20% | taruhan per hand 8 chip, bukan 4 |
| `BANNED_MOVE` | 20% | satu move (acak) dilarang, disimpan di `banned_move` |

## 2. Kontrak: `session-manager.proto`

File ini datang dari template. Kita tidak mengubahnya; kita hanya mengimplementasikan service-nya.

[session-manager.proto:19-26](../../extend/rps-house-rules/pkg/proto/session-manager.proto#L19-L26)

```proto
service SessionManager {
  rpc OnSessionCreated(SessionCreatedRequest) returns (SessionResponse);
  rpc OnSessionUpdated(SessionUpdatedRequest) returns (google.protobuf.Empty);
  rpc OnSessionDeleted(SessionDeletedRequest) returns (google.protobuf.Empty);
  rpc OnPartyCreated(PartyCreatedRequest) returns (PartyResponse);
  rpc OnPartyUpdated(PartyUpdatedRequest) returns (google.protobuf.Empty);
  rpc OnPartyDeleted(PartyDeletedRequest) returns (google.protobuf.Empty);
}
```

Syntax proto:

- `service` = kumpulan RPC. `rpc Nama(Request) returns (Response)` = satu method.
- `google.protobuf.Empty` = jawaban kosong. Hook `Updated`/`Deleted` hanya **pemberitahuan**; AGS tidak memakai jawabannya.
- `OnSessionCreated` dan `OnPartyCreated` mengembalikan session. Di sinilah override bisa **mengubah** session sebelum disimpan.

Bentuk session yang diterima (dipotong ke field yang kita pakai):

[session-manager.proto:93-109](../../extend/rps-house-rules/pkg/proto/session-manager.proto#L93-L109)

```proto
message BaseSession {
  bool is_active = 1;
  bool is_full = 2;
  int32 version = 3;
  string id = 4;
  string namespace = 5;
  string created_by = 6;
  string configuration_name = 7;
  string leader_id = 8;
  google.protobuf.Timestamp created_at = 9;
  google.protobuf.Timestamp expired_at = 10;
  google.protobuf.Timestamp updated_at = 11;
  google.protobuf.Struct attributes = 12;
  google.protobuf.Struct storages = 13;
  Configuration configuration = 14;
  repeated User members = 15;
}
```

- `= 1`, `= 2`, ... adalah **field number**, identitas field di format biner protobuf. Bukan nilai default.
- `repeated User members` = list/array.
- `google.protobuf.Struct attributes` = objek JSON bebas. Di Go menjadi `*structpb.Struct`, yang isinya `Fields map[string]*structpb.Value`.
- `configuration_name` di proto menjadi `ConfigurationName` di Go (generator mengubah snake_case ke CamelCase) dengan getter `GetConfigurationName()`.

`GameSession` membungkus `BaseSession` di field `session = 10`, ditambah info matchmaking (`match_pool`, `teams`, ...). Karena itu kode memanggil `req.GetSession().GetSession()`: yang pertama `GameSession`, yang kedua `BaseSession`.

## 3. Walkthrough `grpcserver.go`

### 3a. Komentar package: aturan terpenting

[grpcserver.go:1-8](../../extend/rps-house-rules/pkg/server/grpcserver.go#L1-L8)

```go
// Package server is the RPS Arena Session Manager override (ADR 009). When a game session is created from the
// rps-table template it draws one house rule and writes it into the session's attributes, where both players and
// the Liar's Table referee read it. Every other session passes through untouched.
//
// AGS: the session service replaces the session with whatever OnSessionCreated returns, so the handler always returns
// the incoming session itself with only the attributes added. If this app is down, AGS creates the session unchanged
// and the referee plays NONE.
package server
```

Dua fakta AGS yang membentuk seluruh desain:

1. **AGS mengganti, bukan menggabungkan.** Kalau handler mengembalikan session baru yang hanya berisi `attributes`, member dan konfigurasi akan hilang. Maka handler selalu mengembalikan **objek yang sama** yang ia terima, hanya ditambah attribute.
2. **Kalau app mati, session tetap dibuat** tanpa attribute. Wasit lalu membaca attribute kosong sebagai `NONE` (`table.ParseRule`, bab 02). Game tidak macet karena satu app Extend down.

### 3b. Data aturan

[grpcserver.go:22-40](../../extend/rps-house-rules/pkg/server/grpcserver.go#L22-L40)

```go
const (
	AttrHouseRule  = "house_rule"
	AttrBannedMove = "banned_move"
)

type weightedRule struct {
	name   string
	weight int
}

// Rules and their weights out of 100. Keep in sync with HOUSE_RULES in packages/shared/src/liars.ts.
var rules = []weightedRule{
	{"NONE", 40},
	{"INVERSION", 20},
	{"DOUBLE_STAKES", 20},
	{"BANNED_MOVE", 20},
}

var moves = []string{"rock", "paper", "scissors"}
```

- `const ( ... )` = beberapa konstanta dalam satu blok. Nama attribute ditaruh di konstanta supaya tidak ada typo `"house_rules"` di tempat lain.
- `weightedRule` huruf kecil → hanya dipakai di package ini (primer §1).
- `[]weightedRule{ {"NONE", 40}, ... }` = slice berisi struct. `{"NONE", 40}` mengisi field **berdasarkan urutan** (`name`, lalu `weight`). Cara ini hanya enak untuk struct kecil; struct besar selalu ditulis `{Name: ..., Weight: ...}`.
- Komentar "Keep in sync" mengingatkan bahwa client TypeScript punya daftar yang sama untuk teks UI.

### 3c. `Draw`: undian berbobot

[grpcserver.go:42-60](../../extend/rps-house-rules/pkg/server/grpcserver.go#L42-L60)

```go
// Draw picks a house rule, and the banned move when the rule is BANNED_MOVE.
func Draw(rng *rand.Rand) (rule, banned string) {
	total := 0
	for _, r := range rules {
		total += r.weight
	}
	n := rng.IntN(total)
	for _, r := range rules {
		if n < r.weight {
			rule = r.name
			break
		}
		n -= r.weight
	}
	if rule == "BANNED_MOVE" {
		banned = moves[rng.IntN(len(moves))]
	}
	return rule, banned
}
```

Syntax baru:

- `(rule, banned string)` = **named return values**. Dua variabel string sudah dideklarasikan (isi awal `""`) dan dikembalikan di akhir. `rule` dan `banned` sama-sama `string`, jadi tipenya cukup ditulis sekali.
- `rng.IntN(total)` = angka acak `0` sampai `total-1`. `rng` dikirim dari luar supaya test bisa memakai seed tetap.

Cara kerjanya dengan angka nyata. `total` = 40+20+20+20 = 100. Misal `n = 67`:

| Langkah | `r` | `n < r.weight`? | `n` sesudahnya |
| --- | --- | --- | --- |
| 1 | NONE (40) | 67 < 40? tidak | 67 − 40 = 27 |
| 2 | INVERSION (20) | 27 < 20? tidak | 27 − 20 = 7 |
| 3 | DOUBLE_STAKES (20) | 7 < 20? **ya** | → `rule = "DOUBLE_STAKES"`, `break` |

Jadi `n` 0–39 → NONE, 40–59 → INVERSION, 60–79 → DOUBLE_STAKES, 80–99 → BANNED_MOVE. Kalau hasilnya `BANNED_MOVE`, satu move diundi lagi dari tiga.

### 3d. Struct server dan constructor

[grpcserver.go:62-76](../../extend/rps-house-rules/pkg/server/grpcserver.go#L62-L76)

```go
type SessionManager struct {
	sessionmanager.UnimplementedSessionManagerServer
	Template string // rps-table
	Log      *slog.Logger

	mu  sync.Mutex
	rng *rand.Rand
}

func New(template string, log *slog.Logger, rng *rand.Rand) *SessionManager {
	if rng == nil {
		rng = rand.New(rand.NewPCG(rand.Uint64(), rand.Uint64()))
	}
	return &SessionManager{Template: template, Log: log, rng: rng}
}
```

- Baris pertama struct adalah **embedding** `UnimplementedSessionManagerServer` (primer §19). Kita menimpa keenam method-nya di bawah.
- `Template` diisi dari env `TABLE_SESSION_TEMPLATE` (default `rps-table`). Tidak di-hardcode, supaya bisa diganti tanpa build ulang.
- `mu` dan `rng` huruf kecil: field privat. `rand.Rand` tidak aman dipakai beberapa goroutine sekaligus, jadi aksesnya dijaga `mu` (primer §15) lewat method `draw()` di [grpcserver.go:78-82](../../extend/rps-house-rules/pkg/server/grpcserver.go#L78-L82).
- `New` adalah **constructor** gaya Go: function biasa yang mengembalikan pointer. Go tidak punya keyword `constructor`.
- `rand.NewPCG(seed1, seed2)` = generator PCG dari `math/rand/v2`. Di produksi seed-nya acak; di test diisi angka tetap (`rand.NewPCG(1, 1)`) supaya hasilnya bisa diulang.

### 3e. `OnSessionCreated`: inti app

[grpcserver.go:84-107](../../extend/rps-house-rules/pkg/server/grpcserver.go#L84-L107)

```go
func (s *SessionManager) OnSessionCreated(_ context.Context, req *sessionmanager.SessionCreatedRequest) (*sessionmanager.SessionResponse, error) {
	gs := req.GetSession()
	if gs == nil || gs.GetSession() == nil || gs.GetSession().GetConfigurationName() != s.Template {
		return &sessionmanager.SessionResponse{Session: gs}, nil
	}
	sess := gs.GetSession()
	if sess.Attributes == nil {
		sess.Attributes = &structpb.Struct{}
	}
	if sess.Attributes.Fields == nil {
		sess.Attributes.Fields = map[string]*structpb.Value{}
	}
	if existing := sess.Attributes.Fields[AttrHouseRule]; existing != nil && existing.GetStringValue() != "" {
		// A retried create keeps the rule it already has.
		return &sessionmanager.SessionResponse{Session: gs}, nil
	}
	rule, banned := s.draw()
	sess.Attributes.Fields[AttrHouseRule] = structpb.NewStringValue(rule)
	if banned != "" {
		sess.Attributes.Fields[AttrBannedMove] = structpb.NewStringValue(banned)
	}
	s.Log.Info("house rule set", "session", sess.GetId(), "rule", rule, "bannedMove", banned)
	return &sessionmanager.SessionResponse{Session: gs}, nil
}
```

Baris per baris:

| Baris | Yang terjadi | Contoh |
| --- | --- | --- |
| signature | `_ context.Context`: parameter wajib dari interface, tapi tidak dipakai, jadi dinamai `_` | |
| `gs := req.GetSession()` | ambil `GameSession`. Getter `Get...()` hasil generator aman dipanggil pada `nil` (mengembalikan zero value, tidak panic) | |
| `if gs == nil \|\| ... != s.Template` | **guard**: request aneh, atau session dari template lain (mis. `rps-duel`) → kembalikan apa adanya | session `rps-duel` lewat tanpa perubahan |
| `if sess.Attributes == nil` | session tanpa attributes sama sekali → buat struct kosong dulu, supaya baris berikutnya tidak panic | |
| `if ...Fields == nil` | sama, untuk map di dalamnya. Menulis ke map `nil` di Go = **panic** | |
| `if existing := ...; existing != nil && ...` | **idempotensi**: kalau AGS mengulang panggilan (retry) dan rule sudah ada, rule lama dipertahankan | retry tidak mengganti `INVERSION` jadi `NONE` |
| `rule, banned := s.draw()` | undi (thread-safe) | `"BANNED_MOVE"`, `"paper"` |
| `Fields[AttrHouseRule] = structpb.NewStringValue(rule)` | tulis attribute. `structpb.NewStringValue` membungkus string Go jadi nilai JSON protobuf | `house_rule: "BANNED_MOVE"` |
| `if banned != ""` | `banned_move` hanya ditulis untuk rule `BANNED_MOVE` | `banned_move: "paper"` |
| `s.Log.Info(...)` | log terstruktur `slog`: pesan + pasangan key/value | |
| `return &...{Session: gs}` | kembalikan **objek asli** `gs` yang sudah dimodifikasi | member, pool, konfigurasi utuh |

Perhatikan bahwa `sess` adalah **pointer** ke bagian dalam `gs`. Mengubah `sess.Attributes` otomatis mengubah `gs` (primer §8). Karena itu cukup mengembalikan `gs`.

### 3f. Hook lain: no-op

[grpcserver.go:109-113](../../extend/rps-house-rules/pkg/server/grpcserver.go#L109-L113)

```go
// The rps-table template registers only the create hook (functionFlag 1). These stay harmless if more are enabled.

func (s *SessionManager) OnSessionUpdated(context.Context, *sessionmanager.SessionUpdatedRequest) (*emptypb.Empty, error) {
	return &emptypb.Empty{}, nil
}
```

Lima method lain ([grpcserver.go:109-129](../../extend/rps-house-rules/pkg/server/grpcserver.go#L109-L129)) tidak melakukan apa-apa. `OnPartyCreated` mengembalikan session party yang masuk, dengan alasan yang sama seperti 3a. Parameter tanpa nama (`context.Context, *...Request`) adalah syntax Go untuk "parameter ini ada tapi tidak dipakai".

Kenapa tetap ditulis, padahal `Unimplemented...` sudah ada? Kalau suatu hari `functionFlag` dinaikkan, `Unimplemented` akan menjawab error *unimplemented* dan bisa menggagalkan update session. No-op yang eksplisit lebih aman.

## 4. `main.go` (template, ringkas)

Hampir seluruh `main.go` berasal dari template. Yang perlu kamu tahu:

| Blok | Baris | Isi |
| --- | --- | --- |
| Logging & tracing | [main.go:83-149](../../extend/rps-house-rules/main.go#L83-L149) | `slog` JSON ke stdout, interceptor logging gRPC, OpenTelemetry. Boleh dilewati |
| Auth interceptor | [main.go:151-174](../../extend/rps-house-rules/main.go#L151-L174) | memvalidasi token yang dikirim **AGS** saat memanggil app ini. Detail di bawah |
| Daftar server | [main.go:176-182](../../extend/rps-house-rules/main.go#L176-L182) | satu-satunya baris yang kita ubah: `server.New(common.GetEnv("TABLE_SESSION_TEMPLATE", "rps-table"), logger, nil)` |
| Reflection & health | [main.go:184-189](../../extend/rps-house-rules/main.go#L184-L189) | gRPC reflection (agar tool seperti `grpcurl` bisa melihat method) dan health check untuk Kubernetes |
| Metrics | [main.go:191-204](../../extend/rps-house-rules/main.go#L191-L204) | Prometheus di port 8080 `/metrics` |
| Serve | [main.go:208-227](../../extend/rps-house-rules/main.go#L208-L227) | listen gRPC (port 6565) di goroutine, lalu tunggu `SIGTERM` |

[main.go:176-182](../../extend/rps-house-rules/main.go#L176-L182)

```go
	gRPCServer := grpc.NewServer(
		grpc.StatsHandler(otelgrpc.NewServerHandler()),
		grpc.ChainUnaryInterceptor(unaryServerInterceptors...),
		grpc.ChainStreamInterceptor(streamServerInterceptors...),
	)
	service := server.New(common.GetEnv("TABLE_SESSION_TEMPLATE", "rps-table"), logger, nil)
	registered_v1.RegisterSessionManagerServer(gRPCServer, service)
```

- `unaryServerInterceptors...` = **spread** slice menjadi argumen satu per satu (seperti `...arr` di JS).
- **Interceptor** = middleware gRPC. Setiap request lewat rantai interceptor (metrics → logging → auth) sebelum sampai ke `OnSessionCreated`.
- `RegisterSessionManagerServer` (generated) mendaftarkan objek kita sebagai implementasi service `SessionManager`.
- `rng` dikirim `nil`, jadi `New` membuat generator dengan seed acak.

**Auth di app Override.** Yang memanggil app ini adalah AGS sendiri, membawa token di metadata `authorization`. Interceptor template ([authServerInterceptor.go:63-94](../../extend/rps-house-rules/pkg/common/authServerInterceptor.go#L63-L94)) memvalidasi token itu terhadap namespace (`Validator.Validate(token, nil, &namespace, nil)`). Parameter permission `nil` berarti: token sah dan namespace cocok sudah cukup. App ini sendiri tidak punya permission IAM apa pun karena tidak pernah memanggil AGS.

## 5. Test

[grpcserver_test.go](../../extend/rps-house-rules/pkg/server/grpcserver_test.go) berisi empat test:

| Test | Yang dibuktikan |
| --- | --- |
| `TestOtherTemplatesPassThroughUnchanged` | session `rps-duel` keluar **identik** (`proto.Equal`) dengan yang masuk |
| `TestTableSessionGetsARuleAndKeepsEverythingElse` | session `rps-table` mendapat rule, dan attribute lain (`keep: me`), 2 member, id, match pool tetap ada. `banned_move` ada **hanya** jika rule = `BANNED_MOVE` |
| `TestRetriedCreateKeepsItsRule` | session yang sudah punya `INVERSION` tidak diundi ulang |
| `TestDrawFollowsTheWeights` | 20.000 undian: tiap rule muncul dalam ±2% dari bobotnya, dan ketiga move pernah dilarang |

Potongan yang menarik:

[grpcserver_test.go:32-43](../../extend/rps-house-rules/pkg/server/grpcserver_test.go#L32-L43)

```go
func TestOtherTemplatesPassThroughUnchanged(t *testing.T) {
	sm := New("rps-table", quiet(), rand.New(rand.NewPCG(1, 1)))
	req := created("rps-duel", map[string]any{"keep": "me"})
	want := proto.Clone(req.GetSession())
	res, err := sm.OnSessionCreated(context.Background(), req)
	if err != nil {
		t.Fatal(err)
	}
	if !proto.Equal(res.GetSession(), want) {
		t.Fatalf("session changed:\n got %v\nwant %v", res.GetSession(), want)
	}
}
```

- `proto.Clone` membuat salinan dalam (deep copy) **sebelum** handler dipanggil. Ini penting: handler mengubah objek lewat pointer, jadi tanpa salinan kita akan membandingkan objek dengan dirinya sendiri dan test selalu lulus.
- `proto.Equal` membandingkan dua message protobuf field per field.
- `context.Background()` = context kosong untuk test (primer §16).

## 6. Apa yang terjadi kalau gagal

| Kejadian | Akibat | Kenapa aman |
| --- | --- | --- |
| App mati atau lambat | session `rps-table` tetap dibuat tanpa `house_rule` | wasit memakai `NONE` ([table.go:41-50](../../extend/rps-liars-table/pkg/table/table.go#L41-L50)) |
| AGS mengulang `OnSessionCreated` | rule pertama dipertahankan | guard `existing != nil` |
| Session dari template lain | dikembalikan identik | guard `GetConfigurationName() != s.Template` |
| Handler mengembalikan session parsial (bug hipotetis) | AGS akan menyimpan session tanpa member | dicegah dengan selalu mengembalikan `gs` utuh, dibuktikan test kedua |

Belum diverifikasi dari dokumentasi: berapa lama AGS menunggu sebelum menganggap app Override timeout (pertanyaan Meet no. 1 di [m5-extend.md](../m5-extend.md)). Perilaku "session tetap dibuat" di atas berasal dari komentar `// AGS:` di kode dan ADR 009.

## 7. Kenapa Override, dan alternatifnya

> **Intinya:** fitur house rule **tidak wajib** memakai Override. Ia dipilih terutama karena tujuan belajar M5 (mencoba ketiga jenis Extend dalam satu fitur). Untuk kebutuhan sekecil ini, mengundi rule di wasit akan lebih sederhana.

### Bukan saat matchmaking, tapi saat session dibuat

Override ini tidak ikut campur di matchmaking. Urutannya:

1. Matchmaking (pool `rps-table`) menemukan dua pemain.
2. Matchmaking meminta Session service membuat game session dari template `rps-table`.
3. **Sebelum session disimpan**, Session service memanggil `OnSessionCreated` di app ini.
4. App mengundi rule, menambahkan `house_rule` ke `attributes`, lalu mengembalikan session.
5. Session disimpan, dan kedua pemain diberi tahu.

Yang di-override adalah **pembuatan session**. Kebetulan session itu dibuat oleh matchmaking. Kalau session `rps-table` dibuat lewat cara lain (misalnya API create session), hook yang sama tetap terpanggil.

### Alternatif tanpa Override

| Alternatif | Bisa? | Catatan |
| --- | --- | --- |
| **Wasit (Service Extension) mengundi sendiri** di `openTable` / `table.New` | Ya, paling sederhana | rule disimpan di dokumen meja, client membacanya lewat `GetTable`. Satu app berkurang, tidak perlu template khusus |
| **Backend Fastify** meng-update attribute session setelah session dibuat | Ya | butuh penulisan kedua. Ada jeda ketika session sudah terlihat tanpa rule, dan update bisa bentrok versi |
| **Client** menulis attribute | Tidak aman | pemain bisa memilih rule yang menguntungkan dirinya. Melanggar aturan emas "client meminta, server memutuskan" |
| **AGS tanpa kode**: attribute tetap di template | Sebagian | template hanya bisa memberi nilai tetap, tidak bisa mengundi |
| Override lain: Matchmaking function | Ya | tetap Override, hanya titiknya di matchmaking, dan jauh lebih rumit |

### Keuntungan Override di kasus ini

- **Rule lahir bersama session.** Tidak pernah ada momen session tanpa rule, dan tidak ada penulisan kedua yang bisa bentrok.
- **Satu sumber kebenaran.** Client dan wasit membaca rule dari tempat yang sama, yaitu session AGS. Rule juga ikut di notifikasi session yang sudah diterima client.
- **Tidak bisa diubah pemain**, karena AGS yang menulisnya saat create.

Kerugiannya: satu app Extend tambahan (biaya VM-hour, deploy, template harus menunjuk ke app), dan satu mode gagal yang harus ditangani (app mati → `NONE`).

### Kapan Override benar-benar layak

Saat perubahan **harus menempel di objek AGS itu sendiri sebelum siapa pun melihatnya**, atau harus berlaku untuk objek yang tidak pernah lewat service kita. Contoh:

- memaksa atribut atau aturan untuk semua session dari template tertentu,
- menolak atau mengubah party saat dibuat,
- validasi Cloud Save yang tidak bisa dilewati client.

---

Sebelumnya: [00 · Primer Go](00-go-primer.md) · Berikutnya: [02 · rps-liars-table](02-rps-liars-table.md)
