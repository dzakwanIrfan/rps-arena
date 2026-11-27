package server

import (
	"context"
	"io"
	"log/slog"
	"math/rand/v2"
	"testing"

	sessionmanager "rps-house-rules/pkg/pb"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/structpb"
)

func quiet() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

func created(template string, attrs map[string]any) *sessionmanager.SessionCreatedRequest {
	st, _ := structpb.NewStruct(attrs)
	return &sessionmanager.SessionCreatedRequest{Session: &sessionmanager.GameSession{
		MatchPool: "rps-table",
		Session: &sessionmanager.BaseSession{
			Id:                "s1",
			Namespace:         "dzakwan-rpsarena",
			ConfigurationName: template,
			Attributes:        st,
			Members:           []*sessionmanager.User{{Id: "alice"}, {Id: "bob"}},
		},
	}}
}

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

func TestTableSessionGetsARuleAndKeepsEverythingElse(t *testing.T) {
	sm := New("rps-table", quiet(), rand.New(rand.NewPCG(1, 1)))
	req := created("rps-table", map[string]any{"keep": "me"})
	res, err := sm.OnSessionCreated(context.Background(), req)
	if err != nil {
		t.Fatal(err)
	}
	sess := res.GetSession().GetSession()
	fields := sess.GetAttributes().GetFields()
	rule := fields[AttrHouseRule].GetStringValue()
	if rule == "" {
		t.Fatal("no house rule written")
	}
	if fields["keep"].GetStringValue() != "me" || len(sess.GetMembers()) != 2 || sess.GetId() != "s1" || res.GetSession().GetMatchPool() != "rps-table" {
		t.Fatalf("session lost data: %v", res.GetSession())
	}
	if (rule == "BANNED_MOVE") != (fields[AttrBannedMove] != nil) {
		t.Fatalf("banned_move must exist exactly when the rule is BANNED_MOVE: %v", fields)
	}
}

func TestRetriedCreateKeepsItsRule(t *testing.T) {
	sm := New("rps-table", quiet(), rand.New(rand.NewPCG(1, 1)))
	res, _ := sm.OnSessionCreated(context.Background(), created("rps-table", map[string]any{AttrHouseRule: "INVERSION"}))
	if got := res.GetSession().GetSession().GetAttributes().GetFields()[AttrHouseRule].GetStringValue(); got != "INVERSION" {
		t.Fatalf("rule replaced: %s", got)
	}
}

func TestDrawFollowsTheWeights(t *testing.T) {
	rng := rand.New(rand.NewPCG(7, 9))
	counts := map[string]int{}
	banned := map[string]int{}
	const n = 20000
	for i := 0; i < n; i++ {
		rule, move := Draw(rng)
		counts[rule]++
		if move != "" {
			banned[move]++
		}
	}
	for _, r := range rules {
		share := float64(counts[r.name]) / n * 100
		if share < float64(r.weight)-2 || share > float64(r.weight)+2 {
			t.Fatalf("%s drawn %.1f%%, want about %d%%", r.name, share, r.weight)
		}
	}
	if len(banned) != 3 || banned["rock"]+banned["paper"]+banned["scissors"] != counts["BANNED_MOVE"] {
		t.Fatalf("banned moves %v for %d BANNED_MOVE draws", banned, counts["BANNED_MOVE"])
	}
}
