package db

import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"
)

const initialMigration = `
CREATE TABLE IF NOT EXISTS groups (
    name TEXT PRIMARY KEY,
    tag TEXT NOT NULL DEFAULT 'public',
    website_url TEXT NOT NULL DEFAULT '',
    display_order INT DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Ensure default tag is public for existing tables created by older versions.
ALTER TABLE groups ALTER COLUMN tag SET DEFAULT 'public';
ALTER TABLE groups ADD COLUMN IF NOT EXISTS website_url TEXT NOT NULL DEFAULT '';
ALTER TABLE groups ALTER COLUMN website_url SET DEFAULT '';

CREATE TABLE IF NOT EXISTS endpoints (
    id UUID PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    model TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    api_key TEXT NOT NULL,
    api_key_header TEXT NOT NULL DEFAULT '',
    api_key_value_template TEXT NOT NULL DEFAULT '',
    enabled BOOLEAN DEFAULT true,
    is_maintenance BOOLEAN DEFAULT false,
    request_header JSONB,
    request_header_group TEXT,
    group_name TEXT NOT NULL,
    metadata JSONB,
    metadata_group TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS request_header_groups (
    name TEXT PRIMARY KEY,
    request_header JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS metadata_groups (
    name TEXT PRIMARY KEY,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE endpoints ADD COLUMN IF NOT EXISTS request_header_group TEXT;
ALTER TABLE endpoints ADD COLUMN IF NOT EXISTS metadata_group TEXT;
ALTER TABLE endpoints ADD COLUMN IF NOT EXISTS api_key_header TEXT NOT NULL DEFAULT '';
ALTER TABLE endpoints ADD COLUMN IF NOT EXISTS api_key_value_template TEXT NOT NULL DEFAULT '';

DO $$
BEGIN
    ALTER TABLE endpoints
        ADD CONSTRAINT fk_endpoints_request_header_group
        FOREIGN KEY (request_header_group) REFERENCES request_header_groups(name) ON DELETE SET NULL;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER TABLE endpoints
        ADD CONSTRAINT fk_endpoints_metadata_group
        FOREIGN KEY (metadata_group) REFERENCES metadata_groups(name) ON DELETE SET NULL;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS check_results (
    id BIGSERIAL PRIMARY KEY,
    endpoint_id UUID NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    status_code INT,
    latency_ms INT,
    ping_ms INT,
    error_message TEXT,
    response_body TEXT,
    checked_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_endpoints_group ON endpoints(group_name);
CREATE INDEX IF NOT EXISTS idx_endpoints_enabled ON endpoints(enabled);
CREATE INDEX IF NOT EXISTS idx_endpoints_request_header_group ON endpoints(request_header_group);
CREATE INDEX IF NOT EXISTS idx_endpoints_metadata_group ON endpoints(metadata_group);
CREATE INDEX IF NOT EXISTS idx_results_endpoint_time ON check_results(endpoint_id, checked_at DESC);
ALTER TABLE check_results ADD COLUMN IF NOT EXISTS response_body TEXT;
CREATE INDEX IF NOT EXISTS idx_results_checked_at ON check_results(checked_at DESC);

CREATE TABLE IF NOT EXISTS app_settings (
    id INT PRIMARY KEY CHECK (id = 1),
    admin_username TEXT,
    admin_password_md5 TEXT,
    check_interval_minutes INT NOT NULL DEFAULT 5 CHECK (check_interval_minutes >= 1),
    check_timeout_seconds INT NOT NULL DEFAULT 30 CHECK (check_timeout_seconds >= 1),
    ping_timeout_seconds INT NOT NULL DEFAULT 5 CHECK (ping_timeout_seconds >= 1),
    check_concurrency INT NOT NULL DEFAULT 20 CHECK (check_concurrency >= 1),
    admin_base_path TEXT NOT NULL DEFAULT '/admin' CHECK (admin_base_path ~ '^/[A-Za-z0-9_-]+$'),
    site_title TEXT NOT NULL DEFAULT 'Check-CX',
    announcement_enabled BOOLEAN NOT NULL DEFAULT false,
    announcement_title TEXT NOT NULL DEFAULT '',
    announcement_message TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS site_title TEXT NOT NULL DEFAULT 'Check-CX';
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS announcement_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS announcement_title TEXT NOT NULL DEFAULT '';
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS announcement_message TEXT NOT NULL DEFAULT '';

INSERT INTO app_settings (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;
`

// RunMigrations executes the initial migration SQL.
func RunMigrations(ctx context.Context, pool *pgxpool.Pool) error {
	_, err := pool.Exec(ctx, initialMigration)
	return err
}
