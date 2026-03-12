package config

import (
	"net"
	"net/url"
	"os"
	"strconv"
	"strings"

	"github.com/joho/godotenv"
)

// Config holds all application configuration.
type Config struct {
	DatabaseURL          string
	Port                 string
	DegradedThresholdMs  int
	HistoryRetentionDays int
	HistoryPruneHours    int
	LeaderElection       bool
	JWTSecret            string
	HistoryHTTPCache     HistoryHTTPCacheConfig
}

type HistoryHTTPCacheConfig struct {
	Enabled            bool
	Days1TTLSeconds    int
	OtherTTLSeconds    int
	MaxEntries         int
	MaxBytes           int
	ResponseHeaderName string
}

// Load reads configuration from environment variables, optionally loading a .env file first.
func Load(envPath string) (*Config, error) {
	// Try to load .env file (ignore error if not found)
	_ = godotenv.Load(envPath)

	databaseURL := buildDatabaseURLFromEnv()

	degradedThresholdMs := getEnvInt("DEGRADED_THRESHOLD_MS", 6000)
	if degradedThresholdMs < 0 {
		degradedThresholdMs = 6000
	}

	historyRetentionDays := getEnvInt("HISTORY_RETENTION_DAYS", 30)
	if historyRetentionDays < 1 {
		historyRetentionDays = 0
	}
	if historyRetentionDays > 3650 {
		historyRetentionDays = 3650
	}

	historyPruneHours := getEnvInt("HISTORY_PRUNE_INTERVAL_HOURS", 24)
	if historyPruneHours < 1 {
		historyPruneHours = 24
	}

	historyCacheDays1TTLSeconds := getEnvInt("HISTORY_HTTP_CACHE_TTL_SECONDS_DAYS1", 2)
	if historyCacheDays1TTLSeconds < 0 {
		historyCacheDays1TTLSeconds = 0
	}
	if historyCacheDays1TTLSeconds > 300 {
		historyCacheDays1TTLSeconds = 300
	}

	historyCacheOtherTTLSeconds := getEnvInt("HISTORY_HTTP_CACHE_TTL_SECONDS_OTHER", 30)
	if historyCacheOtherTTLSeconds < 0 {
		historyCacheOtherTTLSeconds = 0
	}
	if historyCacheOtherTTLSeconds > 86400 {
		historyCacheOtherTTLSeconds = 86400
	}

	historyCacheMaxEntries := getEnvInt("HISTORY_HTTP_CACHE_MAX_ENTRIES", 256)
	if historyCacheMaxEntries < 0 {
		historyCacheMaxEntries = 0
	}
	if historyCacheMaxEntries > 100000 {
		historyCacheMaxEntries = 100000
	}

	historyCacheMaxBytes := getEnvInt("HISTORY_HTTP_CACHE_MAX_BYTES", 50*1024*1024)
	if historyCacheMaxBytes < 0 {
		historyCacheMaxBytes = 0
	}

	cfg := &Config{
		DatabaseURL:          databaseURL,
		Port:                 getEnv("PORT", "8080"),
		DegradedThresholdMs:  degradedThresholdMs,
		HistoryRetentionDays: historyRetentionDays,
		HistoryPruneHours:    historyPruneHours,
		LeaderElection:       getEnvBool("LEADER_ELECTION_ENABLED", true),
		JWTSecret:            getEnv("JWT_SECRET", ""),
		HistoryHTTPCache: HistoryHTTPCacheConfig{
			Enabled:            getEnvBool("HISTORY_HTTP_CACHE_ENABLED", true),
			Days1TTLSeconds:    historyCacheDays1TTLSeconds,
			OtherTTLSeconds:    historyCacheOtherTTLSeconds,
			MaxEntries:         historyCacheMaxEntries,
			MaxBytes:           historyCacheMaxBytes,
			ResponseHeaderName: getEnv("HISTORY_HTTP_CACHE_HEADER", "X-Cache"),
		},
	}

	return cfg, nil
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

// buildDatabaseURLFromEnv prefers split DB_* settings and falls back to the
// legacy DATABASE_URL when the split configuration is incomplete.
func buildDatabaseURLFromEnv() string {
	host := strings.TrimSpace(os.Getenv("DB_HOST"))
	name := strings.TrimSpace(os.Getenv("DB_NAME"))
	user := strings.TrimSpace(os.Getenv("DB_USER"))
	if host != "" && name != "" && user != "" {
		port := strings.TrimSpace(getEnv("DB_PORT", "5432"))
		sslmode := strings.TrimSpace(getEnv("DB_SSLMODE", "disable"))
		password := os.Getenv("DB_PASSWORD")

		databaseURL := &url.URL{
			Scheme: "postgres",
			Host:   net.JoinHostPort(host, port),
			Path:   "/" + name,
		}
		if password != "" {
			databaseURL.User = url.UserPassword(user, password)
		} else {
			databaseURL.User = url.User(user)
		}

		if sslmode != "" {
			query := url.Values{}
			query.Set("sslmode", sslmode)
			databaseURL.RawQuery = query.Encode()
		}

		return databaseURL.String()
	}

	return strings.TrimSpace(os.Getenv("DATABASE_URL"))
}

func getEnvInt(key string, fallback int) int {
	v := os.Getenv(key)
	if v == "" {
		return fallback
	}
	i, err := strconv.Atoi(v)
	if err != nil {
		return fallback
	}
	return i
}

func getEnvBool(key string, fallback bool) bool {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	switch strings.ToLower(v) {
	case "1", "true", "yes", "y", "on":
		return true
	case "0", "false", "no", "n", "off":
		return false
	default:
		return fallback
	}
}
