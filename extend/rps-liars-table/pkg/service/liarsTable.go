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

func newRand() *rand.Rand { return rand.New(rand.NewPCG(rand.Uint64(), rand.Uint64())) }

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

func activeMembers(sess *agsapi.Session) []agsapi.Member {
	var out []agsapi.Member
	for _, m := range sess.Members {
		if m.Status == statusJoined || m.Status == statusConnected {
			out = append(out, m)
		}
	}
	return out
}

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

func buyInMeta(tableID string) map[string]string {
	return map[string]string{"tableId": tableID, "kind": "buyin"}
}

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

func (s *Server) Lock(ctx context.Context, req *pb.MoveRequest) (*pb.TableView, error) {
	return s.act(ctx, req.SessionId, func(t *table.Table, userID string) error {
		return t.Lock(userID, int(req.Hand), req.Move, s.Now())
	})
}

func (s *Server) Call(ctx context.Context, req *pb.CallRequest) (*pb.TableView, error) {
	return s.act(ctx, req.SessionId, func(t *table.Table, userID string) error {
		return t.Call(userID, int(req.Hand), req.Call, s.Now())
	})
}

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
