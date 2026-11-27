// Package store keeps Liar's Table documents. One document per game session; every write is a compare-and-swap on
// its version, so two replicas can never both settle the same hand (ADR 009).
package store

import (
	"context"
	"errors"
	"sync"
	"time"

	"rps-liars-table/pkg/table"
)

var (
	ErrNotFound = errors.New("table not found")
	ErrConflict = errors.New("table changed concurrently")
)

type Store interface {
	Get(ctx context.Context, id string) (*table.Table, error)
	// Insert creates a table; ErrConflict when another request created it first.
	Insert(ctx context.Context, t *table.Table) error
	// Replace saves t if the stored version still equals expected, and bumps t.Version.
	Replace(ctx context.Context, t *table.Table, expected int64) error
	// Due lists tables the sweeper must look at: in play or waiting (timeouts), or with an unsent outbox message.
	Due(ctx context.Context, limit int) ([]string, error)
}

// Memory is an in-process Store for tests and local runs without MongoDB.
type Memory struct {
	mu     sync.Mutex
	tables map[string]table.Table
}

func NewMemory() *Memory { return &Memory{tables: map[string]table.Table{}} }

func clone(t table.Table) *table.Table {
	c := t
	c.Hands = append([]table.HandRecord(nil), t.Hands...)
	if t.Outbox != nil {
		o := *t.Outbox
		c.Outbox = &o
	}
	for i := range c.Current {
		if p := t.Current[i].Called; p != nil {
			v := *p
			c.Current[i].Called = &v
		}
	}
	return &c
}

func (m *Memory) Get(_ context.Context, id string) (*table.Table, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	t, ok := m.tables[id]
	if !ok {
		return nil, ErrNotFound
	}
	return clone(t), nil
}

func (m *Memory) Insert(_ context.Context, t *table.Table) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.tables[t.ID]; ok {
		return ErrConflict
	}
	t.Version = 1
	m.tables[t.ID] = *clone(*t)
	return nil
}

func (m *Memory) Replace(_ context.Context, t *table.Table, expected int64) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	cur, ok := m.tables[t.ID]
	if !ok {
		return ErrNotFound
	}
	if cur.Version != expected {
		return ErrConflict
	}
	t.Version = expected + 1
	m.tables[t.ID] = *clone(*t)
	return nil
}

func (m *Memory) Due(_ context.Context, limit int) ([]string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	var ids []string
	for id, t := range m.tables {
		if isDue(t) {
			ids = append(ids, id)
			if len(ids) >= limit {
				break
			}
		}
	}
	return ids, nil
}

func isDue(t table.Table) bool {
	if t.Status == table.StatusWaiting || t.Status == table.StatusActive {
		return true
	}
	return t.Outbox != nil && t.Outbox.State == table.OutboxPending
}

// Now is the clock the service uses; tests replace it.
var Now = func() time.Time { return time.Now().UTC() }
