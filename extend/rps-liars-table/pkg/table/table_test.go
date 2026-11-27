package table

import (
	"encoding/json"
	"errors"
	"math/rand/v2"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// The parity vectors live in the TypeScript package so both referees read one file. Docker builds only see this
// app's directory, so the test skips there; run `go test ./...` from the repo checkout to include it.
const vectorPath = "../../../../packages/shared/test-vectors/liars-table.json"

type vectorFile struct {
	Cases []struct {
		Name   string      `json:"name"`
		Rule   Rule        `json:"rule"`
		Chips  [2]int      `json:"chips"`
		Seats  [2]SeatHand `json:"seats"`
		Expect struct {
			Winner *int    `json:"winner"`
			Lied   [2]bool `json:"lied"`
			Chips  [2]int  `json:"chips"`
		} `json:"expect"`
	} `json:"cases"`
}

func TestPlayHandParityVectors(t *testing.T) {
	raw, err := os.ReadFile(filepath.FromSlash(vectorPath))
	if errors.Is(err, os.ErrNotExist) {
		t.Skip("parity vectors not present outside the repo checkout")
	}
	if err != nil {
		t.Fatal(err)
	}
	var file vectorFile
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatal(err)
	}
	if len(file.Cases) == 0 {
		t.Fatal("no vectors")
	}
	for _, c := range file.Cases {
		t.Run(c.Name, func(t *testing.T) {
			got := PlayHand(c.Chips, c.Seats, c.Rule)
			want := -1
			if c.Expect.Winner != nil {
				want = *c.Expect.Winner
			}
			if got.Winner != want || got.Lied != c.Expect.Lied || got.Chips != c.Expect.Chips {
				t.Fatalf("got %+v, want winner %d lied %v chips %v", got, want, c.Expect.Lied, c.Expect.Chips)
			}
			if got.Chips[0]+got.Chips[1] != c.Chips[0]+c.Chips[1] {
				t.Fatalf("chips not conserved: %v -> %v", c.Chips, got.Chips)
			}
		})
	}
}

var t0 = time.Date(2026, 11, 27, 10, 0, 0, 0, time.UTC)

func rng() *rand.Rand { return rand.New(rand.NewPCG(1, 2)) }

func seatedTable(rule Rule) *Table {
	tb := New("s1", "ns", [2]string{"userB", "userA"}, rule, Paper, t0)
	tb.MarkSeated(0, t0)
	tb.MarkSeated(1, t0)
	return tb
}

func playHand(t *testing.T, tb *Table, moves [2][2]Move, calls [2]bool, at time.Time) {
	t.Helper()
	hand := tb.Hand
	for i := 0; i < 2; i++ {
		if err := tb.Declare(tb.Seats[i].UserID, hand, string(moves[i][0]), at); err != nil {
			t.Fatalf("declare seat %d: %v", i, err)
		}
	}
	for i := 0; i < 2; i++ {
		if err := tb.Lock(tb.Seats[i].UserID, hand, string(moves[i][1]), at); err != nil {
			t.Fatalf("lock seat %d: %v", i, err)
		}
	}
	for i := 0; i < 2; i++ {
		if err := tb.Call(tb.Seats[i].UserID, hand, calls[i], at); err != nil {
			t.Fatalf("call seat %d: %v", i, err)
		}
	}
}

func TestNewSortsSeatsAndIgnoresBannedMoveUnlessRuleSaysSo(t *testing.T) {
	tb := New("s1", "ns", [2]string{"userB", "userA"}, RuleNone, Paper, t0)
	if tb.Seats[0].UserID != "userA" || tb.Seats[1].UserID != "userB" {
		t.Fatalf("seats not sorted: %+v", tb.Seats)
	}
	if tb.BannedMove != "" {
		t.Fatalf("banned move kept without BANNED_MOVE: %q", tb.BannedMove)
	}
}

func TestBothSeatedStartsHandOne(t *testing.T) {
	tb := New("s1", "ns", [2]string{"a", "b"}, RuleNone, "", t0)
	tb.MarkSeated(0, t0)
	if tb.Status != StatusWaiting {
		t.Fatalf("one seat should wait, got %s", tb.Status)
	}
	tb.MarkSeated(1, t0.Add(5*time.Second))
	if tb.Status != StatusActive || tb.Hand != 1 || tb.Phase != PhaseDeclare {
		t.Fatalf("not started: %s hand %d %s", tb.Status, tb.Hand, tb.Phase)
	}
	if !tb.Deadline.Equal(t0.Add(5*time.Second + PhaseTimeout)) {
		t.Fatalf("deadline %v", tb.Deadline)
	}
	if tb.Seats[0].Chips != StartChips || tb.Seats[1].BuyIn != BuyInDone {
		t.Fatalf("seat state %+v", tb.Seats)
	}
}

func TestFiveHandsFinishWithOutbox(t *testing.T) {
	tb := seatedTable(RuleNone)
	// Seat 0 wins hands 1-2 with rock over scissors, then three draws.
	for h := 0; h < 5; h++ {
		moves := [2][2]Move{{Rock, Rock}, {Rock, Rock}}
		if h < 2 {
			moves = [2][2]Move{{Rock, Rock}, {Scissors, Scissors}}
		}
		playHand(t, tb, moves, [2]bool{false, false}, t0)
	}
	if tb.Status != StatusFinished || tb.Phase != PhaseDone || len(tb.Hands) != 5 {
		t.Fatalf("not finished: %s %s hands %d", tb.Status, tb.Phase, len(tb.Hands))
	}
	if tb.Seats[0].Chips != 28 || tb.Seats[1].Chips != 12 {
		t.Fatalf("chips %d/%d", tb.Seats[0].Chips, tb.Seats[1].Chips)
	}
	if tb.Outbox == nil || tb.Outbox.Type != "TABLE_FINISHED" || tb.Outbox.State != OutboxPending {
		t.Fatalf("outbox %+v", tb.Outbox)
	}
	if tb.Outcome(0) != "win" || tb.Outcome(1) != "lose" {
		t.Fatalf("outcomes %s/%s", tb.Outcome(0), tb.Outcome(1))
	}
}

func TestBustEndsTableEarly(t *testing.T) {
	tb := seatedTable(RuleDoubleStakes)
	// Seat 1 lies and is caught every hand: loses 8 (stake) + 4 (call) = 12 per hand. 20 -> 8 -> 0.
	for i := 0; i < 2; i++ {
		playHand(t, tb, [2][2]Move{{Rock, Rock}, {Paper, Scissors}}, [2]bool{true, false}, t0)
	}
	if tb.Status != StatusFinished || len(tb.Hands) != 2 || tb.Seats[1].Chips != 0 || tb.Seats[0].Chips != 40 {
		t.Fatalf("bust not applied: %s hands %d chips %+v", tb.Status, len(tb.Hands), tb.Seats)
	}
}

func TestActionValidation(t *testing.T) {
	tb := seatedTable(RuleBannedMove)
	a := tb.Seats[0].UserID
	cases := []struct {
		name string
		err  error
		run  func() error
	}{
		{"stranger", ErrNotAtTable, func() error { return tb.Declare("intruder", 1, "rock", t0) }},
		{"wrong hand", ErrWrongHand, func() error { return tb.Declare(a, 2, "rock", t0) }},
		{"wrong phase", ErrWrongPhase, func() error { return tb.Lock(a, 1, "rock", t0) }},
		{"bad move", ErrBadMove, func() error { return tb.Declare(a, 1, "lizard", t0) }},
		{"banned move", ErrBannedMove, func() error { return tb.Declare(a, 1, "paper", t0) }},
	}
	for _, c := range cases {
		if err := c.run(); !errors.Is(err, c.err) {
			t.Fatalf("%s: got %v want %v", c.name, err, c.err)
		}
	}
	if err := tb.Declare(a, 1, "rock", t0); err != nil {
		t.Fatal(err)
	}
	if err := tb.Declare(a, 1, "scissors", t0); !errors.Is(err, ErrAlreadyActed) {
		t.Fatalf("second declare: %v", err)
	}
}

func TestTimeoutsFillSilentSeats(t *testing.T) {
	tb := seatedTable(RuleBannedMove) // paper banned
	a := tb.Seats[0].UserID
	if err := tb.Declare(a, 1, "rock", t0); err != nil {
		t.Fatal(err)
	}
	// Nobody else acts. After three phase timeouts the hand resolves on its own.
	if !tb.Advance(t0.Add(3*PhaseTimeout), rng()) {
		t.Fatal("advance reported no change")
	}
	if len(tb.Hands) != 1 {
		t.Fatalf("hand not resolved: %d", len(tb.Hands))
	}
	h := tb.Hands[0]
	if h.Seats[0].Locked != Rock || h.Seats[0].Called || h.Seats[1].Called {
		t.Fatalf("auto actions wrong: %+v", h.Seats)
	}
	if h.Seats[1].Declared == Paper || h.Seats[1].Locked != h.Seats[1].Declared {
		t.Fatalf("silent seat must declare an allowed move and tell the truth: %+v", h.Seats[1])
	}
	if tb.Hand != 2 || tb.Phase != PhaseDeclare || !tb.Deadline.Equal(t0.Add(4*PhaseTimeout)) {
		t.Fatalf("next hand state: %d %s %v", tb.Hand, tb.Phase, tb.Deadline)
	}
}

func TestAbandonedTableFinishesThroughTimeouts(t *testing.T) {
	tb := seatedTable(RuleNone)
	tb.Advance(t0.Add(Hands*3*PhaseTimeout+time.Second), rng())
	if tb.Status != StatusFinished || len(tb.Hands) != Hands || tb.Outbox == nil {
		t.Fatalf("abandoned table did not finish: %s hands %d", tb.Status, len(tb.Hands))
	}
}

func TestSecondPlayerNeverSitsCancels(t *testing.T) {
	tb := New("s1", "ns", [2]string{"a", "b"}, RuleNone, "", t0)
	tb.MarkSeated(0, t0)
	if tb.Advance(t0.Add(SitTimeout-time.Second), rng()) {
		t.Fatal("cancelled too early")
	}
	if !tb.Advance(t0.Add(SitTimeout), rng()) || tb.Status != StatusCancelled {
		t.Fatalf("not cancelled: %s", tb.Status)
	}
	if tb.Outbox == nil || tb.Outbox.Type != "TABLE_CANCELLED" {
		t.Fatalf("outbox %+v", tb.Outbox)
	}
}

func TestParseRuleDefaultsToNone(t *testing.T) {
	for _, v := range []any{nil, "", "CHAOS", 3} {
		if ParseRule(v) != RuleNone {
			t.Fatalf("%v should be NONE", v)
		}
	}
	if ParseRule("INVERSION") != RuleInversion {
		t.Fatal("INVERSION not parsed")
	}
}
