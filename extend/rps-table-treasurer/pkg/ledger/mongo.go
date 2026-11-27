package ledger

import (
	"context"
	"errors"
	"fmt"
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
		return nil, fmt.Errorf("ping MongoDB: %w", err)
	}
	return &Mongo{client: client, entries: client.Database(database).Collection("ledger")}, nil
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
