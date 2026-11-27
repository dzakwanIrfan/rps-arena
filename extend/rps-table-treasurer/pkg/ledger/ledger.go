// Package ledger records which wallet movements the treasurer has made (ADR 009). AGS wallets have no idempotency
// key, and Async Messaging may deliver a table event more than once, so every credit is claimed here first.
package ledger

import (
	"context"
	"sync"
)

type State string

const (
	Pending State = "pending" // claimed; the credit may or may not have reached AGS
	Done    State = "done"
)

// Key identifies one movement: a table, a player, and a kind (payout or refund).
func Key(tableID, userID, kind string) string { return tableID + "|" + userID + "|" + kind }

type Ledger interface {
	// Claim records key as Pending if it is new. It returns the state the key had before the call: "" for new.
	Claim(ctx context.Context, key string) (State, error)
	MarkDone(ctx context.Context, key string) error
}

type Memory struct {
	mu      sync.Mutex
	entries map[string]State
}

func NewMemory() *Memory { return &Memory{entries: map[string]State{}} }

func (m *Memory) Claim(_ context.Context, key string) (State, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	prev := m.entries[key]
	if prev == "" {
		m.entries[key] = Pending
	}
	return prev, nil
}

func (m *Memory) MarkDone(_ context.Context, key string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.entries[key] = Done
	return nil
}

// State is for tests.
func (m *Memory) State(key string) State {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.entries[key]
}
