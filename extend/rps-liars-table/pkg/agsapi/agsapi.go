// Package agsapi is everything the Liar's Table referee asks of AGS: the game session, the RPSC wallet, Lobby
// notifications, and the Async Messaging publisher. The service depends on the interfaces; tests use fakes.
package agsapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/AccelByte/accelbyte-go-sdk/lobby-sdk/pkg/lobbyclient/notification"
	"github.com/AccelByte/accelbyte-go-sdk/lobby-sdk/pkg/lobbyclientmodels"
	"github.com/AccelByte/accelbyte-go-sdk/platform-sdk/pkg/platformclient/wallet"
	"github.com/AccelByte/accelbyte-go-sdk/platform-sdk/pkg/platformclientmodels"
	"github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/service/lobby"
	"github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/service/platform"
	"github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/service/session"
	"github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/utils"
	"github.com/AccelByte/accelbyte-go-sdk/session-sdk/pkg/sessionclient/game_session"

	asyncMessaging "rps-liars-table/pkg/pb/async_messaging"
)

var (
	ErrSessionNotFound = errors.New("game session not found")
	ErrInsufficient    = errors.New("not enough RPSC")
)

// AGS: Platform answers a debit beyond the balance with HTTP 400 and this error code.
const insufficientBalanceCode = 35124

type Member struct {
	UserID string
	Status string // statusV2: JOINED, CONNECTED, LEFT, ...
}

type Session struct {
	Template   string
	Members    []Member
	Attributes map[string]any
}

type Sessions interface {
	Get(ctx context.Context, sessionID string) (*Session, error)
}

type Wallet interface {
	// Debit takes amount RPSC. Never retried automatically: a lost reply must not become a second debit.
	Debit(ctx context.Context, userID string, amount int, meta map[string]string) error
	// HasTransaction reports whether one of the user's recent RPSC transactions has this action (DEBIT, CREDIT) and
	// carries every key/value in meta. It settles a buy-in left "pending" by a crash.
	HasTransaction(ctx context.Context, userID, action string, meta map[string]string) (bool, error)
}

type Notifier interface {
	Notify(ctx context.Context, userID, topic, message string) error
}

type Publisher interface {
	Publish(ctx context.Context, topic, body string) error
}

type AGS struct {
	Namespace string
	Currency  string
	Sessions  *session.GameSessionService
	Wallets   *platform.WalletService
	Lobby     *lobby.NotificationService
}

func (a *AGS) Get(ctx context.Context, sessionID string) (*Session, error) {
	res, err := a.Sessions.GetGameSessionShort(&game_session.GetGameSessionParams{
		Namespace: a.Namespace, SessionID: sessionID, Context: ctx,
	})
	var notFound *game_session.GetGameSessionNotFound
	if errors.As(err, &notFound) {
		return nil, ErrSessionNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("get game session: %w", err)
	}
	s := &Session{Attributes: map[string]any{}}
	if res.Configuration != nil && res.Configuration.Name != nil {
		s.Template = *res.Configuration.Name
	}
	for _, m := range res.Members {
		if m == nil || m.ID == nil {
			continue
		}
		status := ""
		if m.StatusV2 != nil {
			status = *m.StatusV2
		}
		s.Members = append(s.Members, Member{UserID: *m.ID, Status: status})
	}
	if attrs, ok := res.Attributes.(map[string]any); ok {
		s.Attributes = attrs
	}
	return s, nil
}

func (a *AGS) noRetry() *utils.Retry {
	return &utils.Retry{MaxTries: 1, Backoff: utils.NewConstantBackoff(0), Transport: a.Wallets.Client.Runtime.Transport, RetryCodes: utils.RetryCodes}
}

func (a *AGS) Debit(ctx context.Context, userID string, amount int, meta map[string]string) error {
	amt := int64(amount)
	_, err := a.Wallets.DebitUserWalletByCurrencyCodeShort(&wallet.DebitUserWalletByCurrencyCodeParams{
		Namespace: a.Namespace, UserID: userID, CurrencyCode: a.Currency, Context: ctx, RetryPolicy: a.noRetry(),
		Body: &platformclientmodels.DebitByCurrencyCodeRequest{
			Amount: &amt, BalanceOrigin: "System", Reason: "Liar's Table buy-in", Metadata: meta,
		},
	})
	var bad *wallet.DebitUserWalletByCurrencyCodeBadRequest
	if errors.As(err, &bad) && bad.Payload != nil && bad.Payload.ErrorCode != nil && *bad.Payload.ErrorCode == insufficientBalanceCode {
		return ErrInsufficient
	}
	if err != nil {
		return fmt.Errorf("debit wallet: %w", err)
	}
	return nil
}

func (a *AGS) HasTransaction(ctx context.Context, userID, action string, meta map[string]string) (bool, error) {
	limit := int32(20)
	res, err := a.Wallets.ListUserCurrencyTransactionsShort(&wallet.ListUserCurrencyTransactionsParams{
		Namespace: a.Namespace, UserID: userID, CurrencyCode: a.Currency, Limit: &limit, Context: ctx,
	})
	if err != nil {
		return false, fmt.Errorf("list wallet transactions: %w", err)
	}
	for _, tx := range res.Data {
		if tx != nil && tx.WalletAction == action && metadataMatches(tx.Metadata, meta) {
			return true, nil
		}
	}
	return false, nil
}

// metadataMatches compares through JSON because the SDK hands metadata back as an untyped value.
func metadataMatches(raw any, want map[string]string) bool {
	b, err := json.Marshal(raw)
	if err != nil {
		return false
	}
	var got map[string]any
	if json.Unmarshal(b, &got) != nil {
		return false
	}
	for k, v := range want {
		if s, _ := got[k].(string); s != v {
			return false
		}
	}
	return true
}

func (a *AGS) Notify(ctx context.Context, userID, topic, message string) error {
	return a.Lobby.SendSpecificUserFreeformNotificationV1AdminShort(&notification.SendSpecificUserFreeformNotificationV1AdminParams{
		Namespace: a.Namespace, UserID: userID, Context: ctx,
		Body: &lobbyclientmodels.ModelFreeFormNotificationRequestV1{Message: &message, TopicName: &topic},
	})
}

// AsyncPublisher sends through the Async Messaging sidecar. With publishing disabled (local runs) it only logs.
type AsyncPublisher struct {
	Client  asyncMessaging.AsyncMessagingPublisherServiceClient
	Enabled bool
	Log     func(msg string, args ...any)
}

func (p *AsyncPublisher) Publish(ctx context.Context, topic, body string) error {
	if !p.Enabled {
		p.Log("async messaging disabled; message not published", "topic", topic, "body", body)
		return nil
	}
	_, err := p.Client.PublishMessage(ctx, &asyncMessaging.PublishMessageRequest{Topic: topic, Body: body})
	return err
}
