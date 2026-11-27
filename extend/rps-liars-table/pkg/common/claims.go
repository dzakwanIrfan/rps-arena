package common

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
)

type userIDKey struct{}

// WithUserID stores the caller's user ID. Only the auth interceptor sets it, after the token's signature, expiry and
// namespace have been validated; handlers never read a player ID from the request body (RPS Arena zone 2 rule).
func WithUserID(ctx context.Context, userID string) context.Context {
	return context.WithValue(ctx, userIDKey{}, userID)
}

func UserIDFromContext(ctx context.Context) (string, bool) {
	id, ok := ctx.Value(userIDKey{}).(string)
	return id, ok && id != ""
}

// subjectOf reads the `sub` claim of a JWT whose signature was already checked by the token validator.
func subjectOf(token string) (string, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return "", errors.New("token is not a JWT")
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return "", err
	}
	var claims struct {
		Sub string `json:"sub"`
	}
	if err := json.Unmarshal(payload, &claims); err != nil {
		return "", err
	}
	return claims.Sub, nil
}
