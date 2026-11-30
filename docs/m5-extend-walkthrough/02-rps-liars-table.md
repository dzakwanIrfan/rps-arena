# 02 · rps-liars-table (Service Extension, wasit)

> **Intinya:** app ini adalah **wasit** Liar's Table. Client memanggilnya lewat REST dengan token pemain sendiri. Wasit menyimpan state meja di Extend NoSQL, mendebit buy-in dari wallet, memberi tahu kedua pemain lewat Lobby, dan saat meja selesai menerbitkan satu pesan ke topic Async Messaging `rps-table-events` untuk Bendahara (bab 03).

| | |
| --- | --- |
| Jenis Extend | **Service Extension**: REST API baru milik kita, dihosting AGS |
| Template asal | `extend-service-extension-with-am-publisher-go` @ `74512ea` + patch NoSQL dari skill `ags-extend` |
| Kode yang kita tulis | `pkg/table/`, `pkg/store/`, `pkg/service/`, `pkg/agsapi/`, `pkg/common/claims.go`, `pkg/proto/service.proto`; potongan di `main.go`, `authServerInterceptor.go`, `gateway.go` |
| URL setelah deploy | `{AB_BASE_URL}/ext-dzakwan-rpsarena-rps-liars-table/v1/tables/...` |
| Permission IAM client `extend-rps-liars-table` | Session/Game Session Read · Wallet Read, Update · Lobby Notification Create |

## Daftar isi

0. [Aturan main dalam satu menit](#0-aturan-main-dalam-satu-menit)
1. [Peta package](#1-peta-package)
2. [Kontrak: `service.proto`](#2-kontrak-serviceproto)
3. [`pkg/table`: mesin aturan murni](#3-pkgtable-mesin-aturan-murni)
4. [`pkg/store`: satu dokumen per meja + version](#4-pkgstore-satu-dokumen-per-meja--version)
5. [Identitas pemain: interceptor dan `claims.go`](#5-identitas-pemain-interceptor-dan-claimsgo)
6. [`pkg/service`: handler gRPC](#6-pkgservice-handler-grpc)
7. [`view.go`: apa yang boleh dilihat tiap pemain](#7-viewgo-apa-yang-boleh-dilihat-tiap-pemain)
8. [`pkg/agsapi`: panggilan ke AGS](#8-pkgagsapi-panggilan-ke-ags)
9. [`main.go`: merakit semuanya](#9-maingo-merakit-semuanya)
10. [Test](#10-test)
11. [Ringkasan kegagalan dan pengamannya](#11-ringkasan-kegagalan-dan-pengamannya)
12. [Padanannya di RPS Arena: Fastify, AMS, Service Extension](#12-padanannya-di-rps-arena-fastify-ams-service-extension)

---

## 0. Aturan main dalam satu menit

Dua pemain, masing-masing bayar **20 RPSC** dan mendapat **20 chip**. Maksimal **5 hand**. Setiap hand punya tiga fase, masing-masing 30 detik:

| Fase | Pemain melakukan | Rahasia? |
| --- | --- | --- |
| **DECLARE** | mengumumkan move ("aku main batu"). Boleh bohong | dibuka **bersamaan** setelah keduanya declare |
| **LOCK** | mengunci move sebenarnya | rahasia sampai hand selesai |
| **CALL** | menuduh lawan bohong (`call`) atau diam (`pass`) | rahasia sampai hand selesai |

Penyelesaian satu hand:

1. Suit dinilai dari move **LOCK**. Yang kalah membayar **4 chip** (8 dengan `DOUBLE_STAKES`) ke yang menang. Seri: tidak ada transfer.
2. Setiap `call` dinilai: kalau lawan memang bohong (declare ≠ lock), lawan membayar 4 chip ke penuduh. Kalau lawan jujur, penuduh yang membayar 4 chip.
3. Tidak ada yang membayar lebih dari chip yang ia punya.

Meja selesai setelah hand 5, atau lebih awal kalau satu pemain habis chip. Chip akhir dibayar balik sebagai RPSC oleh Bendahara.

Pemain yang diam saat waktu habis: dianggap declare **acak**, lock **jujur** (sama dengan declare), dan **pass**.

## 1. Peta package

```text
rps-liars-table/
├── main.go                  merakit: env → store → AGS client → server → sweeper → gateway
├── pkg/proto/service.proto  kontrak RPC + mapping REST
├── pkg/pb/                  GENERATED dari proto (jangan diedit)
├── pkg/table/               aturan + state machine meja. Murni: tanpa I/O, tanpa jam sistem
├── pkg/store/               simpan/ambil meja: Memory (test) dan Mongo (Extend NoSQL)
├── pkg/service/             handler gRPC: Sit, Declare, Lock, Call, GetTable, Sweep, View
├── pkg/agsapi/              wrapper AGS: Session, Wallet, Lobby, Async Messaging publisher
└── pkg/common/              template: auth interceptor, gateway, CORS, env. Kita tambah claims.go
```

Arah ketergantungan selalu ke bawah: `service` memakai `table`, `store`, `agsapi`. `table` tidak memakai siapa pun. Ini membuat aturan permainan bisa diuji tanpa database dan tanpa AGS.

## 2. Kontrak: `service.proto`

Service Extension ditulis sebagai service **gRPC**, lalu **grpc-gateway** membuat REST API di depannya. Satu file proto mendefinisikan keduanya.

[service.proto:14-25](../../extend/rps-liars-table/pkg/proto/service.proto#L14-L25)

```proto
service LiarsTable {
  // Take a seat at the table of this game session. Debits the buy-in once.
  rpc Sit(SitRequest) returns (TableView) {
    option (google.api.http) = {
      post: "/v1/tables/{session_id}/sit"
      body: "*"
    };
    option (grpc.gateway.protoc_gen_openapiv2.options.openapiv2_operation) = {
      summary: "Sit at a table"
      security: { security_requirement: { key: "Bearer" value: {} } }
    };
  }
```

- `option (google.api.http)`: mapping REST. `post: "/v1/tables/{session_id}/sit"` artinya `POST` ke path itu memanggil RPC `Sit`. `{session_id}` diisi ke field `session_id` di `SitRequest`.
- `body: "*"`: field lain di request diambil dari JSON body.
- `openapiv2_operation`: metadata untuk Swagger (dokumen API di `{BASE_PATH}/apidocs/`). `security ... "Bearer"` menandai endpoint butuh header `Authorization: Bearer <token>`.

Kelima RPC dan REST-nya:

| RPC | REST | Body |
| --- | --- | --- |
| `Sit` | `POST /v1/tables/{session_id}/sit` | `{}` |
| `Declare` | `POST /v1/tables/{session_id}/hands/{hand}/declare` | `{"move":"rock"}` |
| `Lock` | `POST /v1/tables/{session_id}/hands/{hand}/lock` | `{"move":"paper"}` |
| `Call` | `POST /v1/tables/{session_id}/hands/{hand}/call` | `{"call":true}` |
| `GetTable` | `GET /v1/tables/{session_id}` | |

Request message:

[service.proto:79-89](../../extend/rps-liars-table/pkg/proto/service.proto#L79-L89)

```proto
message MoveRequest {
  string session_id = 1;
  int32 hand = 2;
  string move = 3; // rock | paper | scissors
}

message CallRequest {
  string session_id = 1;
  int32 hand = 2;
  bool call = 3;
}
```

Perhatikan apa yang **tidak** ada: tidak ada `user_id`. Siapa yang beraksi selalu diambil dari token (bagian 5). Pemain A tidak bisa mengirim `{"userId": "<id Pemain B>"}` untuk beraksi atas nama B.

Kenapa `hand` ada di request? Supaya klik yang terlambat tidak salah sasaran. Kalau Pemain A menekan "declare" untuk hand 2 tepat saat timeout memindahkan meja ke hand 3, wasit menolak (`ErrWrongHand`) daripada menerapkannya ke hand 3.

Response untuk semua RPC adalah `TableView`:

[service.proto:120-133](../../extend/rps-liars-table/pkg/proto/service.proto#L120-L133)

```proto
message TableView {
  string session_id = 1;
  string status = 2; // WAITING | ACTIVE | FINISHED | CANCELLED
  string house_rule = 3;
  string banned_move = 4;
  int32 hand = 5; // current hand, 1..5
  string phase = 6; // DECLARE | LOCK | CALL | DONE
  int64 phase_deadline_ms = 7; // unix milliseconds; 0 when no phase is running
  int32 your_seat = 8; // index into seats, -1 when the viewer is not seated
  repeated SeatView seats = 9;
  repeated HandView hands = 10; // revealed hands, oldest first
  int32 buy_in = 11;
  int32 hands_total = 12;
}
```

`TableView` bukan isi database. Ia adalah **versi yang sudah disensor** untuk satu pemain (bagian 7).

**Kenapa tidak ada permission di proto?** Template mendukung `option (permission.resource)` dan `option (permission.action)` per RPC ([permission.proto](../../extend/rps-liars-table/pkg/proto/permission.proto)). Itu untuk endpoint admin. Endpoint Liar's Table dipanggil pemain biasa yang tidak punya permission admin, jadi option itu sengaja tidak dipasang. Akibatnya interceptor hanya memeriksa token sah (bagian 5), dan otorisasi "apakah kamu anggota session ini" dilakukan wasit sendiri.

Setelah mengubah proto, jalankan `proto.sh` (atau `make proto`) untuk membuat ulang `pkg/pb/`.

## 3. `pkg/table`: mesin aturan murni

> **Intinya:** semua aturan ada di sini sebagai function biasa. Tidak ada database, HTTP, atau `time.Now()`. Waktu "sekarang" selalu dikirim sebagai parameter. Karena itu test bisa memutar waktu sesuka hati.

### 3a. Tipe dasar

`Move`, `beats`, `ParseMove`, `Rule`, `ParseRule`, dan konstanta sudah dibahas di primer §3, §5, §18, dan §2 ([table.go:13-60](../../extend/rps-liars-table/pkg/table/table.go#L13-L60)). Tambahan kecil:

[table.go:62-79](../../extend/rps-liars-table/pkg/table/table.go#L62-L79)

```go
func StakeFor(r Rule) int {
	if r == RuleDoubleStakes {
		return Stake * 2
	}
	return Stake
}

type SeatHand struct {
	Declared Move `bson:"declared" json:"declared"`
	Locked   Move `bson:"locked" json:"locked"`
	Called   bool `bson:"called" json:"called"`
}

type HandOutcome struct {
	Winner int     // seat index, -1 on a draw
	Lied   [2]bool // declared one move, locked another
	Chips  [2]int  // after the hand
}
```

- `SeatHand` = apa yang dilakukan satu kursi di satu hand yang **sudah selesai**. `Called` di sini `bool` biasa (sudah pasti call atau pass).
- Tag `bson` **dan** `json` sekaligus, dipisah spasi. `json` dipakai test vektor paritas yang dibaca dari file JSON.
- `Winner int` dengan `-1` untuk seri. Go tidak punya `null` untuk `int`, jadi dipakai nilai penanda.

### 3b. `PlayHand`: menyelesaikan satu hand

[table.go:81-119](../../extend/rps-liars-table/pkg/table/table.go#L81-L119)

```go
// PlayHand settles one hand: the stake moves from the hand loser to the hand winner (decided on locked moves), then
// each Call is settled in seat order. Nobody pays more chips than they hold.
func PlayHand(chips [2]int, seats [2]SeatHand, rule Rule) HandOutcome {
	next := chips
	transfer := func(from, amount int) {
		paid := min(amount, next[from])
		next[from] -= paid
		next[1-from] += paid
	}

	winner := -1
	switch {
	case seats[0].Locked == seats[1].Locked:
	case beats[seats[0].Locked] == seats[1].Locked:
		winner = 0
	default:
		winner = 1
	}
	if winner >= 0 && rule == RuleInversion {
		winner = 1 - winner
	}
	if winner >= 0 {
		transfer(1-winner, StakeFor(rule))
	}

	lied := [2]bool{seats[0].Declared != seats[0].Locked, seats[1].Declared != seats[1].Locked}
	for caller := 0; caller < 2; caller++ {
		if !seats[caller].Called {
			continue
		}
		accused := 1 - caller
		if lied[accused] {
			transfer(accused, CallPenalty) // the liar pays the caller
		} else {
			transfer(caller, CallPenalty) // the caller was wrong
		}
	}
	return HandOutcome{Winner: winner, Lied: lied, Chips: next}
}
```

Syntax yang perlu diperhatikan:

- `next := chips`: karena `chips` adalah **array**, baris ini menyalin isinya. Mengubah `next` tidak mengubah `chips` milik pemanggil. (Kalau slice, keduanya akan berbagi memori.)
- `transfer` adalah closure yang mengubah `next` (primer §13). `1-from` adalah trik dua kursi: lawan dari kursi 0 adalah 1, lawan dari 1 adalah 0.
- `switch { case ...: }` dengan case kosong untuk seri (primer §11).
- `[2]bool{a, b}` = literal array.
- `continue` = lompat ke iterasi berikutnya.

**Contoh nyata.** Pemain A di kursi 0, Pemain B di kursi 1. Chip awal `[20, 20]`, rule `NONE`.

| | Declare | Lock | Call? |
| --- | --- | --- | --- |
| Pemain A | rock | **paper** (bohong) | pass |
| Pemain B | scissors | scissors (jujur) | **call** |

| Langkah | Perhitungan | Chip |
| --- | --- | --- |
| awal | | `[20, 20]` |
| pemenang suit | paper vs scissors. `beats[paper]` = rock ≠ scissors → `default` → `winner = 1` (B) | |
| taruhan | `transfer(from=0, 4)` | `[16, 24]` |
| `lied` | A: rock ≠ paper → `true`. B: scissors = scissors → `false` | `[true, false]` |
| call B | B menuduh A. `lied[0]` = `true` → A bayar 4 ke B | `[12, 28]` |

Hasil: `HandOutcome{Winner: 1, Lied: [true false], Chips: [12 28]}`.

Hand yang sama dengan rule lain:

| Rule | Taruhan | Sesudah call | Akhir |
| --- | --- | --- | --- |
| `INVERSION` | pemenang dibalik → A menang: `[24, 16]` | A tetap bohong → `[20, 20]` | `[20, 20]` |
| `DOUBLE_STAKES` | stake 8: `[12, 28]` | `[8, 32]` | `[8, 32]` |

Aturan ini juga ditulis di TypeScript ([packages/shared/src/liars.ts](../../packages/shared/src/liars.ts)). Keduanya diuji dengan file vektor yang sama ([liars-table.json](../../packages/shared/test-vectors/liars-table.json)) supaya hasilnya identik (bagian 10).

### 3c. State meja

[table.go:184-201](../../extend/rps-liars-table/pkg/table/table.go#L184-L201)

```go
type Table struct {
	ID         string       `bson:"_id"` // the rps-table game session ID
	Namespace  string       `bson:"namespace"`
	Rule       Rule         `bson:"rule"`
	BannedMove Move         `bson:"bannedMove"`
	Seats      [2]Seat      `bson:"seats"` // seat order = session members sorted by user ID
	Status     Status       `bson:"status"`
	Hand       int          `bson:"hand"`
	Phase      Phase        `bson:"phase"`
	Deadline   time.Time    `bson:"deadline"`
	Current    [2]Pending   `bson:"current"`
	Hands      []HandRecord `bson:"hands"`
	CreatedAt  time.Time    `bson:"createdAt"`
	FirstSitAt time.Time    `bson:"firstSitAt"`
	FinishedAt time.Time    `bson:"finishedAt"`
	Outbox     *Outbox      `bson:"outbox"`
	Version    int64        `bson:"version"`
}
```

Satu `Table` = satu dokumen MongoDB. Field penting:

| Field | Isi | Contoh |
| --- | --- | --- |
| `ID` (`_id`) | ID game session. Satu session = satu meja | `"a1b2..."` |
| `Seats` | dua kursi: user, sudah duduk?, status buy-in, chip | `[{alice true done 12} {bob true done 28}]` |
| `Status` | `WAITING` → `ACTIVE` → `FINISHED` / `CANCELLED` | `ACTIVE` |
| `Hand`, `Phase`, `Deadline` | posisi permainan dan batas waktu fase | `2`, `LOCK`, `10:01:00` |
| `Current` | aksi kedua kursi di hand yang **sedang** berjalan (`Pending`, primer §8) | |
| `Hands` | riwayat hand yang sudah selesai | |
| `Outbox` | pesan untuk Bendahara yang belum/sudah dikirim (bagian 6e) | `{TABLE_FINISHED pending}` |
| `Version` | nomor versi untuk optimistic concurrency (bagian 4) | `9` |

Tipe pendukung ada di [table.go:121-182](../../extend/rps-liars-table/pkg/table/table.go#L121-L182). Yang perlu diingat: `BuyInState` punya tiga nilai, `""` (belum), `pending` (sedang/mungkin sudah didebit), `done`.

Error aturan:

[table.go:203-211](../../extend/rps-liars-table/pkg/table/table.go#L203-L211)

```go
var (
	ErrNotAtTable   = errors.New("you are not a player at this table")
	ErrNotActive    = errors.New("the table is not in play")
	ErrWrongHand    = errors.New("that hand is not the current hand")
	ErrWrongPhase   = errors.New("that action does not belong to the current phase")
	ErrAlreadyActed = errors.New("you already acted in this phase")
	ErrBadMove      = errors.New("move must be rock, paper or scissors")
	ErrBannedMove   = errors.New("that move is banned at this table")
)
```

Sentinel error (primer §10). Package `table` tidak tahu soal gRPC. Penerjemahan ke status code dilakukan `service.toStatus` (bagian 6b).

### 3d. Membuat meja dan duduk

[table.go:213-230](../../extend/rps-liars-table/pkg/table/table.go#L213-L230)

```go
// New makes a WAITING table for two session members. Seat order is fixed by sorting the user IDs, so every replica
// that creates the same table agrees on it.
func New(id, namespace string, members [2]string, rule Rule, banned Move, now time.Time) *Table {
	ids := []string{members[0], members[1]}
	sort.Strings(ids)
	if rule != RuleBannedMove {
		banned = ""
	}
	return &Table{
		ID:         id,
		Namespace:  namespace,
		Rule:       rule,
		BannedMove: banned,
		Seats:      [2]Seat{{UserID: ids[0]}, {UserID: ids[1]}},
		Status:     StatusWaiting,
		CreatedAt:  now,
	}
}
```

- `id, namespace string`: dua parameter bertipe sama cukup ditulis tipenya sekali.
- `sort.Strings(ids)` mengurutkan slice **di tempat** (mengubah `ids`, tidak mengembalikan nilai).
- **Kenapa diurutkan?** Urutan member dari AGS tidak dijamin. Kalau dua replica membuat meja yang sama dengan urutan berbeda, Pemain A bisa jadi kursi 0 di satu replica dan kursi 1 di replica lain. Dengan sort, urutan kursi selalu sama.
- `banned` dikosongkan kalau rule bukan `BANNED_MOVE`, berjaga-jaga attribute session tidak konsisten.

[table.go:242-255](../../extend/rps-liars-table/pkg/table/table.go#L242-L255)

```go
// MarkSeated records a completed buy-in. When both players are seated the first hand starts.
func (t *Table) MarkSeated(seat int, now time.Time) {
	s := &t.Seats[seat]
	if s.Seated {
		return
	}
	s.Seated, s.BuyIn, s.Chips = true, BuyInDone, StartChips
	if t.FirstSitAt.IsZero() {
		t.FirstSitAt = now
	}
	if t.Status == StatusWaiting && t.Seats[0].Seated && t.Seats[1].Seated {
		t.Status, t.Hand, t.Phase, t.Deadline = StatusActive, 1, PhaseDeclare, now.Add(PhaseTimeout)
	}
}
```

- `s := &t.Seats[seat]`: pointer ke kursi **asli** di array. Tanpa `&`, `s` adalah salinan dan perubahan hilang (primer §8, §12).
- `a, b, c = x, y, z`: assignment berganda dalam satu baris.
- `FirstSitAt` dicatat sekali. Dari situ dihitung batas 60 detik untuk pemain kedua (`SitTimeout`).
- Begitu dua kursi terisi: meja `ACTIVE`, hand 1, fase `DECLARE`, deadline 30 detik dari sekarang.

### 3e. Aksi pemain

[table.go:269-312](../../extend/rps-liars-table/pkg/table/table.go#L269-L312)

```go
func (t *Table) check(userID string, hand int, phase Phase) (int, error) {
	seat := t.SeatOf(userID)
	if seat < 0 {
		return -1, ErrNotAtTable
	}
	if t.Status != StatusActive {
		return -1, ErrNotActive
	}
	if hand != t.Hand {
		return -1, ErrWrongHand
	}
	if t.Phase != phase {
		return -1, ErrWrongPhase
	}
	return seat, nil
}

func (t *Table) checkMove(s string) (Move, error) {
	m, ok := ParseMove(s)
	if !ok {
		return "", ErrBadMove
	}
	if !t.allowed(m) {
		return "", ErrBannedMove
	}
	return m, nil
}

func (t *Table) Declare(userID string, hand int, move string, now time.Time) error {
	seat, err := t.check(userID, hand, PhaseDeclare)
	if err != nil {
		return err
	}
	if t.Current[seat].Declared != "" {
		return ErrAlreadyActed
	}
	m, err := t.checkMove(move)
	if err != nil {
		return err
	}
	t.Current[seat].Declared = m
	t.stepIfComplete(now)
	return nil
}
```

Urutan validasi `Declare`: pemain ada di meja? meja aktif? hand yang benar? fase yang benar? belum declare? move valid dan tidak dilarang? Baru setelah semua lolos, move dicatat lalu `stepIfComplete` mengecek apakah fase bisa maju.

`Lock` ([table.go:314-329](../../extend/rps-liars-table/pkg/table/table.go#L314-L329)) identik dengan fase `LOCK`. `Call` ([table.go:331-342](../../extend/rps-liars-table/pkg/table/table.go#L331-L342)) menyimpan `&call` ke `*bool` (primer §8).

Contoh: meja `BANNED_MOVE` dengan `banned_move = paper`. Pemain A mengirim `{"move":"paper"}` → `checkMove` → `ErrBannedMove` → HTTP 400 "that move is banned at this table".

### 3f. Maju fase dan menutup hand

[table.go:344-405](../../extend/rps-liars-table/pkg/table/table.go#L344-L405)

```go
func (t *Table) phaseComplete() bool {
	for _, p := range t.Current {
		switch t.Phase {
		case PhaseDeclare:
			if p.Declared == "" {
				return false
			}
		case PhaseLock:
			if p.Locked == "" {
				return false
			}
		case PhaseCall:
			if p.Called == nil {
				return false
			}
		default:
			return false
		}
	}
	return true
}

func (t *Table) stepIfComplete(now time.Time) {
	if t.phaseComplete() {
		t.step(now)
	}
}

// step moves past a complete phase. The next deadline counts from `base`: the time of the last action, or the
// expired deadline when timeouts are being caught up.
func (t *Table) step(base time.Time) {
	switch t.Phase {
	case PhaseDeclare:
		t.Phase, t.Deadline = PhaseLock, base.Add(PhaseTimeout)
	case PhaseLock:
		t.Phase, t.Deadline = PhaseCall, base.Add(PhaseTimeout)
	case PhaseCall:
		t.resolveHand(base)
	}
}

func (t *Table) resolveHand(base time.Time) {
	var seats [2]SeatHand
	for i, p := range t.Current {
		seats[i] = SeatHand{Declared: p.Declared, Locked: p.Locked, Called: p.Called != nil && *p.Called}
	}
	out := PlayHand([2]int{t.Seats[0].Chips, t.Seats[1].Chips}, seats, t.Rule)
	t.Seats[0].Chips, t.Seats[1].Chips = out.Chips[0], out.Chips[1]
	t.Hands = append(t.Hands, HandRecord{Number: t.Hand, Seats: seats, Lied: out.Lied, Winner: out.Winner, ChipsAfter: out.Chips})
	t.Current = [2]Pending{}
	if t.Hand >= Hands || out.Chips[0] == 0 || out.Chips[1] == 0 {
		t.finish(base, "TABLE_FINISHED", StatusFinished)
		return
	}
	t.Hand++
	t.Phase, t.Deadline = PhaseDeclare, base.Add(PhaseTimeout)
}

func (t *Table) finish(now time.Time, message string, status Status) {
	t.Status, t.Phase, t.Deadline, t.FinishedAt = status, PhaseDone, time.Time{}, now
	t.Outbox = &Outbox{Type: message, State: OutboxPending}
}
```

Alur state machine:

```text
          kedua duduk                 kedua declare        kedua lock         kedua call/pass
WAITING ─────────────► ACTIVE/DECLARE ─────────────► LOCK ────────────► CALL ────────────────► resolveHand
   │                        ▲                                                                       │
   │ 60 dtk, lawan          │                    hand < 5 dan tidak ada yang 0 chip                 │
   │ tak kunjung duduk      └───────────────────────────────────────────────────────────────────────┤
   ▼                                                                                                 │ hand 5 selesai
CANCELLED (outbox TABLE_CANCELLED)                                       FINISHED (outbox TABLE_FINISHED) ◄┘ atau ada yang 0 chip
```

Detail syntax:

- `var seats [2]SeatHand`: array berisi zero value, lalu diisi di loop.
- `p.Called != nil && *p.Called`: aman dari panic. Kalau `nil`, bagian kanan `&&` tidak dievaluasi (*short-circuit*).
- `t.Current = [2]Pending{}`: kosongkan aksi untuk hand berikutnya.
- `time.Time{}` = waktu nol. Meja selesai tidak punya deadline.
- `finish` mengisi `Outbox` dengan status `pending`. Di sinilah pesan untuk Bendahara **lahir**, di dokumen yang sama dengan hasil meja. Bagian 6e menjelaskan kenapa.

### 3g. `Advance`: timeout tanpa timer

Wasit tidak punya timer per meja. Yang ada: setiap kali meja disentuh (request pemain atau sweeper), `Advance` menerapkan semua timeout yang sudah lewat.

[table.go:407-439](../../extend/rps-liars-table/pkg/table/table.go#L407-L439)

```go
// Advance applies every timeout that has passed by `now`. It is called before each action and by the sweeper, so a
// table both players walked away from still finishes and pays out. It reports whether anything changed.
func (t *Table) Advance(now time.Time, rng *rand.Rand) bool {
	changed := false
	if t.Status == StatusWaiting && !t.FirstSitAt.IsZero() && !now.Before(t.FirstSitAt.Add(SitTimeout)) {
		t.finish(now, "TABLE_CANCELLED", StatusCancelled)
		return true
	}
	for t.Status == StatusActive && !now.Before(t.Deadline) {
		deadline := t.Deadline
		for i := range t.Current {
			p := &t.Current[i]
			switch t.Phase {
			case PhaseDeclare:
				if p.Declared == "" {
					p.Declared = t.randomAllowed(rng)
				}
			case PhaseLock:
				if p.Locked == "" {
					p.Locked = p.Declared // a silent player tells the truth
				}
			case PhaseCall:
				if p.Called == nil {
					pass := false
					p.Called = &pass
				}
			}
		}
		t.step(deadline)
		changed = true
	}
	return changed
}
```

- `!now.Before(x)` = "sekarang sudah sama dengan atau lewat `x`". Go `time.Time` dibandingkan dengan method (`Before`, `After`, `Equal`), bukan `<`.
- `for kondisi { }` = while loop (primer §12). Loop terus selama meja aktif dan deadline sudah lewat. Satu panggilan bisa melompati beberapa fase sekaligus.
- `pass := false; p.Called = &pass`: Go tidak mengizinkan `&false`. Nilai harus disimpan di variabel dulu baru diambil alamatnya.
- `t.step(deadline)`: fase berikutnya dihitung dari **deadline yang lewat**, bukan dari `now`. Ini membuat hasil tetap sama, tidak peduli kapan sweeper kebetulan berjalan.

Contoh: hand 1 fase `DECLARE`, deadline `10:00:30`, kedua pemain menutup browser. Sweeper berjalan pukul `10:01:35`:

| Putaran | Deadline lewat? | Yang diisi | Fase baru, deadline |
| --- | --- | --- | --- |
| 1 | 10:00:30 ≤ 10:01:35 ya | declare acak (bukan move terlarang) | `LOCK`, 10:01:00 |
| 2 | 10:01:00 ya | lock = declare (jujur) | `CALL`, 10:01:30 |
| 3 | 10:01:30 ya | pass | hand 1 selesai → hand 2 `DECLARE`, 10:02:00 |
| 4 | 10:02:00 ≤ 10:01:35? tidak | | berhenti |

Karena semua diam = jujur + pass + suit acak, meja yang ditinggal tetap selesai dalam ±7,5 menit dan chip dibayar balik.

`Outcome` ([table.go:441-454](../../extend/rps-liars-table/pkg/table/table.go#L441-L454)) menentukan `win`/`lose`/`draw` dari chip akhir, dipakai saat menyusun pesan untuk Bendahara.

## 4. `pkg/store`: satu dokumen per meja + version

> **Intinya:** setiap simpan meja memakai **compare-and-swap** pada field `version`. Simpan hanya berhasil kalau versi di database masih sama dengan versi saat dibaca. Kalau tidak, request mengulang dari awal.

### 4a. Masalahnya dulu

App bisa berjalan dengan beberapa **replica** (salinan proses) di belakang load balancer. Dua request dari pemain berbeda bisa sampai bersamaan di replica berbeda.

Tanpa version, fase `CALL` hand 2:

| Waktu | Replica X (Call dari A) | Replica Y (Call dari B) | Isi database |
| --- | --- | --- | --- |
| t1 | baca meja: A belum, B belum | | A –, B – |
| t2 | | baca meja: A belum, B belum | A –, B – |
| t3 | set A = call, simpan | | A call, B – |
| t4 | | set B = pass, simpan (menimpa!) | **A –**, B pass |

Call Pemain A hilang. Saat timeout, A dianggap pass. Pemain A kehilangan 4 chip yang seharusnya ia menangkan.

Dengan version: di t4 Replica Y menyimpan dengan syarat `version = 7`, padahal X sudah menaikkannya ke 8. Simpan ditolak (`ErrConflict`). Y membaca ulang (A sudah call), menambah pass B, fase lengkap, hand diselesaikan, simpan sebagai versi 9. Tidak ada yang hilang, dan hand diselesaikan **tepat sekali**.

### 4b. Interface

[store.go:19-27](../../extend/rps-liars-table/pkg/store/store.go#L19-L27)

```go
type Store interface {
	Get(ctx context.Context, id string) (*table.Table, error)
	// Insert creates a table; ErrConflict when another request created it first.
	Insert(ctx context.Context, t *table.Table) error
	// Replace saves t if the stored version still equals expected, and bumps t.Version.
	Replace(ctx context.Context, t *table.Table, expected int64) error
	// Due lists tables the sweeper must look at: in play or waiting (timeouts), or with an unsent outbox message.
	Due(ctx context.Context, limit int) ([]string, error)
}
```

Dua implementasi: `Memory` (test dan uji lokal `TABLE_STORE=memory`) dan `Mongo` (produksi).

### 4c. `Memory`

[store.go:74-87](../../extend/rps-liars-table/pkg/store/store.go#L74-L87)

```go
func (m *Memory) Replace(_ context.Context, t *table.Table, expected int64) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	cur, ok := m.tables[t.ID]
	if !ok {
		return ErrNotFound
	}
	if cur.Version != expected {
		return ErrConflict
	}
	t.Version = expected + 1
	m.tables[t.ID] = *clone(*t)
	return nil
}
```

Map menyimpan `table.Table` (nilai), bukan pointer. Setiap `Get` dan simpan melewati `clone` ([store.go:37-51](../../extend/rps-liars-table/pkg/store/store.go#L37-L51)), yang juga menyalin bagian yang berupa pointer/slice (`Hands`, `Outbox`, `Called`). Tanpa itu, dua request bisa berbagi slice yang sama dan saling mengubah tanpa lewat `Replace`, sehingga test konkurensi akan menipu. `*clone(*t)` = ambil nilai `*t`, salin, lalu ambil nilai hasil salinannya untuk disimpan.

### 4d. `Mongo`

[mongo.go:110-122](../../extend/rps-liars-table/pkg/store/mongo.go#L110-L122)

```go
func (m *Mongo) Replace(ctx context.Context, t *table.Table, expected int64) error {
	t.Version = expected + 1
	res, err := m.tables.ReplaceOne(ctx, bson.D{{Key: "_id", Value: t.ID}, {Key: "version", Value: expected}}, t)
	if err != nil {
		t.Version = expected
		return err
	}
	if res.MatchedCount == 0 {
		t.Version = expected
		return ErrConflict
	}
	return nil
}
```

- `bson.D{{Key: "_id", Value: ...}, {Key: "version", Value: expected}}` = filter Mongo `{ _id: id, version: expected }`. `bson.D` adalah dokumen BSON berurutan (slice of key/value).
- `ReplaceOne(filter, t)` mengganti seluruh dokumen yang cocok dengan `t` (di-encode memakai tag `bson`).
- `MatchedCount == 0` = tidak ada dokumen dengan `_id` itu **dan** versi itu. Artinya ada yang menyimpan duluan → `ErrConflict`.
- Kalau gagal, `t.Version` dikembalikan, supaya objek di memori tidak berbohong.

Operasi ini atomik di sisi database: cek versi dan tulis terjadi dalam satu langkah.

Fungsi lain di [mongo.go](../../extend/rps-liars-table/pkg/store/mongo.go):

| Function | Baris | Catatan |
| --- | --- | --- |
| `ConnectionString` | [24-32](../../extend/rps-liars-table/pkg/store/mongo.go#L24-L32) | menyusun URI dari env `DOCDB_*` yang diisi CSM. `url.UserPassword` meng-escape password yang berisi karakter seperti `@`. Ada CA file → `tls=true` (DocumentDB wajib TLS) |
| `NewMongo` | [34-59](../../extend/rps-liars-table/pkg/store/mongo.go#L34-L59) | connect, ping 10 detik, buat index `status` dan `outbox.state` untuk query sweeper. `SetRetryWrites(false)` karena DocumentDB tidak mendukung retryable writes |
| `ConnectWithRetry` | [61-85](../../extend/rps-liars-table/pkg/store/mongo.go#L61-L85) | coba ulang 2 → 4 → 8 → 15 detik sampai budget (default 120 detik) habis |
| `Insert` | [101-108](../../extend/rps-liars-table/pkg/store/mongo.go#L101-L108) | versi awal 1. Duplicate key (`_id` sudah ada) → `ErrConflict` |
| `Due` | [124-145](../../extend/rps-liars-table/pkg/store/mongo.go#L124-L145) | `{$or: [{status: {$in: [WAITING, ACTIVE]}}, {"outbox.state": "pending"}]}`, hanya `_id`, maksimal 100 |

**`ConnectWithRetry` lahir dari kejadian nyata** (2026-11-27). Cluster NoSQL baru menolak koneksi beberapa saat. Versi awal langsung `os.Exit(1)` saat ping gagal, Kubernetes me-restart, gagal lagi, dan app terjebak crash loop berstatus DOWN. Dengan retry, app menunggu sampai database siap.

[mongo.go:61-85](../../extend/rps-liars-table/pkg/store/mongo.go#L61-L85)

```go
// ConnectWithRetry opens the store, retrying with backoff (2 s doubling to 15 s) until budget runs out. One failed
// ping must not end the process: Kubernetes would restart it in a loop and the app would never become ready
// (found live 2026-11-27: a new Extend NoSQL cluster reset connections and the app crash-looped as DOWN).
func ConnectWithRetry(ctx context.Context, uri, database string, budget time.Duration, log *slog.Logger) (*Mongo, error) {
	deadline := time.Now().Add(budget)
	wait := 2 * time.Second
	for attempt := 1; ; attempt++ {
		m, err := NewMongo(ctx, uri, database)
		if err == nil {
			log.Info("connected to MongoDB", "database", database, "attempt", attempt)
			return m, nil
		}
		if time.Now().Add(wait).After(deadline) {
			return nil, fmt.Errorf("gave up after %d attempts: %w", attempt, err)
		}
		// The driver's error names the host and topology, never the credentials from the URI.
		log.Warn("MongoDB not reachable yet, retrying", "database", database, "attempt", attempt, "retryIn", wait.String(), "error", err)
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(wait):
		}
		wait = min(wait*2, 15*time.Second)
	}
}
```

- `for attempt := 1; ; attempt++` = loop tanpa kondisi berhenti. Keluarnya lewat `return`.
- `select` dengan `ctx.Done()` dan `time.After(wait)` = "tunggu `wait`, kecuali app dimatikan duluan" (primer §17).
- Komentar soal kredensial: URI berisi password, jadi yang di-log hanya error driver (yang menyebut host, bukan password). Sesuai aturan keamanan repo: secret tidak pernah masuk log.

## 5. Identitas pemain: interceptor dan `claims.go`

> **Intinya:** request tanpa token sah tidak pernah sampai ke handler. Setelah token tervalidasi, claim `sub` (user ID) ditaruh di `context`. Handler hanya percaya `sub` itu.

Alur satu request `POST /v1/tables/s1/hands/2/declare` dari Pemain A:

```text
Browser ──HTTP + Authorization: Bearer <token A>──► grpc-gateway (port 8000)
             gateway meneruskan header sebagai metadata gRPC "authorization"
                                          ▼
                        gRPC server (port 6565): rantai interceptor
                          metrics → logging → auth interceptor
                                          │ Validator.Validate(token, permission=nil, namespace)
                                          │ sub = "<user ID A>"  → context
                                          ▼
                        Server.Declare(ctx, req) → caller(ctx) = "<user ID A>"
```

Bagian interceptor yang kita ubah dari template:

[authServerInterceptor.go:165-202](../../extend/rps-liars-table/pkg/common/authServerInterceptor.go#L165-L202)

```go
// checkAuthorizationMetadata validates the bearer token and returns a context carrying the caller's user ID (`sub`).
func checkAuthorizationMetadata(ctx context.Context, permission *iam.Permission) (context.Context, error) {
	if Validator == nil {
		return ctx, status.Error(codes.Internal, "authorization token validator is not set")
	}

	meta, found := metadata.FromIncomingContext(ctx)

	if !found {
		return ctx, status.Error(codes.Unauthenticated, "metadata is missing")
	}

	if _, ok := meta["authorization"]; !ok {
		return ctx, status.Error(codes.Unauthenticated, "authorization metadata is missing")
	}

	if len(meta["authorization"]) == 0 {
		return ctx, status.Error(codes.Unauthenticated, "authorization metadata length is 0")
	}

	authorization := meta["authorization"][0]
	token := strings.TrimPrefix(authorization, "Bearer ")
	namespace := getNamespace()

	err := Validator.Validate(token, permission, &namespace, nil)

	if err != nil {
		return ctx, status.Error(codes.PermissionDenied, err.Error())
	}

	// SECURITY: the subject is read only after validation, so it cannot be forged by an unsigned token.
	sub, err := subjectOf(token)
	if err != nil || sub == "" {
		return ctx, status.Error(codes.Unauthenticated, "token has no subject")
	}

	return WithUserID(ctx, sub), nil
}
```

Perubahan dari template: function ini dulu hanya mengembalikan `error`. Sekarang ia mengembalikan **context baru** yang membawa `sub`, dan interceptor unary meneruskan context itu ke handler ([authServerInterceptor.go:85-105](../../extend/rps-liars-table/pkg/common/authServerInterceptor.go#L85-L105)).

- `metadata.FromIncomingContext(ctx)` = header gRPC request. Bertipe `map[string][]string` (satu key bisa punya beberapa nilai).
- `Validator.Validate` (SDK AccelByte) memeriksa signature lewat JWKS IAM, masa berlaku, dan namespace. `permission` bernilai `nil` karena proto tidak memasang option permission ([authServerInterceptor.go:66-82](../../extend/rps-liars-table/pkg/common/authServerInterceptor.go#L66-L82): `resource == ""` → `nil`).
- Urutan penting: `sub` dibaca **setelah** validasi. Membaca payload JWT sebelum signature dicek berarti mempercayai data yang bisa ditulis siapa saja.

[claims.go:11-41](../../extend/rps-liars-table/pkg/common/claims.go#L11-L41)

```go
type userIDKey struct{}

// WithUserID stores the caller's user ID. Only the auth interceptor sets it, after the token's signature, expiry and
// namespace have been validated; handlers never read a player ID from the request body (RPS Arena zone 2 rule).
func WithUserID(ctx context.Context, userID string) context.Context {
	return context.WithValue(ctx, userIDKey{}, userID)
}

func UserIDFromContext(ctx context.Context) (string, bool) {
	id, ok := ctx.Value(userIDKey{}).(string)
	return id, ok && id != ""
}

// subjectOf reads the `sub` claim of a JWT whose signature was already checked by the token validator.
func subjectOf(token string) (string, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return "", errors.New("token is not a JWT")
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return "", err
	}
	var claims struct {
		Sub string `json:"sub"`
	}
	if err := json.Unmarshal(payload, &claims); err != nil {
		return "", err
	}
	return claims.Sub, nil
}
```

- `type userIDKey struct{}`: struct kosong sebagai **key context**. Karena tipenya privat, package lain tidak bisa membuat key yang sama, sehingga tidak bisa menimpa user ID secara tidak sengaja. Ini idiom Go standar.
- `ctx.Value(key).(string)`: type assertion dua nilai (primer §18).
- JWT = `header.payload.signature`, masing-masing base64url tanpa padding. `parts[1]` adalah payload JSON berisi claim.
- `var claims struct { ... }`: **anonymous struct**, struct sekali pakai tanpa nama tipe. Cukup untuk mengambil satu field.
- `json.Unmarshal(payload, &claims)`: decode JSON ke struct. Butuh pointer supaya bisa mengisi.
- Token client (client_credentials) tidak punya `sub` → ditolak `Unauthenticated`. Endpoint ini khusus pemain.

## 6. `pkg/service`: handler gRPC

### 6a. Struct `Server`

[liarsTable.go:22-46](../../extend/rps-liars-table/pkg/service/liarsTable.go#L22-L46)

```go
const (
	casAttempts = 4
	// AGS: statusV2 values of a member who is really at the table.
	statusJoined    = "JOINED"
	statusConnected = "CONNECTED"
)

type Config struct {
	Namespace   string
	Template    string // rps-table
	EventsTopic string // rps-table-events (Async Messaging)
	UpdateTopic string // rps_table_update (Lobby)
}

type Server struct {
	pb.UnimplementedLiarsTableServer
	Config    Config
	Store     store.Store
	Sessions  agsapi.Sessions
	Wallet    agsapi.Wallet
	Notifier  agsapi.Notifier
	Publisher agsapi.Publisher
	Log       *slog.Logger
	Now       func() time.Time
}
```

Semua ketergantungan masuk lewat field bertipe interface (primer §9). Bahkan **jam** pun di-inject: `Now func() time.Time`. Produksi mengisi `store.Now` (jam UTC sistem); test mengisi function yang mengembalikan `h.now`, lalu memajukannya dengan `h.now = h.now.Add(61 * time.Second)` untuk menguji timeout tanpa menunggu.

`casAttempts = 4`: berapa kali `mutate` mengulang saat konflik versi sebelum menyerah.

### 6b. `caller` dan `toStatus`

[liarsTable.go:84-110](../../extend/rps-liars-table/pkg/service/liarsTable.go#L84-L110)

```go
func caller(ctx context.Context) (string, error) {
	id, ok := common.UserIDFromContext(ctx)
	if !ok {
		return "", status.Error(codes.Unauthenticated, "a player access token is required")
	}
	return id, nil
}

func toStatus(err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, store.ErrNotFound), errors.Is(err, errNoTableYet):
		return status.Error(codes.NotFound, "no table for this session yet; sit first")
	case errors.Is(err, table.ErrNotAtTable):
		return status.Error(codes.PermissionDenied, err.Error())
	case errors.Is(err, table.ErrBadMove), errors.Is(err, table.ErrBannedMove):
		return status.Error(codes.InvalidArgument, err.Error())
	case errors.Is(err, table.ErrNotActive), errors.Is(err, table.ErrWrongHand),
		errors.Is(err, table.ErrWrongPhase), errors.Is(err, table.ErrAlreadyActed):
		return status.Error(codes.FailedPrecondition, err.Error())
	}
	if _, ok := status.FromError(err); ok {
		return err
	}
	return status.Error(codes.Unavailable, "the table could not be updated, try again")
}
```

`toStatus` adalah satu-satunya penerjemah error domain → gRPC code (tabel kode di primer §19). Baris terakhir penting untuk keamanan: error yang **tidak dikenal** (mis. error MongoDB berisi nama host) tidak diteruskan ke pemain. Pemain hanya melihat "try again".

`status.FromError(err)` mengecek apakah error sudah berupa status gRPC (dibuat di tempat lain dengan `status.Error`). Kalau ya, diteruskan apa adanya.

### 6c. `mutate`: baca → ubah → simpan bersyarat → ulang

Ini function terpenting di wasit. Semua perubahan meja lewat sini.

[liarsTable.go:112-139](../../extend/rps-liars-table/pkg/service/liarsTable.go#L112-L139)

```go
// mutate loads the table, applies due timeouts and fn, and saves with a version check, retrying on conflict. fn
// reports whether it changed the table; nothing is saved (and nobody is notified) when neither the timeouts nor fn
// changed anything, so a GetTable can never trigger another rps_table_update. Timeout progress is saved even when
// fn rejects the action. The current table is returned together with fn's error.
func (s *Server) mutate(ctx context.Context, id string, fn func(*table.Table) (bool, error)) (*table.Table, error) {
	for attempt := 0; attempt < casAttempts; attempt++ {
		t, err := s.Store.Get(ctx, id)
		if err != nil {
			return nil, err
		}
		version := t.Version
		advanced := t.Advance(s.Now(), newRand())
		changed, actErr := fn(t)
		if !advanced && !changed {
			return t, actErr
		}
		err = s.Store.Replace(ctx, t, version)
		if errors.Is(err, store.ErrConflict) {
			continue
		}
		if err != nil {
			return nil, err
		}
		s.afterSave(ctx, t)
		return t, actErr
	}
	return nil, status.Error(codes.Aborted, "the table is busy, try again")
}
```

Langkah per percobaan:

1. **Baca** meja dan catat `version`.
2. **Advance**: terapkan timeout yang sudah lewat (3g).
3. **fn**: aksi pemain. `fn` mengembalikan `(changed, error)`.
4. Kalau tidak ada yang berubah sama sekali → kembalikan tanpa menyimpan. Ini membuat `GetTable` murah dan tidak memicu notifikasi Lobby berulang (yang bisa menjadi loop: notifikasi → client GetTable → notifikasi → ...).
5. **Simpan bersyarat** dengan versi lama. Konflik → `continue` (ulang dari langkah 1 dengan data terbaru).
6. Berhasil → `afterSave` (notifikasi + outbox).

Detail halus: kalau `fn` menolak aksi (mis. `ErrWrongPhase`) **tapi** `Advance` memajukan meja, kemajuan itu tetap disimpan. `actErr` dikembalikan bersama meja terbaru. Jadi pemain yang terlambat menerima error **dan** view terbaru.

### 6d. Membuat meja dari session

[liarsTable.go:197-248](../../extend/rps-liars-table/pkg/service/liarsTable.go#L197-L248)

```go
// errNoTableYet: the session has no stored table and cannot have one yet, because it does not hold two joined players.
var errNoTableYet = errors.New("no table for this session yet")

// tableFromSession checks that the caller may sit at the session's table and builds that table from the session,
// without storing it.
func (s *Server) tableFromSession(ctx context.Context, sessionID, userID string) (*table.Table, error) {
	sess, err := s.Sessions.Get(ctx, sessionID)
	if errors.Is(err, agsapi.ErrSessionNotFound) {
		return nil, status.Error(codes.NotFound, "game session not found")
	}
	if err != nil {
		s.Log.Error("read game session", "session", sessionID, "error", err)
		return nil, status.Error(codes.Unavailable, "could not read the game session")
	}
	if sess.Template != s.Config.Template {
		return nil, status.Error(codes.FailedPrecondition, "this session is not a Liar's Table session")
	}
	members := activeMembers(sess)
	isMember := false
	for _, m := range members {
		isMember = isMember || m.UserID == userID
	}
	if !isMember {
		return nil, status.Error(codes.PermissionDenied, "you are not a member of this session")
	}
	if len(members) != 2 {
		return nil, errNoTableYet
	}
	banned, _ := sess.Attributes["banned_move"].(string)
	return table.New(sessionID, s.Config.Namespace, [2]string{members[0].UserID, members[1].UserID},
		table.ParseRule(sess.Attributes["house_rule"]), table.Move(banned), s.Now()), nil
}

// openTable makes sure the session's table is stored, creating it from the session when this is the first Sit.
func (s *Server) openTable(ctx context.Context, sessionID, userID string) error {
	t, err := s.tableFromSession(ctx, sessionID, userID)
	if err != nil && !errors.Is(err, errNoTableYet) {
		return err
	}
	if _, getErr := s.Store.Get(ctx, sessionID); getErr == nil {
		return nil
	} else if !errors.Is(getErr, store.ErrNotFound) {
		return getErr
	}
	if err != nil {
		return status.Error(codes.FailedPrecondition, "a table needs exactly two joined players")
	}
	if err := s.Store.Insert(ctx, t); err != nil && !errors.Is(err, store.ErrConflict) {
		return err
	}
	return nil
}
```

`tableFromSession` adalah **otorisasi**: ia membaca game session dari AGS (sumber kebenaran) dan memastikan:

| Cek | Gagal → |
| --- | --- |
| session ada | 404 `game session not found` |
| template `rps-table` | 400 `this session is not a Liar's Table session` (session duel biasa tidak bisa dipakai) |
| pemanggil adalah member dengan status `JOINED`/`CONNECTED` | 403 `you are not a member of this session` |
| tepat dua member aktif | `errNoTableYet` |

Lalu meja dibuat dengan `house_rule` dan `banned_move` dari attributes yang ditulis app Override (bab 01). Itulah titik temu kedua app.

`openTable` hanya menyimpan meja kalau belum ada. Dua pemain yang menekan Sit bersamaan sama-sama memanggil `Insert`; yang kalah balapan mendapat `ErrConflict`, yang **diabaikan** karena artinya meja sudah dibuat orang lain. Hasil akhirnya sama.

`if _, getErr := ...; getErr == nil { } else if ... { }`: variabel `getErr` dideklarasikan di `if` dan masih bisa dipakai di `else if`.

### 6e. `Sit`: debit buy-in tepat sekali

> **Intinya:** wallet AGS **tidak punya kunci idempotensi**. Mendebit dua kali = pemain rugi 20 RPSC. Maka Sit dibagi tiga langkah, dengan status `pending` di antaranya.

Masalah yang dihindari:

| Waktu | Kejadian | Tanpa `pending` |
| --- | --- | --- |
| t1 | Pemain A Sit; wasit minta debit 20 RPSC | |
| t2 | AGS mendebit, saldo A 50 → 30 | |
| t3 | replica wasit mati sebelum mencatat "sudah bayar" | meja: A belum duduk |
| t4 | client A retry Sit | wasit mendebit **lagi**: 30 → 10 |

[liarsTable.go:254-325](../../extend/rps-liars-table/pkg/service/liarsTable.go#L254-L325)

```go
func (s *Server) Sit(ctx context.Context, req *pb.SitRequest) (*pb.TableView, error) {
	userID, err := caller(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.openTable(ctx, req.SessionId, userID); err != nil {
		return nil, toStatus(err)
	}

	// Step 1: claim the debit. A seat already "pending" was interrupted mid-debit and is checked against the wallet.
	var wasPending, seated bool
	t, err := s.mutate(ctx, req.SessionId, func(t *table.Table) (bool, error) {
		seat := t.SeatOf(userID)
		if seat < 0 {
			return false, table.ErrNotAtTable
		}
		st := t.Seats[seat]
		seated, wasPending = st.Seated, st.BuyIn == table.BuyInPending
		if seated || wasPending {
			return false, nil
		}
		if t.Status != table.StatusWaiting {
			return false, status.Error(codes.FailedPrecondition, "this table is no longer waiting for players")
		}
		t.Seats[seat].BuyIn = table.BuyInPending
		return true, nil
	})
	if err != nil {
		return nil, toStatus(err)
	}
	if seated {
		return View(t, userID), nil
	}

	// Step 2: take the buy-in once.
	debited := false
	if wasPending {
		debited, err = s.Wallet.HasTransaction(ctx, userID, "DEBIT", buyInMeta(t.ID))
		if err != nil {
			return nil, status.Error(codes.Unavailable, "could not confirm the buy-in, try again")
		}
	}
	if !debited {
		if err := s.Wallet.Debit(ctx, userID, table.BuyIn, buyInMeta(t.ID)); err != nil {
			if errors.Is(err, agsapi.ErrInsufficient) {
				_, _ = s.mutate(ctx, t.ID, func(t *table.Table) (bool, error) {
					if seat := t.SeatOf(userID); seat >= 0 && t.Seats[seat].BuyIn == table.BuyInPending {
						t.Seats[seat].BuyIn = table.BuyInNone
						return true, nil
					}
					return false, nil
				})
				return nil, status.Errorf(codes.FailedPrecondition, "you need %d RPSC to sit at this table", table.BuyIn)
			}
			s.Log.Error("debit buy-in", "table", t.ID, "error", err)
			return nil, status.Error(codes.Unavailable, "the buy-in could not be taken, try again")
		}
	}

	// Step 3: take the seat. A table cancelled meanwhile keeps the seat "pending"; the treasurer refunds it.
	t, err = s.mutate(ctx, t.ID, func(t *table.Table) (bool, error) {
		if seat := t.SeatOf(userID); seat >= 0 && t.Status == table.StatusWaiting && !t.Seats[seat].Seated {
			t.MarkSeated(seat, s.Now())
			return true, nil
		}
		return false, nil
	})
	if err != nil {
		return nil, toStatus(err)
	}
	return View(t, userID), nil
}
```

Tiga langkah:

| Langkah | Yang ditulis | Kalau proses mati sesudah langkah ini |
| --- | --- | --- |
| 1. Klaim | `BuyIn = pending` di meja (lewat `mutate`, aman dari balapan) | retry melihat `pending` → lanjut ke langkah 2 dengan pengecekan |
| 2. Debit | panggil wallet AGS dengan metadata `{tableId, kind: "buyin"}` | retry melihat `pending` → `HasTransaction` menemukan debit → **tidak** mendebit ulang |
| 3. Duduk | `MarkSeated` → `BuyIn = done`, chip 20 | retry melihat `Seated` → langsung kembalikan view |

Syntax yang perlu diperhatikan:

- `var wasPending, seated bool` dideklarasikan **di luar** closure, lalu diisi **di dalam** closure. Ini cara closure "mengembalikan" informasi tambahan selain `(bool, error)` (primer §13).
- `_, _ = s.mutate(...)`: sengaja membuang kedua hasil. Ditulis eksplisit supaya linter tidak mengeluh dan pembaca tahu hasilnya memang diabaikan.
- `status.Errorf(codes.X, "... %d ...", table.BuyIn)`: seperti `status.Error` tapi dengan format string.

Kasus saldo kurang: Pemain A punya 15 RPSC. AGS menjawab 400 error code 35124 → `ErrInsufficient` (bagian 8) → status kursi dikembalikan ke `""` supaya ia bisa mencoba lagi setelah top up → client menerima 400 "you need 20 RPSC to sit at this table".

Kasus meja batal di tengah Sit: pemain kedua sudah didebit (langkah 2), tapi sebelum langkah 3 meja melewati 60 detik dan menjadi `CANCELLED`. Langkah 3 tidak melakukan apa-apa, kursi tetap `pending`. Pesan `TABLE_CANCELLED` membawa `buyInState: "pending"`, dan Bendahara mengecek wallet lalu me-refund (bab 03).

Risiko yang diterima (ADR 009, "Konsekuensi"): `HasTransaction` hanya melihat 20 transaksi terakhir. Pemain yang melakukan lebih dari 20 transaksi RPSC di antara crash dan retry bisa terdebit dua kali. Sangat jarang untuk game ini.

### 6f. `act`, `Declare`, `Lock`, `Call`

[liarsTable.go:327-348](../../extend/rps-liars-table/pkg/service/liarsTable.go#L327-L348)

```go
func (s *Server) act(ctx context.Context, sessionID string, fn func(t *table.Table, userID string) error) (*pb.TableView, error) {
	userID, err := caller(ctx)
	if err != nil {
		return nil, err
	}
	t, err := s.mutate(ctx, sessionID, func(t *table.Table) (bool, error) {
		if err := fn(t, userID); err != nil {
			return false, err
		}
		return true, nil
	})
	if err != nil {
		return nil, toStatus(err)
	}
	return View(t, userID), nil
}

func (s *Server) Declare(ctx context.Context, req *pb.MoveRequest) (*pb.TableView, error) {
	return s.act(ctx, req.SessionId, func(t *table.Table, userID string) error {
		return t.Declare(userID, int(req.Hand), req.Move, s.Now())
	})
}
```

Tiga handler aksi hanya berbeda di satu baris, jadi polanya diangkat ke `act`. Closure di dalam closure: `Declare` memberi `fn` ke `act`, `act` membungkusnya menjadi function `(bool, error)` untuk `mutate`.

`int(req.Hand)`: konversi `int32` (tipe proto) ke `int` (tipe Go biasa). Go tidak pernah mengonversi tipe angka secara otomatis.

### 6g. `GetTable`

[liarsTable.go:362-383](../../extend/rps-liars-table/pkg/service/liarsTable.go#L362-L383)

```go
func (s *Server) GetTable(ctx context.Context, req *pb.GetTableRequest) (*pb.TableView, error) {
	userID, err := caller(ctx)
	if err != nil {
		return nil, err
	}
	// Reading only saves when a timeout moved the table on.
	t, err := s.mutate(ctx, req.SessionId, func(t *table.Table) (bool, error) {
		if t.SeatOf(userID) < 0 {
			return false, table.ErrNotAtTable
		}
		return false, nil
	})
	if errors.Is(err, store.ErrNotFound) {
		// Nobody has sat yet. That is the normal state of a new match, not an error: answer with the WAITING table
		// built from the session, unsaved, so a read never creates a table and never starts its sit timer.
		t, err = s.tableFromSession(ctx, req.SessionId, userID)
	}
	if err != nil {
		return nil, toStatus(err)
	}
	return View(t, userID), nil
}
```

`GetTable` juga lewat `mutate`, supaya membaca meja ikut menerapkan timeout. `fn` selalu mengembalikan `changed = false`, jadi penyimpanan hanya terjadi kalau `Advance` memajukan meja.

Kasus "belum ada yang duduk" dulu menjawab 404 dan client menampilkannya sebagai error. Perbaikannya (commit `2c2989a`): bangun meja `WAITING` dari session **tanpa menyimpannya**. Membaca tidak boleh membuat meja, karena meja tersimpan memulai hitungan 60 detik.

### 6h. Setelah simpan: Lobby dan outbox

[liarsTable.go:141-185](../../extend/rps-liars-table/pkg/service/liarsTable.go#L141-L185)

```go
func (s *Server) afterSave(ctx context.Context, t *table.Table) {
	payload, _ := json.Marshal(map[string]string{"sessionId": t.ID})
	for _, seat := range t.Seats {
		userID := seat.UserID
		go func() {
			nctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
			defer cancel()
			if err := s.Notifier.Notify(nctx, userID, s.Config.UpdateTopic, string(payload)); err != nil {
				s.Log.Warn("lobby notify failed", "table", t.ID, "error", err)
			}
		}()
	}
	if t.Outbox != nil && t.Outbox.State == table.OutboxPending {
		s.flushOutbox(ctx, t.ID)
	}
}

// flushOutbox publishes a pending TABLE_FINISHED/TABLE_CANCELLED and marks it sent. It reads the stored table first,
// so a message another request already sent is not sent again. A failure leaves it pending for the sweeper; two
// replicas racing may still publish twice, which the treasurer's ledger absorbs.
func (s *Server) flushOutbox(ctx context.Context, id string) {
	t, err := s.Store.Get(ctx, id)
	if err != nil || t.Outbox == nil || t.Outbox.State != table.OutboxPending {
		return
	}
	body, err := json.Marshal(EventFor(t))
	if err != nil {
		s.Log.Error("encode table event", "table", id, "error", err)
		return
	}
	if err := s.Publisher.Publish(ctx, s.Config.EventsTopic, string(body)); err != nil {
		s.Log.Warn("publish table event failed; the sweeper will retry", "table", id, "error", err)
		return
	}
	for attempt := 0; attempt < casAttempts; attempt++ {
		cur, err := s.Store.Get(ctx, id)
		if err != nil || cur.Outbox == nil || cur.Outbox.State != table.OutboxPending {
			return
		}
		cur.Outbox.State = table.OutboxSent
		if err := s.Store.Replace(ctx, cur, cur.Version); !errors.Is(err, store.ErrConflict) {
			return
		}
	}
}
```

**Notifikasi Lobby `rps_table_update`.** Payload-nya hanya `{"sessionId": "..."}`, tanpa isi meja. Notifikasi Lobby dikirim ke user tertentu, tapi isinya tidak disensor per pemain. Kalau isi meja ikut, lock lawan bisa bocor. Jadi notifikasi hanya berkata "meja berubah", lalu client memanggil `GetTable` yang menyensor dengan benar (bagian 7).

- `userID := seat.UserID` sebelum `go func()`: salinan per iterasi untuk goroutine. (Sejak Go 1.22 variabel loop sudah per iterasi, tapi salinan eksplisit membuat maksudnya jelas.)
- `go func() { ... }()`: notifikasi dikirim di background, response ke pemain tidak menunggu Lobby.
- `context.WithoutCancel(ctx)`: context request akan dibatalkan begitu response terkirim. Tanpa `WithoutCancel`, notifikasi di background ikut batal (primer §16). Timeout 5 detik dipasang sendiri.
- `json.Marshal(...)` mengembalikan `([]byte, error)`; `string(payload)` mengubah byte ke string.

**Outbox.** Masalah yang diselesaikan: "simpan hasil meja" dan "kirim pesan ke Bendahara" adalah dua sistem berbeda (MongoDB dan Async Messaging). Tidak bisa dibuat atomik.

| Urutan | Proses mati di tengah | Akibat |
| --- | --- | --- |
| kirim pesan, lalu simpan meja | sesudah kirim | Bendahara membayar meja yang di database belum selesai |
| simpan meja, lalu kirim pesan (tanpa outbox) | sesudah simpan | meja selesai, **tidak ada yang tahu** harus membayar. Chip hilang |
| **outbox**: simpan meja + pesan `pending` dalam satu dokumen, lalu kirim, lalu tandai `sent` | kapan pun | pesan masih `pending` di dokumen → sweeper mengirim ulang |

Konsekuensinya, pesan bisa terkirim **lebih dari sekali** (mis. terkirim, lalu proses mati sebelum ditandai `sent`). Ini disebut *at-least-once delivery*. Bendahara wajib idempotent, dan memang begitu (bab 03).

`flushOutbox` membaca ulang meja dari store dulu: kalau request lain sudah mengirimnya, tidak dikirim lagi. Penandaan `sent` memakai compare-and-swap yang sama.

Isi pesan:

[liarsTable.go:48-80](../../extend/rps-liars-table/pkg/service/liarsTable.go#L48-L80)

```go
// TableEvent is the message on rps-table-events that rps-table-treasurer settles (ADR 009 contract).
type TableEvent struct {
	Type       string      `json:"type"` // TABLE_FINISHED | TABLE_CANCELLED
	TableID    string      `json:"tableId"`
	Namespace  string      `json:"namespace"`
	HouseRule  string      `json:"houseRule"`
	FinishedAt string      `json:"finishedAt"`
	Hands      int         `json:"hands"`
	Seats      []EventSeat `json:"seats"`
}

type EventSeat struct {
	UserID     string `json:"userId"`
	BuyIn      int    `json:"buyIn"`
	BuyInState string `json:"buyInState"` // "", pending, done
	FinalChips int    `json:"finalChips"` // RPSC to pay back; 0 on a cancelled table (the refund is the buy-in)
	Outcome    string `json:"outcome"`    // win | lose | draw, empty when cancelled
}

func EventFor(t *table.Table) TableEvent {
	ev := TableEvent{
		Type: t.Outbox.Type, TableID: t.ID, Namespace: t.Namespace, HouseRule: string(t.Rule),
		FinishedAt: t.FinishedAt.UTC().Format(time.RFC3339), Hands: len(t.Hands),
	}
	for i, seat := range t.Seats {
		es := EventSeat{UserID: seat.UserID, BuyIn: table.BuyIn, BuyInState: string(seat.BuyIn), Outcome: t.Outcome(i)}
		if t.Status == table.StatusFinished {
			es.FinalChips = seat.Chips
		}
		ev.Seats = append(ev.Seats, es)
	}
	return ev
}
```

Contoh pesan untuk meja dari bagian 3b yang berakhir `[12, 28]`:

```json
{
  "type": "TABLE_FINISHED",
  "tableId": "a1b2c3",
  "namespace": "dzakwan-rpsarena",
  "houseRule": "NONE",
  "finishedAt": "2026-11-27T10:04:30Z",
  "hands": 5,
  "seats": [
    { "userId": "<Pemain A>", "buyIn": 20, "buyInState": "done", "finalChips": 12, "outcome": "lose" },
    { "userId": "<Pemain B>", "buyIn": 20, "buyInState": "done", "finalChips": 28, "outcome": "win" }
  ]
}
```

Pesan ini adalah **kontrak** antar app. Bendahara punya salinan struct yang sama ([treasurer.go:28-45](../../extend/rps-table-treasurer/pkg/service/treasurer.go#L28-L45)). Mengubah satu sisi tanpa sisi lain akan merusak pembayaran.

- `time.RFC3339` = format `2026-11-27T10:04:30Z`.
- `FinalChips` hanya diisi untuk meja `FINISHED`. Meja batal → 0, dan refund-nya adalah `BuyIn`.

### 6i. `Sweep`

[liarsTable.go:385-399](../../extend/rps-liars-table/pkg/service/liarsTable.go#L385-L399)

```go
// Sweep advances tables nobody is calling and publishes unsent outbox messages. main runs it on a ticker.
func (s *Server) Sweep(ctx context.Context) {
	ids, err := s.Store.Due(ctx, 100)
	if err != nil {
		s.Log.Warn("sweeper query failed", "error", err)
		return
	}
	for _, id := range ids {
		if _, err := s.mutate(ctx, id, func(*table.Table) (bool, error) { return false, nil }); err != nil {
			s.Log.Warn("sweeper could not advance table", "table", id, "error", err)
			continue
		}
		s.flushOutbox(ctx, id)
	}
}
```

Setiap 10 detik (`TABLE_SWEEP_SECONDS`), sweeper mengambil maksimal 100 meja yang masih `WAITING`/`ACTIVE` atau punya outbox `pending`. Untuk tiap meja: `mutate` dengan `fn` yang tidak melakukan apa-apa (jadi hanya `Advance`), lalu coba kirim outbox.

Dengan beberapa replica, setiap replica menjalankan sweeper-nya sendiri. Aman, karena semua perubahan lewat compare-and-swap dan pesan ganda diserap ledger Bendahara.

## 7. `view.go`: apa yang boleh dilihat tiap pemain

[view.go:8-56](../../extend/rps-liars-table/pkg/service/view.go#L8-L56)

```go
// View is the table as one player may see it.
//
// SECURITY: this is the only place table state leaves the service. The opponent's locked move and Call decision for
// the hand in play are never included; they appear in `hands` once the hand is revealed. Declarations open together:
// during DECLARE the opponent's declaration is withheld so the second player to declare gains nothing.
func View(t *table.Table, viewer string) *pb.TableView {
	you := t.SeatOf(viewer)
	v := &pb.TableView{
		SessionId:  t.ID,
		Status:     string(t.Status),
		HouseRule:  string(t.Rule),
		BannedMove: string(t.BannedMove),
		Hand:       int32(t.Hand),
		Phase:      string(t.Phase),
		YourSeat:   int32(you),
		BuyIn:      table.BuyIn,
		HandsTotal: table.Hands,
	}
	if !t.Deadline.IsZero() {
		v.PhaseDeadlineMs = t.Deadline.UnixMilli()
	}
	inPlay := t.Status == table.StatusActive
	for i, seat := range t.Seats {
		p := t.Current[i]
		sv := &pb.SeatView{
			UserId:      seat.UserID,
			Seated:      seat.Seated,
			Chips:       int32(seat.Chips),
			HasDeclared: inPlay && p.Declared != "",
			Locked:      inPlay && p.Locked != "",
			ActedCall:   inPlay && p.Called != nil,
		}
		if inPlay && p.Declared != "" && (i == you || t.Phase != table.PhaseDeclare) {
			sv.Declared = string(p.Declared)
		}
		if inPlay && i == you {
			sv.LockedMove = string(p.Locked)
		}
		v.Seats = append(v.Seats, sv)
	}
	for _, h := range t.Hands {
		hv := &pb.HandView{Number: int32(h.Number), Winner: int32(h.Winner), ChipsAfter: []int32{int32(h.ChipsAfter[0]), int32(h.ChipsAfter[1])}}
		for i, s := range h.Seats {
			hv.Seats = append(hv.Seats, &pb.SeatHandView{Declared: string(s.Declared), Locked: string(s.Locked), Called: s.Called, Lied: h.Lied[i]})
		}
		v.Hands = append(v.Hands, hv)
	}
	return v
}
```

Siapa melihat apa, untuk hand yang sedang berjalan (Pemain A sebagai `viewer`):

| Data | Milik A sendiri | Milik B |
| --- | --- | --- |
| sudah declare? sudah lock? sudah call? | ya | ya (hanya `true`/`false`) |
| isi declare | ya | hanya **setelah** fase DECLARE lewat (keduanya sudah declare) |
| isi lock | ya | **tidak pernah** sampai hand selesai |
| call atau pass | ya (lewat `ActedCall`) | hanya bahwa B sudah memilih |
| hand yang sudah selesai | semua | semua |

Kenapa declare lawan ditahan selama DECLARE? Kalau B bisa melihat declare A, B tinggal menunggu A lalu memilih declare yang paling menguntungkan.

Ini satu-satunya jalan state meja keluar dari service. Satu function = satu tempat untuk diaudit. Test `TestOpponentSecretsStayHidden` memastikannya.

- `t.Deadline.UnixMilli()` → `int64` milidetik. protojson menulis `int64` sebagai **string** JSON (`"1764237630000"`), karena angka di atas 2^53 tidak aman di JavaScript. Client menangani ini ([liarsTable.ts:97-101](../../apps/client/src/ags/liarsTable.ts#L97-L101)).
- `int32(...)`: konversi eksplisit ke tipe field proto.

## 8. `pkg/agsapi`: panggilan ke AGS

> **Intinya:** satu struct `AGS` memenuhi keempat interface (`Sessions`, `Wallet`, `Notifier`) memakai AccelByte Go SDK. Publisher Async Messaging terpisah karena lewat sidecar gRPC, bukan REST AGS.

### 8a. Membaca game session

[agsapi.go:71-100](../../extend/rps-liars-table/pkg/agsapi/agsapi.go#L71-L100)

```go
func (a *AGS) Get(ctx context.Context, sessionID string) (*Session, error) {
	res, err := a.Sessions.GetGameSessionShort(&game_session.GetGameSessionParams{
		Namespace: a.Namespace, SessionID: sessionID, Context: ctx,
	})
	var notFound *game_session.GetGameSessionNotFound
	if errors.As(err, &notFound) {
		return nil, ErrSessionNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("get game session: %w", err)
	}
	s := &Session{Attributes: map[string]any{}}
	if res.Configuration != nil && res.Configuration.Name != nil {
		s.Template = *res.Configuration.Name
	}
	for _, m := range res.Members {
		if m == nil || m.ID == nil {
			continue
		}
		status := ""
		if m.StatusV2 != nil {
			status = *m.StatusV2
		}
		s.Members = append(s.Members, Member{UserID: *m.ID, Status: status})
	}
	if attrs, ok := res.Attributes.(map[string]any); ok {
		s.Attributes = attrs
	}
	return s, nil
}
```

- Pola SDK AccelByte: `XxxShort(&XxxParams{...})`. Varian `Short` mengembalikan payload sukses langsung atau `error`. Token server diambil otomatis dari `TokenRepository` (diisi saat `LoginClient` di `main.go`).
- `errors.As(err, &notFound)`: SDK punya tipe error per status HTTP. Ini cara mendeteksi 404 (primer §10).
- Model SDK memakai **pointer untuk field opsional** (`*string`). Setiap pointer dicek `!= nil` sebelum `*`. Lupa satu cek = panic saat AGS tidak mengirim field itu.
- Hasilnya diterjemahkan ke struct kecil `Session` milik kita. Service tidak bergantung pada model SDK yang besar.

### 8b. Debit tanpa retry otomatis

[agsapi.go:102-122](../../extend/rps-liars-table/pkg/agsapi/agsapi.go#L102-L122)

```go
func (a *AGS) noRetry() *utils.Retry {
	return &utils.Retry{MaxTries: 1, Backoff: utils.NewConstantBackoff(0), Transport: a.Wallets.Client.Runtime.Transport, RetryCodes: utils.RetryCodes}
}

func (a *AGS) Debit(ctx context.Context, userID string, amount int, meta map[string]string) error {
	amt := int64(amount)
	_, err := a.Wallets.DebitUserWalletByCurrencyCodeShort(&wallet.DebitUserWalletByCurrencyCodeParams{
		Namespace: a.Namespace, UserID: userID, CurrencyCode: a.Currency, Context: ctx, RetryPolicy: a.noRetry(),
		Body: &platformclientmodels.DebitByCurrencyCodeRequest{
			Amount: &amt, BalanceOrigin: "System", Reason: "Liar's Table buy-in", Metadata: meta,
		},
	})
	var bad *wallet.DebitUserWalletByCurrencyCodeBadRequest
	if errors.As(err, &bad) && bad.Payload != nil && bad.Payload.ErrorCode != nil && *bad.Payload.ErrorCode == insufficientBalanceCode {
		return ErrInsufficient
	}
	if err != nil {
		return fmt.Errorf("debit wallet: %w", err)
	}
	return nil
}
```

- **Kenapa `MaxTries: 1`?** SDK bisa mengulang request otomatis saat timeout. Untuk debit, "timeout" bisa berarti AGS sudah mendebit tapi jawabannya hilang. Retry otomatis = debit kedua. Jadi retry dimatikan, dan keputusan "sudah terdebit atau belum" diambil oleh `HasTransaction` di Sit berikutnya.
- `Metadata: meta` berisi `{"tableId": "a1b2c3", "kind": "buyin"}`. Metadata ini tersimpan di transaksi wallet AGS, dan menjadi "kunci" untuk menemukan transaksi itu lagi.
- `amt := int64(amount)` lalu `&amt`: field `Amount` di model SDK bertipe `*int64`. Tidak bisa menulis `&int64(amount)`; nilai harus disimpan di variabel dulu (sama seperti `&pass` di 3g).
- `insufficientBalanceCode = 35124` ([agsapi.go:29-30](../../extend/rps-liars-table/pkg/agsapi/agsapi.go#L29-L30)): error code Platform untuk saldo kurang, diubah menjadi `ErrInsufficient` supaya service bisa memberi pesan yang jelas.

### 8c. `HasTransaction`

[agsapi.go:124-156](../../extend/rps-liars-table/pkg/agsapi/agsapi.go#L124-L156)

```go
func (a *AGS) HasTransaction(ctx context.Context, userID, action string, meta map[string]string) (bool, error) {
	limit := int32(20)
	res, err := a.Wallets.ListUserCurrencyTransactionsShort(&wallet.ListUserCurrencyTransactionsParams{
		Namespace: a.Namespace, UserID: userID, CurrencyCode: a.Currency, Limit: &limit, Context: ctx,
	})
	if err != nil {
		return false, fmt.Errorf("list wallet transactions: %w", err)
	}
	for _, tx := range res.Data {
		if tx != nil && tx.WalletAction == action && metadataMatches(tx.Metadata, meta) {
			return true, nil
		}
	}
	return false, nil
}

// metadataMatches compares through JSON because the SDK hands metadata back as an untyped value.
func metadataMatches(raw any, want map[string]string) bool {
	b, err := json.Marshal(raw)
	if err != nil {
		return false
	}
	var got map[string]any
	if json.Unmarshal(b, &got) != nil {
		return false
	}
	for k, v := range want {
		if s, _ := got[k].(string); s != v {
			return false
		}
	}
	return true
}
```

Mencari di 20 transaksi RPSC terakhir pemain: adakah `DEBIT` dengan `metadata.tableId = "a1b2c3"` dan `kind = "buyin"`?

`metadataMatches` memakai trik **round-trip JSON**: SDK mengembalikan metadata sebagai `any` yang bentuk konkretnya tidak dijamin. Di-encode ke JSON lalu di-decode ke `map[string]any` memberi bentuk yang pasti, tanpa menebak tipe internal SDK.

### 8d. Lobby dan Async Messaging

[agsapi.go:158-179](../../extend/rps-liars-table/pkg/agsapi/agsapi.go#L158-L179)

```go
func (a *AGS) Notify(ctx context.Context, userID, topic, message string) error {
	return a.Lobby.SendSpecificUserFreeformNotificationV1AdminShort(&notification.SendSpecificUserFreeformNotificationV1AdminParams{
		Namespace: a.Namespace, UserID: userID, Context: ctx,
		Body: &lobbyclientmodels.ModelFreeFormNotificationRequestV1{Message: &message, TopicName: &topic},
	})
}

// AsyncPublisher sends through the Async Messaging sidecar. With publishing disabled (local runs) it only logs.
type AsyncPublisher struct {
	Client  asyncMessaging.AsyncMessagingPublisherServiceClient
	Enabled bool
	Log     func(msg string, args ...any)
}

func (p *AsyncPublisher) Publish(ctx context.Context, topic, body string) error {
	if !p.Enabled {
		p.Log("async messaging disabled; message not published", "topic", topic, "body", body)
		return nil
	}
	_, err := p.Client.PublishMessage(ctx, &asyncMessaging.PublishMessageRequest{Topic: topic, Body: body})
	return err
}
```

- **Lobby free-form notification**: AGS mengirim pesan ke koneksi WebSocket Lobby milik user itu. Client menerimanya sebagai notifikasi dengan topic `rps_table_update`.
- **Async Messaging publisher**: app Extend tidak memanggil Kafka/SNS langsung. CSM memasang **sidecar** (proses pendamping) di `localhost:7474` yang menerima gRPC `PublishMessage`. Kontraknya di [publisher_service.proto](../../extend/rps-liars-table/pkg/proto/async_messaging/publisher_service.proto). Sidecar meneruskan pesan ke topic `rps-table-events`, yang dilanggan Bendahara.
- `args ...any` = **variadic parameter**: bisa menerima nol atau lebih argumen (seperti `...args` di JS). `logger.Info` punya signature yang sama, jadi bisa dimasukkan langsung sebagai `Log`.
- `ASYNC_MESSAGING_PUBLISHER_ENABLED=false` (lokal): pesan hanya ditulis ke log. Di AGS **wajib** `true`, kalau tidak Bendahara tidak pernah menerima apa pun (checklist Phase 11 langkah 5).

## 9. `main.go`: merakit semuanya

Sebagian besar `main.go` adalah template (logging, metrics, tracing, Swagger). Bagian yang kita tulis:

[main.go:189-236](../../extend/rps-liars-table/main.go#L189-L236)

```go
	// Table storage (ADR 009): Extend NoSQL in AGS, a local mongo container in docker compose, or memory for a quick
	// local run without either (TABLE_STORE=memory; tables vanish on restart).
	var tableStore store.Store
	if common.GetEnv("TABLE_STORE", "mongo") == "memory" {
		tableStore = store.NewMemory()
		logger.Warn("using in-memory table store; do not use with more than one replica")
	} else {
		host, caFile := common.GetEnv("DOCDB_HOST", "mongodb:27017"), common.GetEnv("DOCDB_CA_CERT_FILE_PATH", "")
		database := common.GetEnv("DOCDB_DATABASE_NAME", "liars_table")
		uri := store.ConnectionString(host, common.GetEnv("DOCDB_USERNAME", "admin"), common.GetEnv("DOCDB_PASSWORD", "password"), caFile)
		logger.Info("opening the table store", "host", host, "database", database, "tls", caFile != "")
		budget := time.Duration(common.GetEnvInt("DOCDB_CONNECT_SECONDS", 120)) * time.Second
		mongoStore, err := store.ConnectWithRetry(ctx, uri, database, budget, logger)
		if err != nil {
			logger.Error("failed to open the table store", "error", err)
			os.Exit(1)
		}
		defer func() {
			closeCtx, closeCancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer closeCancel()
			_ = mongoStore.Close(closeCtx)
		}()
		tableStore = mongoStore
	}

	ags := &agsapi.AGS{
		Namespace: namespace,
		Currency:  common.GetEnv("TABLE_CURRENCY", "RPSC"),
		Sessions:  &session.GameSessionService{Client: factory.NewSessionClient(configRepo), TokenRepository: tokenRepo},
		Wallets:   &platform.WalletService{Client: factory.NewPlatformClient(configRepo), TokenRepository: tokenRepo},
		Lobby:     &lobby.NotificationService{Client: factory.NewLobbyClient(configRepo), TokenRepository: tokenRepo},
	}
	tableServer := &service.Server{
		Config: service.Config{
			Namespace:   namespace,
			Template:    common.GetEnv("TABLE_SESSION_TEMPLATE", "rps-table"),
			EventsTopic: common.GetEnv("TABLE_EVENTS_TOPIC", "rps-table-events"),
			UpdateTopic: common.GetEnv("TABLE_UPDATE_TOPIC", "rps_table_update"),
		},
		Store:     tableStore,
		Sessions:  ags,
		Wallet:    ags,
		Notifier:  ags,
		Publisher: &agsapi.AsyncPublisher{Client: publisherClient, Enabled: publishEnabled, Log: logger.Info},
		Log:       logger,
		Now:       store.Now,
	}
	pb.RegisterLiarsTableServer(s, tableServer)
```

- `var tableStore store.Store` lalu diisi salah satu implementasi: dependency injection di titik paling atas.
- `common.GetEnv(key, default)` ([utils.go:14-20](../../extend/rps-liars-table/pkg/common/utils.go#L14-L20)): baca env, pakai default kalau tidak ada. `DOCDB_*` diisi CSM setelah database `liars_table` dibuat di Admin Portal. Default `admin`/`password` hanya untuk container Mongo lokal di `docker-compose.yaml`.
- `defer func() { ... }()`: menutup koneksi Mongo saat `main` selesai (setelah SIGTERM).
- `Sessions: ags, Wallet: ags, Notifier: ags`: satu objek memenuhi tiga interface sekaligus.
- `Log: logger.Info`: **method value**. Method yang diambil tanpa dipanggil menjadi function biasa yang sudah "terikat" ke `logger`.
- `configRepo` membaca `AB_BASE_URL`, `AB_CLIENT_ID`, `AB_CLIENT_SECRET` dari env (diisi CSM). `oauthService.LoginClient` di [main.go:162-171](../../extend/rps-liars-table/main.go#L162-L171) mengambil token client_credentials untuk IAM client `extend-rps-liars-table`, yang disimpan di `tokenRepo` dan dipakai semua panggilan SDK.

Bagian lain yang relevan:

| Blok | Baris | Isi |
| --- | --- | --- |
| Auth interceptor | [main.go:138-153](../../extend/rps-liars-table/main.go#L138-L153) | dipasang kalau `PLUGIN_GRPC_SERVER_AUTH_ENABLED` (default `true`) |
| Koneksi publisher | [main.go:173-187](../../extend/rps-liars-table/main.go#L173-L187) | gRPC client ke sidecar `localhost:7474`, `insecure` karena hanya di dalam pod |
| Sweeper | [main.go:238-250](../../extend/rps-liars-table/main.go#L238-L250) | primer §17 |
| Gateway HTTP | [main.go:258-274](../../extend/rps-liars-table/main.go#L258-L274) | grpc-gateway di port 8000 meneruskan ke gRPC `localhost:6565` |
| gRPC server | [main.go:321-332](../../extend/rps-liars-table/main.go#L321-L332) | port 6565 |

**Gateway dan `BASE_PATH`.** Setelah deploy, CSM memasang `BASE_PATH=/ext-dzakwan-rpsarena-rps-liars-table`. Request masuk ke `.../ext-dzakwan-rpsarena-rps-liars-table/v1/tables/s1`; gateway membuang prefiks itu lalu mencocokkan `/v1/tables/{session_id}`.

[gateway.go:25-47](../../extend/rps-liars-table/pkg/common/gateway.go#L25-L47)

```go
func NewGateway(ctx context.Context, grpcServerEndpoint string, basePath string) (*Gateway, error) {
	// Zero values (seat 0, false, 0 chips) are meaningful in a TableView, so they are always emitted.
	mux := runtime.NewServeMux(runtime.WithMarshalerOption(runtime.MIMEWildcard, &runtime.JSONPb{
		MarshalOptions:   protojson.MarshalOptions{EmitUnpopulated: true},
		UnmarshalOptions: protojson.UnmarshalOptions{DiscardUnknown: true},
	}))
	opts := []grpc.DialOption{grpc.WithTransportCredentials(insecure.NewCredentials())}
	err := pb.RegisterLiarsTableHandlerFromEndpoint(ctx, mux, grpcServerEndpoint, opts)
	if err != nil {
		return nil, err
	}

	return &Gateway{
		mux:      mux,
		basePath: basePath,
	}, nil
}

func (g *Gateway) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// Strip the base path, since the base_path configuration in protofile won't actually do the routing
	// Reference: https://github.com/grpc-ecosystem/grpc-gateway/pull/919/commits/1c34df861cfc0d6cb19ea617921d7d9eaa209977
	http.StripPrefix(g.basePath, g.mux).ServeHTTP(w, r)
}
```

Perubahan kita dari template: `EmitUnpopulated: true`. Secara default protojson **tidak menulis** field bernilai nol. Akibatnya `yourSeat: 0` (kursi pertama), `chips: 0`, dan `locked: false` hilang dari JSON, dan client tidak bisa membedakan "kursi 0" dari "tidak ada". Sekarang semua field selalu ditulis.

`DiscardUnknown: true`: field JSON tak dikenal di body diabaikan, bukan ditolak.

`RegisterLiarsTableHandlerFromEndpoint` adalah kode generated (`service.pb.gw.go`) yang menerjemahkan HTTP → gRPC, termasuk meneruskan header `Authorization` sebagai metadata.

**CORS** ([cors.go](../../extend/rps-liars-table/pkg/common/cors.go), template): mati kecuali `CORS_ENABLED=true`. Di dev, client memanggil lewat proxy Vite `/table` ([vite.config.ts:54-59](../../apps/client/vite.config.ts#L54-L59)), jadi browser melihat origin yang sama dan CORS tidak diperlukan.

## 10. Test

Dijalankan dengan `pnpm extend:test` dari root repo.

[pkg/table/table_test.go](../../extend/rps-liars-table/pkg/table/table_test.go):

| Test | Yang dibuktikan |
| --- | --- |
| `TestPlayHandParityVectors` | `PlayHand` Go memberi hasil yang **sama** dengan vektor di `packages/shared/test-vectors/liars-table.json`, dan total chip tidak pernah berubah |
| `TestNewSortsSeatsAndIgnoresBannedMoveUnlessRuleSaysSo` | urutan kursi = urutan user ID |
| `TestBothSeatedStartsHandOne` | dua `MarkSeated` → `ACTIVE`, hand 1, `DECLARE` |
| `TestFiveHandsFinishWithOutbox` | 5 hand → `FINISHED` + outbox `TABLE_FINISHED pending` |
| `TestBustEndsTableEarly` | pemain 0 chip → meja selesai sebelum hand 5 |
| `TestActionValidation` | semua error aturan muncul di kondisi yang benar |
| `TestTimeoutsFillSilentSeats` | diam = declare acak, lock jujur, pass |
| `TestAbandonedTableFinishesThroughTimeouts` | meja yang ditinggal selesai lewat `Advance` |
| `TestSecondPlayerNeverSitsCancels` | 60 detik → `CANCELLED` + outbox `TABLE_CANCELLED` |
| `TestParseRuleDefaultsToNone` | attribute kosong/aneh → `NONE` |

[pkg/service/liarsTable_test.go](../../extend/rps-liars-table/pkg/service/liarsTable_test.go) memakai `harness` dengan store `Memory`, wallet palsu (alice dan bob masing-masing 50 RPSC), dan jam yang bisa dimajukan:

| Test | Yang dibuktikan |
| --- | --- |
| `TestSitDebitsOnceAndStartsTheTable` | Sit dua kali tetap satu debit; saldo alice 50 → 30 |
| `TestPendingBuyInIsNotDebitedTwice` | simulasi crash sesudah debit: kursi `pending` + transaksi ada → Sit berikutnya tidak mendebit ulang |
| `TestInsufficientBalanceIsRefusedAndReleasesTheSeat` | saldo kurang → `FailedPrecondition`, kursi kembali kosong |
| `TestStrangersAndMissingTokensAreRefused` | bukan member → `PermissionDenied`; tanpa user di context → `Unauthenticated` |
| `TestOpponentSecretsStayHidden` | declare/lock lawan tidak bocor di `View` |
| `TestFullTablePublishesOneFinishedEvent` | satu meja penuh → tepat **satu** pesan `TABLE_FINISHED` |
| `TestBannedMoveFromHouseRuleIsEnforced` | `BANNED_MOVE` + `paper` → `InvalidArgument` |
| `TestSweeperCancelsWhenSecondPlayerNeverSits` | sweeper membatalkan meja dan menerbitkan `TABLE_CANCELLED` |
| `TestGetTableDoesNotSaveWhenNothingChanged` | `GetTable` tidak menaikkan versi |
| `TestGetTableBeforeAnySitIsWaitingAndUnsaved` | sebelum Sit: view `WAITING`, tidak ada dokumen tersimpan |
| `TestGetTableWithOnePlayerLeftIsNotFound` | session dengan satu member aktif → `NotFound` |

Contoh pola test dengan fake ([liarsTable_test.go:26-49](../../extend/rps-liars-table/pkg/service/liarsTable_test.go#L26-L49)): `fakeWallet` mengimplementasikan interface `agsapi.Wallet` dengan map biasa. Karena service hanya mengenal interface, ia tidak bisa membedakan wallet palsu dari wallet AGS.

Test lain: `claims_test.go` (membaca `sub`, menolak token tanpa `sub`), `connstring_test.go` (CA file menyalakan TLS), `cors_test.go` (template).

## 11. Ringkasan kegagalan dan pengamannya

| Kejadian | Pengaman | Di mana |
| --- | --- | --- |
| Pemain mengaku sebagai pemain lain | identitas hanya dari `sub` token tervalidasi | interceptor + `claims.go` |
| Orang luar memanggil endpoint meja | cek member session `JOINED`/`CONNECTED` di AGS | `tableFromSession` |
| Dua request bersamaan di replica berbeda | compare-and-swap `version`, retry 4× | `mutate`, `store.Replace` |
| Proses mati di tengah debit buy-in | status `pending` + `HasTransaction`; SDK retry dimatikan | `Sit`, `agsapi.Debit` |
| Saldo kurang | error code 35124 → 400 yang jelas, kursi dilepas | `Sit` |
| Kedua pemain pergi | `Advance` lewat sweeper tiap 10 detik | `table.Advance`, `Sweep` |
| Pemain kedua tidak pernah datang | batal setelah 60 detik + refund oleh Bendahara | `Advance`, bab 03 |
| Pesan ke Bendahara hilang | outbox di dokumen meja + sweeper kirim ulang | `finish`, `flushOutbox` |
| Pesan ke Bendahara terkirim dua kali | ledger idempotent di Bendahara | bab 03 |
| Lock lawan bocor lewat API | semua output lewat `View`; notifikasi Lobby tanpa isi meja | `view.go`, `afterSave` |
| Error internal bocor ke pemain | error tak dikenal → `Unavailable` generik | `toStatus` |
| Database belum siap saat start | retry dengan backoff 120 detik | `ConnectWithRetry` |
| App Override mati | rule kosong → `NONE` | `table.ParseRule` |

## 12. Padanannya di RPS Arena: Fastify, AMS, Service Extension

> **Intinya:** wasit Liar's Table adalah **saudara** wasit duel klasik. Perannya sama (client meminta, wasit memutuskan); yang berbeda hanya tempat wasit berjalan dan tempat ia menyimpan state. Wasit ini bisa dibuat tanpa Extend.

### Tiga wasit di RPS Arena

| Mode | Template session | Wasit berjalan di |
| --- | --- | --- |
| Duel klasik | `rps-duel` | backend Fastify kita (`pnpm dev`, port 3001) |
| Duel klasik | `rps-duel-ams` | **dedicated server di AMS** (ADR 007): kode Fastify yang sama, dijalankan sebagai proses DS |
| Liar's Table | `rps-table` | **Extend Service Extension** `rps-liars-table` |

| | Duel klasik (Fastify) | Duel klasik di AMS | Liar's Table (Service Extension) |
| --- | --- | --- | --- |
| Kode | `apps/server/src/services/match.ts` + `routes/matches.ts` | sama, entry point `apps/server/src/ds/main.ts` | `extend/rps-liars-table` |
| Endpoint | `POST /matches/:sessionId/moves` | sama, ke IP:port DS hasil klaim | `POST /v1/tables/{sessionId}/hands/{hand}/...` |
| Siapa menjalankan | kita | AMS, satu proses per match | AGS (CSM), satu service untuk semua meja, selalu hidup |
| Identitas ke AGS | IAM client `rps-backend` | `rps-ds` | `extend-rps-liars-table`, dibuat otomatis oleh CSM |
| Verifikasi token pemain | plugin `auth.ts` (jose + JWKS) | sama | interceptor template + SDK validator |
| State | **memori proses** (`Map<string, SessionMatch>`) | memori, satu match per proses | **Extend NoSQL** + `version` |
| Efek samping (stat, koin, riwayat) | langsung di proses yang sama | sama | dipisah ke Event Handler lewat outbox + ledger |

Ketiganya memakai layanan AGS Online yang sama: IAM, Matchmaking, Session, Lobby, Wallet, Statistics, Cloud Save. Lihat juga [README: multiplayer](README.md#multiplayer-apa-yang-dikerjakan-ags-online-apa-yang-dikerjakan-extend).

### Bisa tanpa Service Extension?

Bisa. ADR 009 mencatat "wasit Liar's Table di Fastify" sebagai alternatif yang ditolak, dengan dua alasan:

1. **Tujuan Do M5**: men-deploy Service Extension sungguhan. Ini alasan proyek, bukan alasan teknis.
2. **Utang state di memori.** Restart menghapus match yang sedang berjalan, dua replica tidak mungkin, dan efek samping belum tahan crash.

Alasan kedua **bukan kelebihan Extend**. Itu kelebihan **desain** yang dipasang di app Extend ini: state di database, compare-and-swap `version`, outbox, dan ledger. Pola yang sama bisa dipasang di Fastify dengan database apa pun, dan hasilnya sama tahannya.

### Yang benar-benar diberikan Service Extension

- **AGS yang menjalankan.** Tidak perlu server, domain, atau TLS sendiri. URL menempel di base URL AGS (`/ext-dzakwan-rpsarena-rps-liars-table`).
- **Identitas dan secret diurus CSM.** IAM client dibuat otomatis, `AB_CLIENT_SECRET` dan `DOCDB_*` disuntikkan ke container.
- **Layanan khusus Extend**: Extend NoSQL dan Async Messaging.
- **Template siap pakai**: gRPC + gateway REST + Swagger + auth interceptor + metrics + tracing.

Biayanya: tagihan per VM-hour, siklus deploy lebih lambat (image-upload → deploy), debugging lewat `ags extend logs`, dan terikat ke template yang didukung.

### Kapan Service Extension cocok, kapan AMS

| Model | Wasit | Cocok untuk |
| --- | --- | --- |
| DS di AMS | satu proses per match, diklaim Session, hidup selama match | game **real-time** (shooter, racing, fighting): koneksi terus-menerus, update puluhan kali per detik |
| Service Extension | satu service untuk semua meja, state di database | game **turn-based / asinkron** (kartu, catur, suit, bluff): setiap aksi satu request HTTP |
| Backend sendiri | sama dengan Service Extension, tapi kita yang meng-hosting | sama |

Service Extension tidak cocok untuk real-time: tidak ada koneksi UDP/socket langsung ke app, setiap aksi adalah request HTTP lengkap (validasi token, baca dan tulis database), dan tidak ada game loop. Satu-satunya "tick" di sini adalah sweeper tiap 10 detik.

Liar's Table berbasis giliran dengan fase sampai 30 detik, jadi satu request REST per aksi ditambah notifikasi Lobby sudah cukup.

---

Sebelumnya: [01 · rps-house-rules](01-rps-house-rules.md) · Berikutnya: [03 · rps-table-treasurer](03-rps-table-treasurer.md)
