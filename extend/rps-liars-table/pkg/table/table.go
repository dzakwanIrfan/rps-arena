// Package table is the Liar's Table referee (RPS Arena ADR 009): the rules of one hand and the state machine of a
// whole table. It has no I/O; the service loads a Table, calls these methods, and saves it with a version check.
// The hand rules mirror packages/shared/src/liars.ts and are tested against the same vectors.
package table

import (
	"errors"
	"math/rand/v2"
	"sort"
	"time"
)

type Move string

const (
	Rock     Move = "rock"
	Paper    Move = "paper"
	Scissors Move = "scissors"
)

var Moves = []Move{Rock, Paper, Scissors}

// beats[m] is the move m defeats.
var beats = map[Move]Move{Rock: Scissors, Paper: Rock, Scissors: Paper}

func ParseMove(s string) (Move, bool) {
	m := Move(s)
	_, ok := beats[m]
	return m, ok
}

type Rule string

const (
	RuleNone         Rule = "NONE"
	RuleInversion    Rule = "INVERSION"
	RuleDoubleStakes Rule = "DOUBLE_STAKES"
	RuleBannedMove   Rule = "BANNED_MOVE"
)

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

const (
	BuyIn        = 20
	StartChips   = 20
	Hands        = 5
	Stake        = 4
	CallPenalty  = 4
	PhaseTimeout = 30 * time.Second
	SitTimeout   = 60 * time.Second
)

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

type Status string

const (
	StatusWaiting   Status = "WAITING"
	StatusActive    Status = "ACTIVE"
	StatusFinished  Status = "FINISHED"
	StatusCancelled Status = "CANCELLED"
)

type Phase string

const (
	PhaseDeclare Phase = "DECLARE"
	PhaseLock    Phase = "LOCK"
	PhaseCall    Phase = "CALL"
	PhaseDone    Phase = "DONE"
)

// BuyInState tracks the wallet debit of a seat. "pending" means the debit may or may not have happened (the process
// stopped between asking AGS and recording the answer); the wallet's transaction list settles it.
type BuyInState string

const (
	BuyInNone    BuyInState = ""
	BuyInPending BuyInState = "pending"
	BuyInDone    BuyInState = "done"
)

type Seat struct {
	UserID string     `bson:"userId"`
	Seated bool       `bson:"seated"`
	BuyIn  BuyInState `bson:"buyIn"`
	Chips  int        `bson:"chips"`
}

// Pending holds one seat's actions in the hand being played. Hidden fields never leave the service unredacted.
type Pending struct {
	Declared Move  `bson:"declared"`
	Locked   Move  `bson:"locked"`
	Called   *bool `bson:"called"`
}

type HandRecord struct {
	Number     int         `bson:"number"`
	Seats      [2]SeatHand `bson:"seats"`
	Lied       [2]bool     `bson:"lied"`
	Winner     int         `bson:"winner"`
	ChipsAfter [2]int      `bson:"chipsAfter"`
}

type OutboxState string

const (
	OutboxPending OutboxState = "pending"
	OutboxSent    OutboxState = "sent"
)

// Outbox is the TABLE_FINISHED or TABLE_CANCELLED message waiting to be published to rps-table-events.
type Outbox struct {
	Type  string      `bson:"type"`
	State OutboxState `bson:"state"`
}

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

var (
	ErrNotAtTable   = errors.New("you are not a player at this table")
	ErrNotActive    = errors.New("the table is not in play")
	ErrWrongHand    = errors.New("that hand is not the current hand")
	ErrWrongPhase   = errors.New("that action does not belong to the current phase")
	ErrAlreadyActed = errors.New("you already acted in this phase")
	ErrBadMove      = errors.New("move must be rock, paper or scissors")
	ErrBannedMove   = errors.New("that move is banned at this table")
)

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

// SeatOf returns the seat index of a user, or -1.
func (t *Table) SeatOf(userID string) int {
	for i, s := range t.Seats {
		if s.UserID == userID {
			return i
		}
	}
	return -1
}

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

func (t *Table) allowed(m Move) bool { return t.BannedMove == "" || m != t.BannedMove }

func (t *Table) randomAllowed(rng *rand.Rand) Move {
	options := make([]Move, 0, len(Moves))
	for _, m := range Moves {
		if t.allowed(m) {
			options = append(options, m)
		}
	}
	return options[rng.IntN(len(options))]
}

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

func (t *Table) Lock(userID string, hand int, move string, now time.Time) error {
	seat, err := t.check(userID, hand, PhaseLock)
	if err != nil {
		return err
	}
	if t.Current[seat].Locked != "" {
		return ErrAlreadyActed
	}
	m, err := t.checkMove(move)
	if err != nil {
		return err
	}
	t.Current[seat].Locked = m
	t.stepIfComplete(now)
	return nil
}

func (t *Table) Call(userID string, hand int, call bool, now time.Time) error {
	seat, err := t.check(userID, hand, PhaseCall)
	if err != nil {
		return err
	}
	if t.Current[seat].Called != nil {
		return ErrAlreadyActed
	}
	t.Current[seat].Called = &call
	t.stepIfComplete(now)
	return nil
}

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

// Outcome of a finished table for one seat: more chips wins.
func (t *Table) Outcome(seat int) string {
	if t.Status != StatusFinished {
		return ""
	}
	mine, theirs := t.Seats[seat].Chips, t.Seats[1-seat].Chips
	switch {
	case mine > theirs:
		return "win"
	case mine < theirs:
		return "lose"
	}
	return "draw"
}
