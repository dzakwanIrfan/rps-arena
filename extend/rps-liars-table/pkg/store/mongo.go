package store

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"

	"rps-liars-table/pkg/table"
)

// Mongo stores tables in Extend NoSQL (DocumentDB) in production and in a local mongo container during development.
type Mongo struct {
	client *mongo.Client
	tables *mongo.Collection
}

// ConnectionString builds the URI from the DOCDB_* values Extend injects. The CA file switches on TLS, which
// DocumentDB requires; credentials are escaped because generated passwords may contain URI characters.
func ConnectionString(host, username, password, caFile string) string {
	creds := url.UserPassword(username, password).String()
	if caFile == "" {
		return fmt.Sprintf("mongodb://%s@%s", creds, host)
	}
	return fmt.Sprintf("mongodb://%s@%s/?tls=true&tlsCAFile=%s", creds, host, url.QueryEscape(caFile))
}

func NewMongo(ctx context.Context, uri, database string) (*Mongo, error) {
	client, err := mongo.Connect(options.Client().
		ApplyURI(uri).
		SetRetryWrites(false). // DocumentDB does not support retryable writes
		SetMinPoolSize(2).
		SetMaxPoolSize(20))
	if err != nil {
		return nil, fmt.Errorf("connect to MongoDB: %w", err)
	}
	pingCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if err := client.Ping(pingCtx, nil); err != nil {
		_ = client.Disconnect(context.Background())
		return nil, fmt.Errorf("ping MongoDB: %w", err)
	}
	m := &Mongo{client: client, tables: client.Database(database).Collection("tables")}
	// The sweeper's query: open tables and unsent outbox messages.
	_, err = m.tables.Indexes().CreateMany(ctx, []mongo.IndexModel{
		{Keys: bson.D{{Key: "status", Value: 1}}},
		{Keys: bson.D{{Key: "outbox.state", Value: 1}}},
	})
	if err != nil {
		return nil, fmt.Errorf("create indexes: %w", err)
	}
	return m, nil
}

// ConnectWithRetry opens the store, retrying with backoff (2 s doubling to 15 s) until budget runs out. One failed
// ping must not end the process: Kubernetes would restart it in a loop and the app would never become ready
// (found live 2026-11-27: a new Extend NoSQL cluster reset connections and the app crash-looped as DOWN).
func ConnectWithRetry(ctx context.Context, uri, database string, budget time.Duration, log *slog.Logger) (*Mongo, error) {
	deadline := time.Now().Add(budget)
	wait := 2 * time.Second
	for attempt := 1; ; attempt++ {
		m, err := NewMongo(ctx, uri, database)
		if err == nil {
			log.Info("connected to MongoDB", "database", database, "attempt", attempt)
			return m, nil
		}
		if time.Now().Add(wait).After(deadline) {
			return nil, fmt.Errorf("gave up after %d attempts: %w", attempt, err)
		}
		// The driver's error names the host and topology, never the credentials from the URI.
		log.Warn("MongoDB not reachable yet, retrying", "database", database, "attempt", attempt, "retryIn", wait.String(), "error", err)
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(wait):
		}
		wait = min(wait*2, 15*time.Second)
	}
}

func (m *Mongo) Close(ctx context.Context) error { return m.client.Disconnect(ctx) }

func (m *Mongo) Get(ctx context.Context, id string) (*table.Table, error) {
	var t table.Table
	err := m.tables.FindOne(ctx, bson.D{{Key: "_id", Value: id}}).Decode(&t)
	if errors.Is(err, mongo.ErrNoDocuments) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &t, nil
}

func (m *Mongo) Insert(ctx context.Context, t *table.Table) error {
	t.Version = 1
	_, err := m.tables.InsertOne(ctx, t)
	if mongo.IsDuplicateKeyError(err) {
		return ErrConflict
	}
	return err
}

func (m *Mongo) Replace(ctx context.Context, t *table.Table, expected int64) error {
	t.Version = expected + 1
	res, err := m.tables.ReplaceOne(ctx, bson.D{{Key: "_id", Value: t.ID}, {Key: "version", Value: expected}}, t)
	if err != nil {
		t.Version = expected
		return err
	}
	if res.MatchedCount == 0 {
		t.Version = expected
		return ErrConflict
	}
	return nil
}

func (m *Mongo) Due(ctx context.Context, limit int) ([]string, error) {
	filter := bson.D{{Key: "$or", Value: bson.A{
		bson.D{{Key: "status", Value: bson.D{{Key: "$in", Value: bson.A{table.StatusWaiting, table.StatusActive}}}}},
		bson.D{{Key: "outbox.state", Value: table.OutboxPending}},
	}}}
	cur, err := m.tables.Find(ctx, filter, options.Find().SetProjection(bson.D{{Key: "_id", Value: 1}}).SetLimit(int64(limit)))
	if err != nil {
		return nil, err
	}
	defer cur.Close(ctx)
	var ids []string
	for cur.Next(ctx) {
		var doc struct {
			ID string `bson:"_id"`
		}
		if err := cur.Decode(&doc); err != nil {
			return nil, err
		}
		ids = append(ids, doc.ID)
	}
	return ids, cur.Err()
}
