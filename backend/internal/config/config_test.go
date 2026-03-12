package config

import (
	"net/url"
	"path/filepath"
	"testing"
)

func TestLoadBuildsDatabaseURLFromSplitFields(t *testing.T) {
	t.Setenv("DATABASE_URL", "")
	t.Setenv("DB_HOST", "localhost")
	t.Setenv("DB_PORT", "5432")
	t.Setenv("DB_NAME", "checkcx")
	t.Setenv("DB_USER", "check_user")
	t.Setenv("DB_PASSWORD", "pa:ss@word")
	t.Setenv("DB_SSLMODE", "disable")

	cfg, err := Load(filepath.Join(t.TempDir(), "missing.env"))
	if err != nil {
		t.Fatalf("Load returned error: %v", err)
	}

	parsed, err := url.Parse(cfg.DatabaseURL)
	if err != nil {
		t.Fatalf("DatabaseURL is invalid: %v", err)
	}

	if parsed.Scheme != "postgres" {
		t.Fatalf("unexpected scheme: %s", parsed.Scheme)
	}
	if parsed.Host != "localhost:5432" {
		t.Fatalf("unexpected host: %s", parsed.Host)
	}
	if parsed.Path != "/checkcx" {
		t.Fatalf("unexpected path: %s", parsed.Path)
	}
	if parsed.User.Username() != "check_user" {
		t.Fatalf("unexpected user: %s", parsed.User.Username())
	}
	password, ok := parsed.User.Password()
	if !ok || password != "pa:ss@word" {
		t.Fatalf("unexpected password: %q", password)
	}
	if parsed.Query().Get("sslmode") != "disable" {
		t.Fatalf("unexpected sslmode: %s", parsed.Query().Get("sslmode"))
	}
}

func TestLoadFallsBackToLegacyDatabaseURL(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://legacy:secret@db.example.com:5432/legacydb?sslmode=require")
	t.Setenv("DB_HOST", "")
	t.Setenv("DB_PORT", "")
	t.Setenv("DB_NAME", "")
	t.Setenv("DB_USER", "")
	t.Setenv("DB_PASSWORD", "")
	t.Setenv("DB_SSLMODE", "")

	cfg, err := Load(filepath.Join(t.TempDir(), "missing.env"))
	if err != nil {
		t.Fatalf("Load returned error: %v", err)
	}

	if cfg.DatabaseURL != "postgres://legacy:secret@db.example.com:5432/legacydb?sslmode=require" {
		t.Fatalf("unexpected DatabaseURL: %s", cfg.DatabaseURL)
	}
}
