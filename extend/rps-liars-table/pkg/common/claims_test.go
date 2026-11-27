package common

import (
	"context"
	"encoding/base64"
	"testing"
)

func jwtWith(payload string) string {
	enc := base64.RawURLEncoding.EncodeToString
	return enc([]byte(`{"alg":"RS256"}`)) + "." + enc([]byte(payload)) + ".sig"
}

func TestSubjectOf(t *testing.T) {
	sub, err := subjectOf(jwtWith(`{"sub":"user-1","namespace":"ns"}`))
	if err != nil || sub != "user-1" {
		t.Fatalf("got %q, %v", sub, err)
	}
	if _, err := subjectOf("not-a-jwt"); err == nil {
		t.Fatal("malformed token accepted")
	}
	if sub, _ := subjectOf(jwtWith(`{"namespace":"ns"}`)); sub != "" {
		t.Fatalf("client token without sub returned %q", sub)
	}
}

func TestUserIDContext(t *testing.T) {
	if _, ok := UserIDFromContext(context.Background()); ok {
		t.Fatal("empty context has a user")
	}
	if id, ok := UserIDFromContext(WithUserID(context.Background(), "u")); !ok || id != "u" {
		t.Fatalf("got %q %v", id, ok)
	}
}
