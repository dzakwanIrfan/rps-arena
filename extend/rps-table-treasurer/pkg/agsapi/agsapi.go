// Package agsapi is everything the treasurer asks of AGS: RPSC credits, statistics, the rps-history record and Lobby
// notifications. The handler depends on the interfaces; tests use fakes.
package agsapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/AccelByte/accelbyte-go-sdk/cloudsave-sdk/pkg/cloudsaveclient/admin_player_record"
	"github.com/AccelByte/accelbyte-go-sdk/lobby-sdk/pkg/lobbyclient/notification"
	"github.com/AccelByte/accelbyte-go-sdk/lobby-sdk/pkg/lobbyclientmodels"
	"github.com/AccelByte/accelbyte-go-sdk/platform-sdk/pkg/platformclient/wallet"
	"github.com/AccelByte/accelbyte-go-sdk/platform-sdk/pkg/platformclientmodels"
	"github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/service/cloudsave"
	"github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/service/lobby"
	"github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/service/platform"
	"github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/service/social"
	"github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/utils"
	"github.com/AccelByte/accelbyte-go-sdk/social-sdk/pkg/socialclient/user_statistic"
	"github.com/AccelByte/accelbyte-go-sdk/social-sdk/pkg/socialclientmodels"
)

type Wallet interface {
	// Credit adds RPSC. source is REWARD (payout) or REFUND. Never retried automatically: a lost reply must not
	// become a second credit; the ledger and HasTransaction settle it instead.
	Credit(ctx context.Context, userID string, amount int, source, reason string, meta map[string]string) error
	HasTransaction(ctx context.Context, userID, action string, meta map[string]string) (bool, error)
}

type StatInc struct {
	UserID   string
	StatCode string
	Inc      float64
}

type Stats interface {
	Increment(ctx context.Context, incs []StatInc) error
}

// History is the server-owned player record rps-history: {"matches":[entry, ...]}, newest first.
type History interface {
	Get(ctx context.Context, userID string) ([]map[string]any, error)
	Put(ctx context.Context, userID string, matches []map[string]any) error
}

type Notifier interface {
	Notify(ctx context.Context, userID, topic, message string) error
}

type AGS struct {
	Namespace  string
	Currency   string
	HistoryKey string
	Wallets    *platform.WalletService
	Statistics *social.UserStatisticService
	Records    *cloudsave.AdminPlayerRecordService
	Lobby      *lobby.NotificationService
}

func (a *AGS) Credit(ctx context.Context, userID string, amount int, source, reason string, meta map[string]string) error {
	amt := int64(amount)
	_, err := a.Wallets.CreditUserWalletShort(&wallet.CreditUserWalletParams{
		Namespace: a.Namespace, UserID: userID, CurrencyCode: a.Currency, Context: ctx,
		RetryPolicy: &utils.Retry{MaxTries: 1, Backoff: utils.NewConstantBackoff(0), Transport: a.Wallets.Client.Runtime.Transport, RetryCodes: utils.RetryCodes},
		Body:        &platformclientmodels.CreditRequest{Amount: &amt, Source: source, Origin: "System", Reason: reason, Metadata: meta},
	})
	if err != nil {
		return fmt.Errorf("credit wallet: %w", err)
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
		if tx != nil && tx.WalletAction == action && MetadataMatches(tx.Metadata, meta) {
			return true, nil
		}
	}
	return false, nil
}

// MetadataMatches compares through JSON because the SDK hands metadata back as an untyped value.
func MetadataMatches(raw any, want map[string]string) bool {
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

func (a *AGS) Increment(ctx context.Context, incs []StatInc) error {
	body := make([]*socialclientmodels.BulkUserStatItemInc, 0, len(incs))
	for _, inc := range incs {
		userID, statCode := inc.UserID, inc.StatCode
		body = append(body, &socialclientmodels.BulkUserStatItemInc{UserID: &userID, StatCode: &statCode, Inc: inc.Inc})
	}
	_, err := a.Statistics.BulkIncUserStatItemValueShort(&user_statistic.BulkIncUserStatItemValueParams{
		Namespace: a.Namespace, Body: body, Context: ctx,
	})
	if err != nil {
		return fmt.Errorf("increment stats: %w", err)
	}
	return nil
}

func (a *AGS) Get(ctx context.Context, userID string) ([]map[string]any, error) {
	res, err := a.Records.AdminGetPlayerRecordHandlerV1Short(&admin_player_record.AdminGetPlayerRecordHandlerV1Params{
		Namespace: a.Namespace, UserID: userID, Key: a.HistoryKey, Context: ctx,
	})
	var notFound *admin_player_record.AdminGetPlayerRecordHandlerV1NotFound
	if errors.As(err, &notFound) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", a.HistoryKey, err)
	}
	b, err := json.Marshal(res.Value)
	if err != nil {
		return nil, err
	}
	var value struct {
		Matches []map[string]any `json:"matches"`
	}
	if err := json.Unmarshal(b, &value); err != nil {
		return nil, nil // an unreadable record starts a fresh list, as the backend does
	}
	return value.Matches, nil
}

func (a *AGS) Put(ctx context.Context, userID string, matches []map[string]any) error {
	// AGS: set_by SERVER keeps the record read-only for the player, matching the backend's writes.
	body := map[string]any{"matches": matches, "__META": map[string]any{"set_by": "SERVER", "is_public": false}}
	_, err := a.Records.AdminPutPlayerRecordHandlerV1Short(&admin_player_record.AdminPutPlayerRecordHandlerV1Params{
		Namespace: a.Namespace, UserID: userID, Key: a.HistoryKey, Body: body, Context: ctx,
	})
	if err != nil {
		return fmt.Errorf("write %s: %w", a.HistoryKey, err)
	}
	return nil
}

func (a *AGS) Notify(ctx context.Context, userID, topic, message string) error {
	return a.Lobby.SendSpecificUserFreeformNotificationV1AdminShort(&notification.SendSpecificUserFreeformNotificationV1AdminParams{
		Namespace: a.Namespace, UserID: userID, Context: ctx,
		Body: &lobbyclientmodels.ModelFreeFormNotificationRequestV1{Message: &message, TopicName: &topic},
	})
}
