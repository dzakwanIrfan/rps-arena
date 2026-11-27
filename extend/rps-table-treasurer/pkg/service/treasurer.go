// Package service settles Liar's Table results (RPS Arena ADR 009). rps-liars-table publishes TABLE_FINISHED and
// TABLE_CANCELLED to the Async Messaging topic rps-table-events; this handler pays chips back as RPSC, records the
// match in stats and rps-history, refunds cancelled buy-ins, and tells both players through Lobby.
//
// Delivery is at least once, so every step is idempotent: wallet credits through the ledger, stats through the
// rps-history entry for the table. Transient AGS failures answer Unavailable (the batch is redelivered); a message
// that can never be processed answers InvalidArgument (Async Messaging drops it).
package service

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/emptypb"

	"rps-table-treasurer/pkg/agsapi"
	"rps-table-treasurer/pkg/ledger"
	pb "rps-table-treasurer/pkg/pb/async_messaging"
)

const historyLimit = 20 // same cap as the backend's rps-history writer

// TableEvent is the rps-table-events contract; it mirrors rps-liars-table/pkg/service.TableEvent.
type TableEvent struct {
	Type       string      `json:"type"`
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
	BuyInState string `json:"buyInState"`
	FinalChips int    `json:"finalChips"`
	Outcome    string `json:"outcome"`
}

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

func (t *Treasurer) notify(ctx context.Context, ev TableEvent) {
	payload, _ := json.Marshal(map[string]string{"sessionId": ev.TableID, "type": ev.Type})
	for _, s := range ev.Seats {
		if err := t.Notifier.Notify(ctx, s.UserID, t.Config.SettledTopic, string(payload)); err != nil {
			// Best effort: the money is already settled; the client also re-reads its wallet on its own.
			t.Log.Warn("lobby notify failed", "table", ev.TableID, "error", err)
		}
	}
}
