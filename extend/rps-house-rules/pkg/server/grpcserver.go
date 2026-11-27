// Package server is the RPS Arena Session Manager override (ADR 009). When a game session is created from the
// rps-table template it draws one house rule and writes it into the session's attributes, where both players and
// the Liar's Table referee read it. Every other session passes through untouched.
//
// AGS: the session service replaces the session with whatever OnSessionCreated returns, so the handler always returns
// the incoming session itself with only the attributes added. If this app is down, AGS creates the session unchanged
// and the referee plays NONE.
package server

import (
	"context"
	"log/slog"
	"math/rand/v2"
	"sync"

	sessionmanager "rps-house-rules/pkg/pb"

	"google.golang.org/protobuf/types/known/emptypb"
	"google.golang.org/protobuf/types/known/structpb"
)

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

func (s *SessionManager) draw() (string, string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return Draw(s.rng)
}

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

// The rps-table template registers only the create hook (functionFlag 1). These stay harmless if more are enabled.

func (s *SessionManager) OnSessionUpdated(context.Context, *sessionmanager.SessionUpdatedRequest) (*emptypb.Empty, error) {
	return &emptypb.Empty{}, nil
}

func (s *SessionManager) OnSessionDeleted(context.Context, *sessionmanager.SessionDeletedRequest) (*emptypb.Empty, error) {
	return &emptypb.Empty{}, nil
}

func (s *SessionManager) OnPartyCreated(_ context.Context, req *sessionmanager.PartyCreatedRequest) (*sessionmanager.PartyResponse, error) {
	return &sessionmanager.PartyResponse{Session: req.GetSession()}, nil
}

func (s *SessionManager) OnPartyUpdated(context.Context, *sessionmanager.PartyUpdatedRequest) (*emptypb.Empty, error) {
	return &emptypb.Empty{}, nil
}

func (s *SessionManager) OnPartyDeleted(context.Context, *sessionmanager.PartyDeletedRequest) (*emptypb.Empty, error) {
	return &emptypb.Empty{}, nil
}
