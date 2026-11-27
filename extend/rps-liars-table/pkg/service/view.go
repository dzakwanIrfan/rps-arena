package service

import (
	pb "rps-liars-table/pkg/pb"
	"rps-liars-table/pkg/table"
)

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
