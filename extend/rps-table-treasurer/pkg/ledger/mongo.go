package ledger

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
)

// Mongo keeps the ledger in the treasurer's own Extend NoSQL database. The key is the document _id, so the unique
// index that makes Claim safe across replicas comes for free.
type Mongo struct {
	client  *mongo.Client
	entries *mongo.Collection
}

// ConnectionString builds the URI from the DOCDB_* values Extend injects; the CA file switches on TLS (DocumentDB).
func ConnectionString(host, username, password, caFile string) string {
	creds := url.UserPassword(username, password).String()
	if caFile == "" {
		return fmt.Sprintf("mongodb://%s@%s", creds, host)
	}
	return fmt.Sprintf("mongodb://%s@%s/?tls=true&tlsCAFile=%s", creds, host, url.QueryEscape(caFile))
}

func NewMongo(ctx context.Context, uri, database string) (*Mongo, error) {
	client, err := mongo.Connect(options.Client().ApplyURI(uri).SetRetryWrites(false).SetMaxPoolSize(10))
	if err != nil {
		return nil, fmt.Errorf("connect to MongoDB: %w", err)
	}
	pingCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if err := client.Ping(pingCtx, nil); err != nil {
		_ = client.Disconnect(context.Background())
		return nil, fmt.Errorf("ping MongoDB: %w", err)
	}
	return &Mongo{client: client, entries: client.Database(database).Collection("ledger")}, nil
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

func (m *Mongo) Claim(ctx context.Context, key string) (State, error) {
	_, err := m.entries.InsertOne(ctx, bson.D{{Key: "_id", Value: key}, {Key: "state", Value: Pending}, {Key: "claimedAt", Value: time.Now().UTC()}})
	if err == nil {
		return "", nil
	}
	if !mongo.IsDuplicateKeyError(err) {
		return "", err
	}
	var doc struct {
		State State `bson:"state"`
	}
	if err := m.entries.FindOne(ctx, bson.D{{Key: "_id", Value: key}}).Decode(&doc); err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return "", fmt.Errorf("ledger entry %s vanished", key)
		}
		return "", err
	}
	return doc.State, nil
}

func (m *Mongo) MarkDone(ctx context.Context, key string) error {
	_, err := m.entries.UpdateOne(ctx, bson.D{{Key: "_id", Value: key}},
		bson.D{{Key: "$set", Value: bson.D{{Key: "state", Value: Done}, {Key: "doneAt", Value: time.Now().UTC()}}}})
	return err
}
