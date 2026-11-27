// Copyright (c) 2025-2026 AccelByte Inc. All Rights Reserved.
// This is licensed software from AccelByte Inc, for limitations
// and restrictions contact your company contract manager.

package main

import (
	"context"
	"fmt"
	"log"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"rps-table-treasurer/pkg/agsapi"
	"rps-table-treasurer/pkg/common"
	"rps-table-treasurer/pkg/ledger"
	"rps-table-treasurer/pkg/service"
	"strings"
	"syscall"
	"time"

	"github.com/grpc-ecosystem/go-grpc-middleware/v2/interceptors/logging"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promhttp"
	"go.opentelemetry.io/contrib/instrumentation/google.golang.org/grpc/otelgrpc"
	"go.opentelemetry.io/contrib/propagators/b3"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/propagation"
	"go.opentelemetry.io/otel/trace"
	"google.golang.org/grpc"
	"google.golang.org/grpc/health"
	"google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/reflection"

	pb "rps-table-treasurer/pkg/pb/async_messaging"

	"github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/factory"
	"github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/repository"
	"github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/service/cloudsave"
	"github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/service/lobby"
	"github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/service/platform"
	"github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/service/social"

	abIam "github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/service/iam"
	sdkAuth "github.com/AccelByte/accelbyte-go-sdk/services-api/pkg/utils/auth"
	prometheusGrpc "github.com/grpc-ecosystem/go-grpc-prometheus"
	prometheusCollectors "github.com/prometheus/client_golang/prometheus/collectors"
)

const (
	environment     = "production"
	id              = int64(1)
	metricsEndpoint = "/metrics"
	metricsPort     = 8080
	grpcServerPort  = 6565
)

var (
	serviceName = "extend-app-event-handler-consumer"
	logLevelStr = common.GetEnv("LOG_LEVEL", "info")
)

// parseSlogLevel converts string log level to slog.Level
func parseSlogLevel(levelStr string) slog.Level {
	switch strings.ToLower(levelStr) {
	case "debug":
		return slog.LevelDebug
	case "info":
		return slog.LevelInfo
	case "warn", "warning":
		return slog.LevelWarn
	case "error", "fatal", "panic":
		return slog.LevelError
	default:
		return slog.LevelInfo
	}
}

func main() {
	// Parse log level from environment variable
	slogLevel := parseSlogLevel(logLevelStr)

	// Create JSON handler for structured logging
	opts := &slog.HandlerOptions{
		Level: slogLevel,
	}
	handler := slog.NewJSONHandler(os.Stdout, opts)
	logger := slog.New(handler)
	slog.SetDefault(logger) // Set as default logger for the application

	logger.Info("starting app server..")

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	loggingOptions := []logging.Option{
		logging.WithLogOnEvents(logging.StartCall, logging.FinishCall, logging.PayloadReceived, logging.PayloadSent),
		logging.WithFieldsFromContext(func(ctx context.Context) logging.Fields {
			if span := trace.SpanContextFromContext(ctx); span.IsSampled() {
				return logging.Fields{"traceID", span.TraceID().String()}
			}

			return nil
		}),
		logging.WithLevels(logging.DefaultClientCodeToLevel),
		logging.WithDurationField(logging.DurationToDurationField),
	}
	unaryServerInterceptors := []grpc.UnaryServerInterceptor{
		prometheusGrpc.UnaryServerInterceptor,
		logging.UnaryServerInterceptor(common.InterceptorLogger(logger), loggingOptions...),
	}
	streamServerInterceptors := []grpc.StreamServerInterceptor{
		prometheusGrpc.StreamServerInterceptor,
		logging.StreamServerInterceptor(common.InterceptorLogger(logger), loggingOptions...),
	}

	// Preparing the IAM authorization
	var tokenRepo repository.TokenRepository = sdkAuth.DefaultTokenRepositoryImpl()
	var configRepo repository.ConfigRepository = sdkAuth.DefaultConfigRepositoryImpl()
	var refreshRepo repository.RefreshTokenRepository = &sdkAuth.RefreshTokenImpl{AutoRefresh: true, RefreshRate: 0.8}

	// Create gRPC Server
	s := grpc.NewServer(
		grpc.StatsHandler(otelgrpc.NewServerHandler()),
		grpc.ChainUnaryInterceptor(unaryServerInterceptors...),
		grpc.ChainStreamInterceptor(streamServerInterceptors...),
	)

	// Save Tracer Provider
	if val := common.GetEnv("OTEL_SERVICE_NAME", ""); val != "" {
		serviceName = "extend-app-eh-consumer-" + strings.ToLower(val)
	}
	tracerProvider, err := common.NewTracerProvider(serviceName, environment, id)
	if err != nil {
		logger.Error("failed to create tracer provider", "error", err)
		os.Exit(1)
	}
	otel.SetTracerProvider(tracerProvider)
	defer func(ctx context.Context) {
		if err := tracerProvider.Shutdown(ctx); err != nil {
			logger.Error("failed to shutdown tracer provider", "error", err)
			os.Exit(1)
		}
	}(ctx)
	logger.Info("set tracer provider", "name", serviceName, "environment", environment, "id", id)

	// Save Text Map Propagator
	otel.SetTextMapPropagator(
		propagation.NewCompositeTextMapPropagator(
			b3.New(),
			propagation.TraceContext{},
			propagation.Baggage{},
		),
	)

	// Set tracing HTTP transport globally so all outgoing HTTP calls are traced
	http.DefaultTransport = common.NewTracingRoundTripper()
	logger.Info("set text map propagator")

	// Configure IAM authorization
	oauthService := abIam.OAuth20Service{
		Client:           factory.NewIamClient(configRepo),
		ConfigRepository: configRepo,

		TokenRepository:        tokenRepo,
		RefreshTokenRepository: refreshRepo,
	}
	clientId := configRepo.GetClientId()
	clientSecret := configRepo.GetClientSecret()
	err = oauthService.LoginClient(&clientId, &clientSecret)
	if err != nil {
		logger.Error("Error unable to login using clientId and clientSecret", "error", err)
		os.Exit(1)
	}

	namespace := common.GetEnv("AB_NAMESPACE", "accelbyte")

	// Ledger (ADR 009): the treasurer's own Extend NoSQL database, or memory for a quick local run
	// (LEDGER_STORE=memory; double payment protection then lasts only as long as the process).
	var ldg ledger.Ledger
	if common.GetEnv("LEDGER_STORE", "mongo") == "memory" {
		ldg = ledger.NewMemory()
		logger.Warn("using in-memory ledger; do not use with more than one replica")
	} else {
		host, caFile := common.GetEnv("DOCDB_HOST", "mongodb:27017"), common.GetEnv("DOCDB_CA_CERT_FILE_PATH", "")
		database := common.GetEnv("DOCDB_DATABASE_NAME", "table_treasury")
		uri := ledger.ConnectionString(host, common.GetEnv("DOCDB_USERNAME", "admin"), common.GetEnv("DOCDB_PASSWORD", "password"), caFile)
		logger.Info("opening the ledger", "host", host, "database", database, "tls", caFile != "")
		budget := time.Duration(common.GetEnvInt("DOCDB_CONNECT_SECONDS", 120)) * time.Second
		mongoLedger, err := ledger.ConnectWithRetry(context.Background(), uri, database, budget, logger)
		if err != nil {
			logger.Error("failed to open the ledger", "error", err)
			os.Exit(1)
		}
		defer func() {
			closeCtx, closeCancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer closeCancel()
			_ = mongoLedger.Close(closeCtx)
		}()
		ldg = mongoLedger
	}

	ags := &agsapi.AGS{
		Namespace:  namespace,
		Currency:   common.GetEnv("TABLE_CURRENCY", "RPSC"),
		HistoryKey: common.GetEnv("HISTORY_RECORD_KEY", "rps-history"),
		Wallets:    &platform.WalletService{Client: factory.NewPlatformClient(configRepo), TokenRepository: tokenRepo},
		Statistics: &social.UserStatisticService{Client: factory.NewSocialClient(configRepo), TokenRepository: tokenRepo},
		Records:    &cloudsave.AdminPlayerRecordService{Client: factory.NewCloudsaveClient(configRepo), TokenRepository: tokenRepo},
		Lobby:      &lobby.NotificationService{Client: factory.NewLobbyClient(configRepo), TokenRepository: tokenRepo},
	}
	treasurer := &service.Treasurer{
		Config: service.Config{
			Namespace:    namespace,
			Topic:        common.GetEnv("TABLE_EVENTS_TOPIC", "rps-table-events"),
			SettledTopic: common.GetEnv("TABLE_SETTLED_TOPIC", "rps_table_settled"),
			WinsStat:     common.GetEnv("WINS_STAT_CODE", "rps-wins"),
			MatchesStat:  common.GetEnv("MATCHES_STAT_CODE", "rps-matches"),
		},
		Ledger: ldg, Wallet: ags, Stats: ags, History: ags, Notifier: ags, Log: logger,
	}
	pb.RegisterAsyncMessagingConsumerServiceServer(s, treasurer)

	// Enable gRPC Reflection
	reflection.Register(s)
	logger.Info("gRPC reflection enabled")

	// Enable gRPC Health GetEventInfo
	grpc_health_v1.RegisterHealthServer(s, health.NewServer())

	prometheusGrpc.Register(s)

	// Register Prometheus Metrics
	prometheusRegistry := prometheus.NewRegistry()
	prometheusRegistry.MustRegister(
		prometheusCollectors.NewGoCollector(),
		prometheusCollectors.NewProcessCollector(prometheusCollectors.ProcessCollectorOpts{}),
		prometheusGrpc.DefaultServerMetrics,
	)

	go func() {
		http.Handle(metricsEndpoint, promhttp.HandlerFor(prometheusRegistry, promhttp.HandlerOpts{}))
		log.Fatal(http.ListenAndServe(fmt.Sprintf(":%d", metricsPort), nil))
	}()
	logger.Info("serving prometheus metrics", "port", metricsPort, "endpoint", metricsEndpoint)

	// Start gRPC Server
	logger.Info("starting gRPC server..")
	lis, err := net.Listen("tcp", fmt.Sprintf(":%d", grpcServerPort))
	if err != nil {
		logger.Error("failed to listen to tcp", "port", grpcServerPort, "error", err)
		os.Exit(1)
	}
	go func() {
		if err = s.Serve(lis); err != nil {
			logger.Error("failed to run gRPC server", "error", err)
			os.Exit(1)
		}
	}()
	logger.Info("gRPC server started")
	logger.Info("app server started")

	ctx, stop := signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)
	defer stop()
	<-ctx.Done()
	logger.Info("signal received")
}
