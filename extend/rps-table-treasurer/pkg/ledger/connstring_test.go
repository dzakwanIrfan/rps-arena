package ledger

import (
	"testing"

	"go.mongodb.org/mongo-driver/v2/x/mongo/driver/connstring"
)

// The URI Extend NoSQL needs: TLS on with the injected CA bundle, and credentials escaped so a generated password
// with URI characters still parses. Parsed with the driver's own parser, so this proves what the driver will do.
func TestConnectionStringTurnsOnTLS(t *testing.T) {
	uri := ConnectionString("cluster.example:27017", "app", "p@ss/w:rd?", "/srv/certs/nosql/global-bundle.pem")
	cs, err := connstring.ParseAndValidate(uri)
	if err != nil {
		t.Fatalf("driver rejected the URI: %v", err)
	}
	if !cs.SSL || cs.SSLCaFile != "/srv/certs/nosql/global-bundle.pem" {
		t.Fatalf("TLS not set up: ssl=%v caFile=%q", cs.SSL, cs.SSLCaFile)
	}
	if cs.Username != "app" || cs.Password != "p@ss/w:rd?" {
		t.Fatal("credentials did not survive escaping")
	}
}

func TestConnectionStringWithoutCAIsPlainForLocalMongo(t *testing.T) {
	cs, err := connstring.ParseAndValidate(ConnectionString("mongodb:27017", "admin", "password", ""))
	if err != nil || cs.SSL {
		t.Fatalf("local URI: ssl=%v err=%v", cs.SSL, err)
	}
}
