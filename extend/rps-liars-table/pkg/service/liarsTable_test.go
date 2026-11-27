package service

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"sync"
	"testing"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"rps-liars-table/pkg/agsapi"
	"rps-liars-table/pkg/common"
	pb "rps-liars-table/pkg/pb"
	"rps-liars-table/pkg/store"
	"rps-liars-table/pkg/table"
)

type fakeSessions struct{ s *agsapi.Session }

func (f *fakeSessions) Get(context.Context, string) (*agsapi.Session, error) { return f.s, nil }

type fakeWallet struct {
	mu       sync.Mutex
	balance  map[string]int
	debits   map[string]int // user -> number of debits
	recorded map[string]bool
}

func (w *fakeWallet) Debit(_ context.Context, userID string, amount int, meta map[string]string) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.balance[userID] < amount {
		return agsapi.ErrInsufficient
	}
	w.balance[userID] -= amount
	w.debits[userID]++
	w.recorded[userID+"|"+meta["tableId"]] = true
	return nil
}

func (w *fakeWallet) HasTransaction(_ context.Context, userID, action string, meta map[string]string) (bool, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return action == "DEBIT" && w.recorded[userID+"|"+meta["tableId"]], nil
}

type nopNotifier struct{}

func (nopNotifier) Notify(context.Context, string, string, string) error { return nil }

type fakePublisher struct {
	mu   sync.Mutex
	msgs []TableEvent
}

func (p *fakePublisher) Publish(_ context.Context, _ string, body string) error {
	var ev TableEvent
	if err := json.Unmarshal([]byte(body), &ev); err != nil {
		return err
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	p.msgs = append(p.msgs, ev)
	return nil
}

type harness struct {
	srv    *Server
	wallet *fakeWallet
	pub    *fakePublisher
	now    time.Time
}

func newHarness(rule string) *harness {
	h := &harness{
		wallet: &fakeWallet{balance: map[string]int{"alice": 50, "bob": 50}, debits: map[string]int{}, recorded: map[string]bool{}},
		pub:    &fakePublisher{},
		now:    time.Date(2026, 11, 27, 10, 0, 0, 0, time.UTC),
	}
	h.srv = &Server{
		Config: Config{Namespace: "ns", Template: "rps-table", EventsTopic: "rps-table-events", UpdateTopic: "rps_table_update"},
		Store:  store.NewMemory(),
		Sessions: &fakeSessions{s: &agsapi.Session{
			Template:   "rps-table",
			Members:    []agsapi.Member{{UserID: "alice", Status: "JOINED"}, {UserID: "bob", Status: "CONNECTED"}},
			Attributes: map[string]any{"house_rule": rule, "banned_move": "paper"},
		}},
		Wallet:    h.wallet,
		Notifier:  nopNotifier{},
		Publisher: h.pub,
		Log:       slog.New(slog.NewTextHandler(io.Discard, nil)),
		Now:       func() time.Time { return h.now },
	}
	return h
}

func as(user string) context.Context { return common.WithUserID(context.Background(), user) }

func code(err error) codes.Code { return status.Code(err) }

func TestSitDebitsOnceAndStartsTheTable(t *testing.T) {
	h := newHarness("NONE")
	if _, err := h.srv.Sit(as("alice"), &pb.SitRequest{SessionId: "s1"}); err != nil {
		t.Fatal(err)
	}
	if _, err := h.srv.Sit(as("alice"), &pb.SitRequest{SessionId: "s1"}); err != nil {
		t.Fatal("second sit should be a no-op:", err)
	}
	v, err := h.srv.Sit(as("bob"), &pb.SitRequest{SessionId: "s1"})
	if err != nil {
		t.Fatal(err)
	}
	if v.Status != "ACTIVE" || v.Hand != 1 || v.Phase != "DECLARE" {
		t.Fatalf("table not started: %s %d %s", v.Status, v.Hand, v.Phase)
	}
	if h.wallet.debits["alice"] != 1 || h.wallet.debits["bob"] != 1 || h.wallet.balance["alice"] != 30 {
		t.Fatalf("debits %v balance %v", h.wallet.debits, h.wallet.balance)
	}
}

func TestPendingBuyInIsNotDebitedTwice(t *testing.T) {
	h := newHarness("NONE")
	// Simulate a crash after the debit and before the seat was recorded.
	if err := h.srv.openTable(context.Background(), "s1", "alice"); err != nil {
		t.Fatal(err)
	}
	tb, _ := h.srv.Store.Get(context.Background(), "s1")
	tb.Seats[tb.SeatOf("alice")].BuyIn = table.BuyInPending
	if err := h.srv.Store.Replace(context.Background(), tb, tb.Version); err != nil {
		t.Fatal(err)
	}
	_ = h.wallet.Debit(context.Background(), "alice", table.BuyIn, buyInMeta("s1"))

	if _, err := h.srv.Sit(as("alice"), &pb.SitRequest{SessionId: "s1"}); err != nil {
		t.Fatal(err)
	}
	if h.wallet.debits["alice"] != 1 {
		t.Fatalf("debited %d times", h.wallet.debits["alice"])
	}
}

func TestInsufficientBalanceIsRefusedAndReleasesTheSeat(t *testing.T) {
	h := newHarness("NONE")
	h.wallet.balance["alice"] = 5
	_, err := h.srv.Sit(as("alice"), &pb.SitRequest{SessionId: "s1"})
	if code(err) != codes.FailedPrecondition {
		t.Fatalf("want FailedPrecondition, got %v", err)
	}
	tb, _ := h.srv.Store.Get(context.Background(), "s1")
	if st := tb.Seats[tb.SeatOf("alice")].BuyIn; st != table.BuyInNone {
		t.Fatalf("seat left in state %q", st)
	}
}

func TestStrangersAndMissingTokensAreRefused(t *testing.T) {
	h := newHarness("NONE")
	if _, err := h.srv.Sit(as("mallory"), &pb.SitRequest{SessionId: "s1"}); code(err) != codes.PermissionDenied {
		t.Fatalf("stranger: %v", err)
	}
	if _, err := h.srv.Sit(context.Background(), &pb.SitRequest{SessionId: "s1"}); code(err) != codes.Unauthenticated {
		t.Fatalf("no token: %v", err)
	}
}

func seatBoth(t *testing.T, h *harness) {
	t.Helper()
	for _, u := range []string{"alice", "bob"} {
		if _, err := h.srv.Sit(as(u), &pb.SitRequest{SessionId: "s1"}); err != nil {
			t.Fatal(err)
		}
	}
}

func TestOpponentSecretsStayHidden(t *testing.T) {
	h := newHarness("NONE")
	seatBoth(t, h)
	v, _ := h.srv.Declare(as("alice"), &pb.MoveRequest{SessionId: "s1", Hand: 1, Move: "rock"})
	bobView, _ := h.srv.GetTable(as("bob"), &pb.GetTableRequest{SessionId: "s1"})
	alice := v.YourSeat
	if bobView.Seats[alice].Declared != "" || !bobView.Seats[alice].HasDeclared {
		t.Fatalf("declaration leaked before both declared: %+v", bobView.Seats[alice])
	}
	_, _ = h.srv.Declare(as("bob"), &pb.MoveRequest{SessionId: "s1", Hand: 1, Move: "paper"})
	_, _ = h.srv.Lock(as("alice"), &pb.MoveRequest{SessionId: "s1", Hand: 1, Move: "scissors"})
	bobView, _ = h.srv.GetTable(as("bob"), &pb.GetTableRequest{SessionId: "s1"})
	if bobView.Seats[alice].Declared != "rock" {
		t.Fatalf("declarations should open together: %+v", bobView.Seats[alice])
	}
	if bobView.Seats[alice].LockedMove != "" || !bobView.Seats[alice].Locked {
		t.Fatalf("lock leaked: %+v", bobView.Seats[alice])
	}
	aliceView, _ := h.srv.GetTable(as("alice"), &pb.GetTableRequest{SessionId: "s1"})
	if aliceView.Seats[alice].LockedMove != "scissors" {
		t.Fatalf("own lock missing: %+v", aliceView.Seats[alice])
	}
}

func TestFullTablePublishesOneFinishedEvent(t *testing.T) {
	h := newHarness("NONE")
	seatBoth(t, h)
	for hand := int32(1); hand <= table.Hands; hand++ {
		for _, u := range []string{"alice", "bob"} {
			if _, err := h.srv.Declare(as(u), &pb.MoveRequest{SessionId: "s1", Hand: hand, Move: "rock"}); err != nil {
				t.Fatal(err)
			}
		}
		if _, err := h.srv.Lock(as("alice"), &pb.MoveRequest{SessionId: "s1", Hand: hand, Move: "paper"}); err != nil {
			t.Fatal(err)
		}
		if _, err := h.srv.Lock(as("bob"), &pb.MoveRequest{SessionId: "s1", Hand: hand, Move: "rock"}); err != nil {
			t.Fatal(err)
		}
		for _, u := range []string{"alice", "bob"} {
			if _, err := h.srv.Call(as(u), &pb.CallRequest{SessionId: "s1", Hand: hand, Call: false}); err != nil {
				t.Fatal(err)
			}
		}
	}
	h.srv.Sweep(context.Background()) // must not publish again
	if len(h.pub.msgs) != 1 || h.pub.msgs[0].Type != "TABLE_FINISHED" {
		t.Fatalf("messages %+v", h.pub.msgs)
	}
	ev := h.pub.msgs[0]
	chips := map[string]EventSeat{}
	for _, s := range ev.Seats {
		chips[s.UserID] = s
	}
	// Alice locks paper over rock every hand: +4 each hand until Bob is out after hand 5 (20 -> 0).
	if chips["alice"].FinalChips != 40 || chips["bob"].FinalChips != 0 || chips["alice"].Outcome != "win" {
		t.Fatalf("event seats %+v", ev.Seats)
	}
	tb, _ := h.srv.Store.Get(context.Background(), "s1")
	if tb.Outbox.State != table.OutboxSent {
		t.Fatalf("outbox not marked sent: %+v", tb.Outbox)
	}
}

func TestBannedMoveFromHouseRuleIsEnforced(t *testing.T) {
	h := newHarness("BANNED_MOVE")
	seatBoth(t, h)
	_, err := h.srv.Declare(as("alice"), &pb.MoveRequest{SessionId: "s1", Hand: 1, Move: "paper"})
	if code(err) != codes.InvalidArgument {
		t.Fatalf("banned move accepted: %v", err)
	}
}

func TestSweeperCancelsWhenSecondPlayerNeverSits(t *testing.T) {
	h := newHarness("NONE")
	if _, err := h.srv.Sit(as("alice"), &pb.SitRequest{SessionId: "s1"}); err != nil {
		t.Fatal(err)
	}
	h.now = h.now.Add(table.SitTimeout + time.Second)
	h.srv.Sweep(context.Background())
	if len(h.pub.msgs) != 1 || h.pub.msgs[0].Type != "TABLE_CANCELLED" {
		t.Fatalf("messages %+v", h.pub.msgs)
	}
	for _, s := range h.pub.msgs[0].Seats {
		if s.UserID == "alice" && s.BuyInState != "done" {
			t.Fatalf("alice's buy-in should be refundable: %+v", s)
		}
	}
}

func TestGetTableDoesNotSaveWhenNothingChanged(t *testing.T) {
	h := newHarness("NONE")
	seatBoth(t, h)
	before, _ := h.srv.Store.Get(context.Background(), "s1")
	if _, err := h.srv.GetTable(as("alice"), &pb.GetTableRequest{SessionId: "s1"}); err != nil {
		t.Fatal(err)
	}
	after, _ := h.srv.Store.Get(context.Background(), "s1")
	if after.Version != before.Version {
		t.Fatalf("GetTable saved: %d -> %d", before.Version, after.Version)
	}
}

func TestGetTableBeforeAnySitIsWaitingAndUnsaved(t *testing.T) {
	h := newHarness("BANNED_MOVE")
	v, err := h.srv.GetTable(as("bob"), &pb.GetTableRequest{SessionId: "s1"})
	if err != nil {
		t.Fatal("a member reading a new match should get the WAITING table:", err)
	}
	if v.Status != "WAITING" || v.YourSeat != 1 || v.BannedMove != "paper" || len(v.Seats) != 2 || v.Seats[0].Seated || v.PhaseDeadlineMs != 0 {
		t.Fatalf("unexpected waiting view: %+v", v)
	}
	if _, err := h.srv.Store.Get(context.Background(), "s1"); err != store.ErrNotFound {
		t.Fatalf("GetTable must not store a table: %v", err)
	}
	if _, err := h.srv.GetTable(as("mallory"), &pb.GetTableRequest{SessionId: "s1"}); code(err) != codes.PermissionDenied {
		t.Fatalf("non-member should be denied, got %v", err)
	}
}

func TestGetTableWithOnePlayerLeftIsNotFound(t *testing.T) {
	h := newHarness("NONE")
	h.srv.Sessions.(*fakeSessions).s.Members[1].Status = "LEFT"
	if _, err := h.srv.GetTable(as("alice"), &pb.GetTableRequest{SessionId: "s1"}); code(err) != codes.NotFound {
		t.Fatalf("want NotFound, got %v", err)
	}
}
