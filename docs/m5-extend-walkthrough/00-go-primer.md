# 00 · Primer syntax Go

> **Intinya:** ketiga app Extend ditulis dalam Go. Halaman ini menjelaskan syntax Go yang muncul berulang di bab 01–03, memakai potongan kode asli dari repo. Baca sekali; bab berikutnya akan merujuk ke nomor bagian di sini (mis. "lihat primer §7").

Kalau kamu terbiasa TypeScript, kolom "Padanan TS" membantu. Bagian bertanda *(boleh dilewati)* tidak wajib untuk memahami alur utama.

## Daftar isi

1. [Package dan import](#1-package-dan-import)
2. [Variabel: `:=`, `var`, `const`](#2-variabel--var-const)
3. [Tipe bernama: `type Move string`](#3-tipe-bernama-type-move-string)
4. [Struct dan struct tag](#4-struct-dan-struct-tag)
5. [Array `[2]int` vs slice `[]T` vs map](#5-array-2int-vs-slice-t-vs-map)
6. [Function, multiple return, dan `error`](#6-function-multiple-return-dan-error)
7. [Method dan receiver `(t *Table)`](#7-method-dan-receiver-t-table)
8. [Pointer: `*` dan `&`](#8-pointer--dan-)
9. [Interface dan dependency injection](#9-interface-dan-dependency-injection)
10. [Sentinel error, `errors.Is`, `errors.As`, `%w`](#10-sentinel-error-errorsis-errorsas-w)
11. [`switch` tanpa ekspresi](#11-switch-tanpa-ekspresi)
12. [`for` dan `range`](#12-for-dan-range)
13. [Closure: function sebagai argumen](#13-closure-function-sebagai-argumen)
14. [`defer`](#14-defer)
15. [`sync.Mutex`](#15-syncmutex)
16. [`context.Context`](#16-contextcontext)
17. [Goroutine, channel, `select`, ticker](#17-goroutine-channel-select-ticker)
18. [Type assertion `v.(string)` dan `any`](#18-type-assertion-vstring-dan-any)
19. [gRPC: status code dan kode generated](#19-grpc-status-code-dan-kode-generated)
20. [Test di Go](#20-test-di-go)

---

## 1. Package dan import

Setiap file Go diawali `package <nama>`. Semua file di satu folder adalah satu package. Nama yang diawali **huruf besar** (`Table`, `PlayHand`) bisa dipakai dari package lain (*exported*). Nama huruf kecil (`beats`, `check`) hanya terlihat di package itu sendiri. Inilah pengganti `export` di TypeScript.

[liarsTable.go:1-20](../../extend/rps-liars-table/pkg/service/liarsTable.go#L1-L20)

```go
// Package service exposes the Liar's Table referee over gRPC (and REST through the gateway).
package service

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"math/rand/v2"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"rps-liars-table/pkg/agsapi"
	"rps-liars-table/pkg/common"
	pb "rps-liars-table/pkg/pb"
	"rps-liars-table/pkg/store"
	"rps-liars-table/pkg/table"
)
```

- Grup pertama: standard library Go (`context`, `time`, ...).
- Grup kedua: library pihak ketiga (gRPC).
- Grup ketiga: package milik app ini sendiri. Prefiks `rps-liars-table/` adalah nama module di `go.mod`.
- `pb "rps-liars-table/pkg/pb"` memberi **alias** `pb` pada package itu, lalu kode memanggil `pb.TableView`. Di sini alias kebetulan sama dengan nama folder, jadi fungsinya hanya menegaskan. Alias benar-benar berguna kalau nama package asli panjang atau bentrok, misalnya `asyncMessaging "rps-liars-table/pkg/pb/async_messaging"` di `main.go`. Padanan TS: `import * as pb from '...'`.
- Setelah import, nama dipanggil dengan prefiks package: `table.New(...)`, `store.ErrNotFound`, `status.Error(...)`.

## 2. Variabel: `:=`, `var`, `const`

| Syntax | Arti | Padanan TS |
| --- | --- | --- |
| `x := 5` | deklarasi + isi, tipe ditebak compiler. Hanya di dalam function | `let x = 5` |
| `var x int` | deklarasi, isi awal *zero value* (`0`, `""`, `false`, `nil`) | `let x: number = 0` |
| `const BuyIn = 20` | konstanta compile-time | `const BUY_IN = 20` |
| `a, b = b, a` | assignment beberapa variabel sekaligus | `[a, b] = [b, a]` |

Contoh konstanta aturan meja:

[table.go:52-60](../../extend/rps-liars-table/pkg/table/table.go#L52-L60)

```go
const (
	BuyIn        = 20
	StartChips   = 20
	Hands        = 5
	Stake        = 4
	CallPenalty  = 4
	PhaseTimeout = 30 * time.Second
	SitTimeout   = 60 * time.Second
)
```

`30 * time.Second` bertipe `time.Duration` (durasi dalam nanodetik). Go tidak punya angka "detik" polos; durasi selalu dikalikan satuan.

**Zero value penting di kode ini.** `Deadline time.Time` yang belum diisi bernilai "waktu nol", dicek dengan `t.Deadline.IsZero()`. String kosong `""` dipakai sebagai "belum ada" (mis. `Declared == ""` berarti belum declare).

## 3. Tipe bernama: `type Move string`

[table.go:13-21](../../extend/rps-liars-table/pkg/table/table.go#L13-L21)

```go
type Move string

const (
	Rock     Move = "rock"
	Paper    Move = "paper"
	Scissors Move = "scissors"
)

var Moves = []Move{Rock, Paper, Scissors}
```

`Move` isinya string, tapi compiler menganggapnya tipe berbeda. Function yang minta `Move` tidak bisa diberi `string` sembarangan tanpa konversi eksplisit `Move(s)`. Padanan TS paling dekat: `type Move = 'rock' | 'paper' | 'scissors'`, walau Go **tidak** membatasi isinya. Validasi tetap harus ditulis sendiri (lihat `ParseMove` di bab 02).

## 4. Struct dan struct tag

Struct = kumpulan field, mirip `interface`/`type` objek di TS.

[table.go:149-154](../../extend/rps-liars-table/pkg/table/table.go#L149-L154)

```go
type Seat struct {
	UserID string     `bson:"userId"`
	Seated bool       `bson:"seated"`
	BuyIn  BuyInState `bson:"buyIn"`
	Chips  int        `bson:"chips"`
}
```

Teks di antara backtick (`` `bson:"userId"` ``) adalah **struct tag**. Tag adalah metadata yang dibaca library saat runtime:

- `bson:"userId"` → driver MongoDB menyimpan field `UserID` dengan nama `userId` di dokumen.
- `json:"tableId"` → `encoding/json` memakai nama `tableId` saat encode/decode JSON.

Tanpa tag, nama field Go (`UserID`) yang dipakai apa adanya.

Membuat nilai struct:

```go
Seats: [2]Seat{{UserID: ids[0]}, {UserID: ids[1]}},
```

Field yang tidak disebut bernilai zero value. `&Table{...}` membuat struct dan langsung mengambil pointer-nya (lihat §8).

## 5. Array `[2]int` vs slice `[]T` vs map

| Syntax | Arti | Dipakai di |
| --- | --- | --- |
| `[2]int` | **array**, panjang tetap 2, bagian dari tipe | chip kedua kursi: `Chips [2]int` |
| `[]HandRecord` | **slice**, panjang bisa bertambah | riwayat hand: `Hands []HandRecord` |
| `map[Move]Move` | **map** key → value | tabel "apa mengalahkan apa" |
| `append(s, x)` | tambah elemen ke slice, mengembalikan slice baru | `t.Hands = append(t.Hands, ...)` |
| `len(s)` | panjang | `len(ev.Seats) != 2` |
| `s[:20]` | potong slice | batas 20 riwayat |

Kenapa meja memakai `[2]`? Liar's Table selalu tepat dua kursi. Dengan array, compiler menjamin tidak ada kursi ketiga, dan dua array bisa dibandingkan langsung dengan `==` (dipakai di test: `got.Chips != c.Expect.Chips`).

Membaca map:

[table.go:23-30](../../extend/rps-liars-table/pkg/table/table.go#L23-L30)

```go
// beats[m] is the move m defeats.
var beats = map[Move]Move{Rock: Scissors, Paper: Rock, Scissors: Paper}

func ParseMove(s string) (Move, bool) {
	m := Move(s)
	_, ok := beats[m]
	return m, ok
}
```

`value, ok := m[key]` adalah pola "comma ok": `ok` bernilai `false` kalau key tidak ada. `_` membuang nilai yang tidak dipakai.

## 6. Function, multiple return, dan `error`

Go tidak punya `throw`/`try`. Function yang bisa gagal mengembalikan `error` sebagai nilai terakhir, dan pemanggil wajib mengeceknya.

```go
func (t *Table) check(userID string, hand int, phase Phase) (int, error) {
```

Baca: method `check` menerima tiga parameter dan mengembalikan **dua** nilai: `int` (nomor kursi) dan `error`.

Pola yang akan kamu lihat ratusan kali:

```go
seat, err := t.check(userID, hand, PhaseDeclare)
if err != nil {
	return err
}
```

`nil` adalah "tidak ada" (mirip `null`). `err == nil` artinya sukses. Kalau gagal, error diteruskan ke atas. Ini pengganti `try/catch` di TS: setiap titik gagal terlihat eksplisit.

Variasi satu baris: `if err := f(); err != nil { ... }`. Variabel `err` di sini hanya hidup di dalam blok `if`.

## 7. Method dan receiver `(t *Table)`

```go
func (t *Table) SeatOf(userID string) int {
```

Bagian `(t *Table)` sebelum nama function disebut **receiver**. Artinya `SeatOf` adalah method milik `Table`, dipanggil `tabel.SeatOf("alice")`. Di dalam method, `t` berperan seperti `this` di TS, tapi namanya bebas dan ditulis eksplisit.

Receiver pointer (`*Table`) berarti method bisa **mengubah** isi tabel aslinya. Semua method yang mengubah state meja (`Declare`, `Lock`, `MarkSeated`) memakai receiver pointer.

## 8. Pointer: `*` dan `&`

| Syntax | Arti |
| --- | --- |
| `*Table` (di tipe) | "pointer ke Table": alamat memori, bukan salinan |
| `&x` | ambil alamat `x` |
| `*p` (di ekspresi) | ambil nilai yang ditunjuk `p` |
| `p.Field` | Go otomatis men-dereference; tidak perlu `(*p).Field` |

Kenapa penting? Di Go, assignment struct **menyalin** seluruh isinya. Tanpa pointer, function yang menerima `Table` mengubah salinan dan perubahannya hilang.

Satu kegunaan khusus di kode ini: **pointer sebagai "belum diisi"**.

[table.go:156-161](../../extend/rps-liars-table/pkg/table/table.go#L156-L161)

```go
// Pending holds one seat's actions in the hand being played. Hidden fields never leave the service unredacted.
type Pending struct {
	Declared Move  `bson:"declared"`
	Locked   Move  `bson:"locked"`
	Called   *bool `bson:"called"`
}
```

`bool` hanya punya `true`/`false`. Tapi fase Call punya **tiga** keadaan: belum memilih, call, pass. `*bool` memberi keadaan ketiga: `nil` = belum memilih. Itu sebabnya kode mengecek `p.Called == nil` lalu menulis `t.Current[seat].Called = &call`.

## 9. Interface dan dependency injection

Interface Go = daftar method. Tipe apa pun yang punya method itu otomatis memenuhinya, **tanpa** menulis `implements`.

[agsapi.go:43-61](../../extend/rps-liars-table/pkg/agsapi/agsapi.go#L43-L61)

```go
type Sessions interface {
	Get(ctx context.Context, sessionID string) (*Session, error)
}

type Wallet interface {
	// Debit takes amount RPSC. Never retried automatically: a lost reply must not become a second debit.
	Debit(ctx context.Context, userID string, amount int, meta map[string]string) error
	// HasTransaction reports whether one of the user's recent RPSC transactions has this action (DEBIT, CREDIT) and
	// carries every key/value in meta. It settles a buy-in left "pending" by a crash.
	HasTransaction(ctx context.Context, userID, action string, meta map[string]string) (bool, error)
}

type Notifier interface {
	Notify(ctx context.Context, userID, topic, message string) error
}

type Publisher interface {
	Publish(ctx context.Context, topic, body string) error
}
```

Server wasit menyimpan field bertipe interface (`Wallet agsapi.Wallet`), bukan tipe konkret. Hasilnya:

- **Di produksi**, `main.go` mengisi semuanya dengan `*agsapi.AGS` yang benar-benar memanggil AGS.
- **Di test**, field diisi `fakeWallet` yang hanya menyimpan saldo di map.

Ini disebut *dependency injection*: logika wasit tidak tahu dan tidak peduli apakah wallet-nya asli. Pola yang sama dipakai untuk `store.Store` (Memory vs Mongo) dan `ledger.Ledger`.

## 10. Sentinel error, `errors.Is`, `errors.As`, `%w`

**Sentinel error** = nilai error global yang dibandingkan identitasnya.

[store.go:14-17](../../extend/rps-liars-table/pkg/store/store.go#L14-L17)

```go
var (
	ErrNotFound = errors.New("table not found")
	ErrConflict = errors.New("table changed concurrently")
)
```

| Syntax | Arti |
| --- | --- |
| `errors.New("...")` | membuat error baru |
| `fmt.Errorf("get game session: %w", err)` | membungkus error lain. `%w` menyimpan error asli di dalam |
| `errors.Is(err, store.ErrConflict)` | `true` kalau `err` **atau** error yang dibungkusnya adalah `ErrConflict` |
| `errors.As(err, &notFound)` | `true` kalau di rantai error ada error bertipe tertentu, lalu mengisinya ke `notFound` |

`errors.As` dipakai untuk error dari SDK AccelByte, karena SDK mengembalikan tipe per status HTTP (mis. `*game_session.GetGameSessionNotFound` untuk 404).

## 11. `switch` tanpa ekspresi

```go
switch {
case seats[0].Locked == seats[1].Locked:
case beats[seats[0].Locked] == seats[1].Locked:
	winner = 0
default:
	winner = 1
}
```

`switch {` tanpa nilai setelahnya = rantai `if / else if / else`. Case dievaluasi berurutan, yang pertama `true` dijalankan. **Tidak ada fall-through** otomatis seperti di JS, jadi tidak perlu `break`. Case kosong (baris pertama) artinya "kalau seri, tidak melakukan apa-apa".

Ada juga `switch x { case A, B: ... }` yang membandingkan `x` dengan beberapa nilai sekaligus.

## 12. `for` dan `range`

Go hanya punya `for`:

| Bentuk | Padanan TS |
| --- | --- |
| `for i := 0; i < 2; i++ { }` | `for (let i = 0; i < 2; i++)` |
| `for i, s := range t.Seats { }` | `t.Seats.forEach((s, i) => ...)` |
| `for _, m := range Moves { }` | `for (const m of Moves)` |
| `for i := range c.Current { }` | indeks saja |
| `for cond { }` | `while (cond)` |
| `for attempt := 1; ; attempt++ { }` | loop tanpa batas, keluar lewat `return` |

**Jebakan `range`:** variabel `s` di `for _, s := range t.Seats` adalah **salinan**. Mengubah `s.Chips` tidak mengubah meja. Karena itu kode memakai `p := &t.Current[i]` (pointer ke elemen asli) saat perlu menulis.

## 13. Closure: function sebagai argumen

Function di Go adalah nilai. Bisa disimpan di variabel dan dikirim sebagai argumen.

```go
func (s *Server) mutate(ctx context.Context, id string, fn func(*table.Table) (bool, error)) (*table.Table, error) {
```

Parameter `fn` bertipe "function yang menerima `*table.Table` dan mengembalikan `(bool, error)`". Pemanggil memberi function anonim:

```go
s.mutate(ctx, sessionID, func(t *table.Table) (bool, error) {
	...
	return true, nil
})
```

Function anonim itu bisa membaca variabel dari luar (mis. `userID`). Itulah **closure**. Padanan TS: `mutate(ctx, id, (t) => { ... })`.

Contoh closure kecil lain di `PlayHand`:

```go
transfer := func(from, amount int) {
	paid := min(amount, next[from])
	next[from] -= paid
	next[1-from] += paid
}
```

`transfer` mengubah `next` milik function luar. `min` adalah function bawaan Go sejak 1.21.

## 14. `defer`

```go
m.mu.Lock()
defer m.mu.Unlock()
```

`defer` menjadwalkan pemanggilan untuk dijalankan **saat function selesai**, lewat jalur mana pun (return normal, return error, atau panic). Padanan TS: blok `finally`. Dipakai untuk melepas lock, menutup koneksi, membatalkan timeout `context`.

## 15. `sync.Mutex`

Server gRPC melayani banyak request **bersamaan** (tiap request di goroutine sendiri, §17). Data yang dibagi antar request harus dijaga.

[grpcserver.go:78-82](../../extend/rps-house-rules/pkg/server/grpcserver.go#L78-L82)

```go
func (s *SessionManager) draw() (string, string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return Draw(s.rng)
}
```

`mu.Lock()` memastikan hanya satu goroutine yang masuk ke bagian ini dalam satu waktu. Yang lain menunggu sampai `Unlock()`. Di sini yang dijaga adalah random generator `rng`, yang tidak aman dipakai bersamaan.

## 16. `context.Context`

Hampir setiap function yang melakukan I/O menerima `ctx context.Context` sebagai parameter pertama. Context membawa tiga hal:

1. **Pembatalan**: kalau client memutus request, `ctx` dibatalkan dan panggilan AGS/Mongo di bawahnya ikut berhenti.
2. **Deadline**: `context.WithTimeout(ctx, 5*time.Second)` membuat context yang otomatis batal setelah 5 detik.
3. **Nilai per request**: `context.WithValue` menyimpan data seperti user ID pemanggil.

Di bab 02 kamu akan melihat interceptor auth menaruh `sub` token ke context, lalu handler membacanya dengan `common.UserIDFromContext(ctx)`.

`context.WithoutCancel(ctx)` *(Go 1.21)* membuat context turunan yang **tidak** ikut batal saat induknya batal. Dipakai untuk notifikasi Lobby yang dikirim di background setelah request selesai.

## 17. Goroutine, channel, `select`, ticker

| Syntax | Arti |
| --- | --- |
| `go f()` | jalankan `f` di **goroutine** baru (thread ringan), tanpa menunggu |
| `<-ch` | tunggu dan ambil nilai dari channel `ch` |
| `select { case <-a: ... case <-b: ... }` | tunggu channel mana pun yang siap duluan |
| `time.NewTicker(10*time.Second)` | channel `ticker.C` yang mengirim sinyal tiap 10 detik |
| `time.After(d)` | channel yang mengirim sekali setelah `d` |

Sweeper wasit:

[main.go:238-250](../../extend/rps-liars-table/main.go#L238-L250)

```go
	// The sweeper finishes tables nobody is calling anymore and republishes unsent table events.
	go func() {
		ticker := time.NewTicker(time.Duration(common.GetEnvInt("TABLE_SWEEP_SECONDS", 10)) * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				tableServer.Sweep(ctx)
			}
		}
	}()
```

Baca: "Di background, selamanya: kalau app dimatikan (`ctx.Done()`), berhenti. Kalau ticker berbunyi, jalankan `Sweep`." Padanan TS kasarnya `setInterval(() => sweep(), 10_000)`.

`go func() { ... }()`: definisikan function anonim lalu langsung jalankan di goroutine baru. Tanda `()` di akhir adalah pemanggilannya.

## 18. Type assertion `v.(string)` dan `any`

`any` (alias `interface{}`) = nilai bertipe apa saja, mirip `unknown` di TS. Untuk memakainya, tipe harus dipastikan dulu:

[table.go:41-50](../../extend/rps-liars-table/pkg/table/table.go#L41-L50)

```go
// ParseRule reads the house_rule session attribute. Anything else (including a missing attribute, which is what a
// session gets when the Session Manager override is down) plays NONE.
func ParseRule(v any) Rule {
	s, _ := v.(string)
	switch Rule(s) {
	case RuleInversion, RuleDoubleStakes, RuleBannedMove:
		return Rule(s)
	}
	return RuleNone
}
```

`s, ok := v.(string)`: kalau `v` memang string, `s` berisi nilainya dan `ok` = `true`. Kalau tidak (mis. `nil` karena attribute tidak ada), `s` = `""` dan **tidak panic**. Bentuk satu nilai `s := v.(string)` akan *panic* (crash) kalau tipenya salah, jadi kode ini selalu memakai bentuk dua nilai.

## 19. gRPC: status code dan kode generated

**Kode generated.** File `.proto` mendefinisikan kontrak (service, method, message). Skrip `proto.sh` menjalankan `protoc` yang menghasilkan file Go di `pkg/pb/` (`*.pb.go`, `*_grpc.pb.go`, `*.pb.gw.go`). File itu **jangan diedit manual**; ubah `.proto` lalu jalankan ulang `proto.sh`.

Dari `service LiarsTable { rpc Sit(...) ... }`, generator membuat:

- struct Go untuk setiap message (`pb.SitRequest`, `pb.TableView`), dengan getter aman-nil (`req.GetSession()`),
- interface `LiarsTableServer` yang harus diimplementasikan,
- struct `UnimplementedLiarsTableServer` yang menjawab "unimplemented" untuk semua method.

**Embedding.** Menulis tipe tanpa nama field di dalam struct disebut *embedding*:

```go
type Server struct {
	pb.UnimplementedLiarsTableServer
	Config    Config
```

`Server` "mewarisi" semua method `UnimplementedLiarsTableServer`, lalu menimpa yang ia tulis sendiri (`Sit`, `Declare`, ...). Kalau `.proto` kelak menambah RPC baru, kode tetap compile.

**Status code.** Handler gRPC mengembalikan error lewat `status.Error(codes.X, "pesan")`. Gateway REST (bab 02) menerjemahkannya ke HTTP:

| gRPC code | HTTP | Dipakai saat |
| --- | --- | --- |
| `InvalidArgument` | 400 | move bukan rock/paper/scissors, move dilarang; pesan event rusak |
| `Unauthenticated` | 401 | token tidak ada |
| `PermissionDenied` | 403 | bukan pemain di meja ini |
| `NotFound` | 404 | meja/session tidak ada |
| `Aborted` | 409 | konflik versi terus-menerus |
| `FailedPrecondition` | 400 | aksi di fase/hand yang salah, saldo kurang |
| `Unavailable` | 503 | AGS/database gangguan sementara; Async Messaging mengirim ulang |

## 20. Test di Go

- File test berakhiran `_test.go` dan dijalankan `go test ./...`.
- Function test bernama `TestXxx(t *testing.T)`.
- `t.Fatal(...)` / `t.Fatalf(...)` menggagalkan test dan berhenti. `t.Run(name, func(t *testing.T){...})` membuat sub-test.
- `t.Helper()` menandai function bantu, supaya laporan gagal menunjuk baris pemanggil.
- Tidak ada library assertion; perbandingan ditulis dengan `if`.

Di repo ini, ketiga app diuji sekaligus dengan `pnpm extend:test` (lihat bab 04).

---

Lanjut ke [01 · rps-house-rules](01-rps-house-rules.md).
