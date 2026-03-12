package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/check-cx/check-cx/backend/internal/api"
	"github.com/check-cx/check-cx/backend/internal/checker"
	"github.com/check-cx/check-cx/backend/internal/config"
	"github.com/check-cx/check-cx/backend/internal/db"
	"github.com/check-cx/check-cx/backend/internal/leader"
	"github.com/check-cx/check-cx/backend/internal/models"
	"github.com/check-cx/check-cx/backend/internal/scheduler"
	"github.com/check-cx/check-cx/backend/internal/sse"
	"github.com/jackc/pgx/v5/pgxpool"
)

// dbAdapter wraps pgxpool.Pool to satisfy the scheduler.DBInterface and seed.DBInterface.
type dbAdapter struct {
	pool *pgxpool.Pool
}

func (a *dbAdapter) GetAllEnabled(ctx context.Context) ([]models.Endpoint, error) {
	return db.GetAllEnabled(ctx, a.pool)
}

func (a *dbAdapter) InsertResult(ctx context.Context, result *models.CheckResult) error {
	return db.InsertResult(ctx, a.pool, result)
}

func main() {
	// Find .env file
	envPath := findEnvFile()

	cfg, err := config.Load(envPath)
	if err != nil {
		log.Fatalf("Failed to load config: %v", err)
	}

	if cfg.DatabaseURL == "" {
		log.Fatal("database configuration is required: set DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD (preferred) or DATABASE_URL")
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// Connect to PostgreSQL
	pool, err := db.New(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("Failed to connect to database: %v", err)
	}
	defer pool.Close()
	log.Println("Connected to database")

	// Run migrations
	if err := db.RunMigrations(ctx, pool); err != nil {
		log.Fatalf("Failed to run migrations: %v", err)
	}
	log.Println("Migrations complete")

	settings, err := db.GetAppSettings(ctx, pool)
	if err != nil {
		log.Fatalf("Failed to load app settings: %v", err)
	}

	// Create SSE broker
	broker := sse.NewBroker()
	go broker.Run()
	log.Println("SSE broker started")

	var checkLeaderLock *leader.AdvisoryLock
	var pruneLeaderLock *leader.AdvisoryLock
	if cfg.LeaderElection {
		const baseKey int64 = 0x636865636b6378 // "checkcx"
		checkLeaderLock = leader.NewAdvisoryLock(pool, baseKey)
		pruneLeaderLock = leader.NewAdvisoryLock(pool, baseKey+1)
	}

	// Create and start scheduler
	pingTimeout := time.Duration(settings.PingTimeoutSecs) * time.Second
	checkTimeout := time.Duration(settings.CheckTimeoutSecs) * time.Second
	dispatcher := checker.NewDispatcher(pingTimeout, checkTimeout, cfg.DegradedThresholdMs)
	interval := time.Duration(settings.CheckIntervalMins) * time.Minute
	adapter := &dbAdapter{pool: pool}
	sched := scheduler.NewScheduler(adapter, dispatcher, broker, interval, settings.CheckConcurrency, cfg.DegradedThresholdMs, checkLeaderLock)
	sched.Run()
	log.Println("Scheduler started")

	if cfg.HistoryRetentionDays > 0 {
		pruneInterval := time.Duration(cfg.HistoryPruneHours) * time.Hour
		go runHistoryPruner(ctx, pool, cfg.HistoryRetentionDays, pruneInterval, pruneLeaderLock)
		log.Printf("History pruning enabled (retention=%dd, interval=%s)", cfg.HistoryRetentionDays, pruneInterval)
	}

	// Create router
	router := api.NewRouter(pool, broker, cfg, sched)

	// Start HTTP server
	addr := ":" + cfg.Port
	srv := &http.Server{
		Addr:    addr,
		Handler: router,
	}

	go func() {
		log.Printf("Server listening on %s", addr)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("Server error: %v", err)
		}
	}()

	// Graceful shutdown
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	log.Println("Shutting down...")
	cancel()
	sched.Stop()

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("Server shutdown error: %v", err)
	}

	log.Println("Server stopped")
}

func runHistoryPruner(ctx context.Context, pool *pgxpool.Pool, retentionDays int, interval time.Duration, leaderLock *leader.AdvisoryLock) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	runOnce := func() {
		pruneCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
		defer cancel()

		doPrune := func(ctx context.Context) {
			deleted, err := db.PruneCheckResults(ctx, pool, retentionDays)
			if err != nil {
				log.Printf("[prune] error: %v", err)
				return
			}
			if deleted > 0 {
				log.Printf("[prune] deleted %d rows older than %d days", deleted, retentionDays)
			}
		}

		if leaderLock != nil {
			ok, err := leaderLock.WithLock(pruneCtx, doPrune)
			if err != nil {
				log.Printf("[prune] leader election error: %v", err)
				return
			}
			if !ok {
				return
			}
			return
		}

		doPrune(pruneCtx)
	}

	runOnce()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			runOnce()
		}
	}
}

func findEnvFile() string {
	// Check current directory
	if _, err := os.Stat(".env"); err == nil {
		return ".env"
	}
	// Check parent directory (when running from backend/)
	if _, err := os.Stat("../.env"); err == nil {
		return "../.env"
	}
	// Check ../../.env relative to working directory (when running from backend/cmd/server)
	if _, err := os.Stat("../../.env"); err == nil {
		return "../../.env"
	}
	// Check project root via executable path
	exe, err := os.Executable()
	if err == nil {
		dir := filepath.Dir(filepath.Dir(filepath.Dir(exe)))
		p := filepath.Join(dir, ".env")
		if _, err := os.Stat(p); err == nil {
			return p
		}
	}
	return ".env"
}
