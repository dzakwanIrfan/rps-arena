package service

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"sync"
	"testing"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"rps-table-treasurer/pkg/agsapi"
	"rps-table-treasurer/pkg/ledger"
	pb "rps-table-treasurer/pkg/pb/async_messaging"
)

type tx struct {
	user, action, kind, table string
	amount                    int
}

type fakeAGS struct {
	mu         sync.Mutex
	txs        []tx
	stats      map[string]float64 // user|stat -> total
	history    map[string][]map[string]any
	failCredit int // fail this many credits before succeeding
	notified   []string
}

func newFake() *fakeAGS {
	return &fakeAGS{stats: map[string]float64{}, history: map[string][]map[string]any{}}
}

func (f *fakeAGS) Credit(_ context.Context, userID string, amount int, _, _ string, meta map[string]string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.failCredit > 0 {
		f.failCredit--
		return errors.New("platform unavailable")
	}
	f.txs = append(f.txs, tx{userID, "CREDIT", meta["kind"], meta["tableId"], amount})
	return nil
}

func (f *fakeAGS) HasTransaction(_ context.Context, userID, action string, meta map[string]string) (bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, t := range f.txs {
		if t.user == userID && t.action == action && t.kind == meta["kind"] && t.table == meta["tableId"] {
			return true, nil
		}
	}
	return false, nil
}

func (f *fakeAGS) Increment(_ context.Context, incs []agsapi.StatInc) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, i := range incs {
		f.stats[i.UserID+"|"+i.StatCode] += i.Inc
	}
	return nil
}

func (f *fakeAGS) Get(_ context.Context, userID string) ([]map[string]any, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.history[userID], nil
}

func (f *fakeAGS) Put(_ context.Context, userID string, matches []map[string]any) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.history[userID] = matches
	return nil
}

func (f *fakeAGS) Notify(_ context.Context, userID, topic, _ string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.notified = append(f.notified, userID+"|"+topic)
	return nil
}

func (f *fakeAGS) credits(user, kind string) (n, total int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, t := range f.txs {
		if t.user == user && t.action == "CREDIT" && t.kind == kind {
			n++
			total += t.amount
		}
	}
	return
}

func newTreasurer(f *fakeAGS, l ledger.Ledger) *Treasurer {
	return &Treasurer{
		Config: Config{Namespace: "ns", Topic: "rps-table-events", SettledTopic: "rps_table_settled", WinsStat: "rps-wins", MatchesStat: "rps-matches"},
		Ledger: l, Wallet: f, Stats: f, History: f, Notifier: f,
		Log: slog.New(slog.NewTextHandler(io.Discard, nil)),
	}
}

func message(t *testing.T, ev TableEvent) *pb.ReceivedMessage {
	t.Helper()
	b, err := json.Marshal(ev)
	if err != nil {
		t.Fatal(err)
	}
	return &pb.ReceivedMessage{Topic: "rps-table-events", Body: string(b)}
}

func finished() TableEvent {
	return TableEvent{Type: "TABLE_FINISHED", TableID: "s1", Namespace: "ns", HouseRule: "NONE", FinishedAt: "2026-11-27T10:00:00Z", Hands: 5,
		Seats: []EventSeat{
			{UserID: "alice", BuyIn: 20, BuyInState: "done", FinalChips: 28, Outcome: "win"},
			{UserID: "bob", BuyIn: 20, BuyInState: "done", FinalChips: 12, Outcome: "lose"},
		}}
}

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

func TestPendingLedgerEntryIsCheckedAgainstTheWallet(t *testing.T) {
	f := newFake()
	l := ledger.NewMemory()
	tr := newTreasurer(f, l)
	// A previous delivery claimed and paid alice, then stopped before marking the ledger done.
	_, _ = l.Claim(context.Background(), ledger.Key("s1", "alice", "payout"))
	_ = f.Credit(context.Background(), "alice", 28, "REWARD", "", map[string]string{"tableId": "s1", "kind": "payout"})

	if _, err := tr.OnMessage(context.Background(), message(t, finished())); err != nil {
		t.Fatal(err)
	}
	if n, _ := f.credits("alice", "payout"); n != 1 {
		t.Fatalf("alice paid %d times", n)
	}
	if l.State(ledger.Key("s1", "alice", "payout")) != ledger.Done {
		t.Fatal("pending entry not settled")
	}
}

func TestTransientFailureIsRetriedWithoutDoublePay(t *testing.T) {
	f := newFake()
	f.failCredit = 1
	tr := newTreasurer(f, ledger.NewMemory())
	_, err := tr.OnMessage(context.Background(), message(t, finished()))
	if status.Code(err) != codes.Unavailable {
		t.Fatalf("want Unavailable so the batch is redelivered, got %v", err)
	}
	if _, err := tr.OnMessage(context.Background(), message(t, finished())); err != nil {
		t.Fatal(err)
	}
	if n, _ := f.credits("alice", "payout"); n != 1 {
		t.Fatalf("alice paid %d times", n)
	}
}

func TestCancelledTableRefundsOnlyRealBuyIns(t *testing.T) {
	f := newFake()
	tr := newTreasurer(f, ledger.NewMemory())
	// carol's debit happened but the referee recorded it only as pending; dave never paid.
	f.txs = append(f.txs, tx{user: "carol", action: "DEBIT", kind: "buyin", table: "s2", amount: 20})
	ev := TableEvent{Type: "TABLE_CANCELLED", TableID: "s2", Namespace: "ns", Seats: []EventSeat{
		{UserID: "carol", BuyIn: 20, BuyInState: "pending"},
		{UserID: "dave", BuyIn: 20, BuyInState: "pending"},
	}}
	for i := 0; i < 2; i++ {
		if _, err := tr.OnMessage(context.Background(), message(t, ev)); err != nil {
			t.Fatal(err)
		}
	}
	if n, total := f.credits("carol", "refund"); n != 1 || total != 20 {
		t.Fatalf("carol refunded %d times, %d RPSC", n, total)
	}
	if n, _ := f.credits("dave", "refund"); n != 0 {
		t.Fatalf("dave refunded %d times without paying", n)
	}
	if len(f.history["carol"]) != 0 || len(f.stats) != 0 {
		t.Fatal("a cancelled table must not count as a match")
	}
}

func TestBrokenAndForeignMessages(t *testing.T) {
	f := newFake()
	tr := newTreasurer(f, ledger.NewMemory())
	_, err := tr.OnMessage(context.Background(), &pb.ReceivedMessage{Topic: "rps-table-events", Body: "{not json"})
	if status.Code(err) != codes.InvalidArgument {
		t.Fatalf("broken JSON: %v", err)
	}
	bad := finished()
	bad.Seats = bad.Seats[:1]
	if _, err := tr.OnMessage(context.Background(), message(t, bad)); status.Code(err) != codes.InvalidArgument {
		t.Fatalf("one seat: %v", err)
	}
	other := finished()
	other.Namespace = "elsewhere"
	if _, err := tr.OnMessage(context.Background(), message(t, other)); err != nil {
		t.Fatalf("foreign namespace should be dropped quietly: %v", err)
	}
	if _, err := tr.OnMessage(context.Background(), &pb.ReceivedMessage{Topic: "another-topic", Body: "{}"}); err != nil {
		t.Fatalf("other topic: %v", err)
	}
	if len(f.txs) != 0 {
		t.Fatalf("money moved: %v", f.txs)
	}
}
