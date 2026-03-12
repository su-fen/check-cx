package db

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const defaultSiteTitle = "Check-CX"

// AppSettings is a singleton settings row (id=1) stored in the database.
// It intentionally includes admin credential fields, so be careful to never
// expose AdminPasswordMD5 to API responses.
type AppSettings struct {
	AdminUsername       *string
	AdminPasswordMD5    *string
	CheckIntervalMins   int
	CheckTimeoutSecs    int
	PingTimeoutSecs     int
	CheckConcurrency    int
	AdminBasePath       string
	SiteTitle           string
	AnnouncementEnabled bool
	AnnouncementTitle   string
	AnnouncementMessage string
}

type UpdateAppSettingsParams struct {
	CheckIntervalMins   int
	CheckTimeoutSecs    int
	PingTimeoutSecs     int
	CheckConcurrency    int
	AdminBasePath       string
	SiteTitle           string
	AnnouncementEnabled bool
	AnnouncementTitle   string
	AnnouncementMessage string
}

func ensureAppSettingsRow(ctx context.Context, pool *pgxpool.Pool) error {
	_, err := pool.Exec(ctx, `
		INSERT INTO app_settings (id) VALUES (1)
		ON CONFLICT (id) DO NOTHING
	`)
	return err
}

func normalizeAdminBasePath(path string) string {
	path = strings.TrimSpace(path)
	if path == "" {
		return "/admin"
	}
	if !strings.HasPrefix(path, "/") {
		path = "/" + path
	}
	if len(path) > 1 {
		path = strings.TrimSuffix(path, "/")
	}
	return path
}

func normalizeSiteTitle(title string) string {
	title = strings.TrimSpace(title)
	if title == "" {
		return defaultSiteTitle
	}
	return title
}

func GetAppSettings(ctx context.Context, pool *pgxpool.Pool) (*AppSettings, error) {
	var s AppSettings
	err := pool.QueryRow(ctx, `
		SELECT admin_username,
		       admin_password_md5,
		       check_interval_minutes,
		       check_timeout_seconds,
		       ping_timeout_seconds,
		       check_concurrency,
		       admin_base_path,
		       site_title,
		       announcement_enabled,
		       announcement_title,
		       announcement_message
		FROM app_settings
		WHERE id = 1
	`).Scan(
		&s.AdminUsername,
		&s.AdminPasswordMD5,
		&s.CheckIntervalMins,
		&s.CheckTimeoutSecs,
		&s.PingTimeoutSecs,
		&s.CheckConcurrency,
		&s.AdminBasePath,
		&s.SiteTitle,
		&s.AnnouncementEnabled,
		&s.AnnouncementTitle,
		&s.AnnouncementMessage,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			if err := ensureAppSettingsRow(ctx, pool); err != nil {
				return nil, err
			}
			return GetAppSettings(ctx, pool)
		}
		return nil, err
	}
	s.AdminBasePath = normalizeAdminBasePath(s.AdminBasePath)
	s.SiteTitle = normalizeSiteTitle(s.SiteTitle)
	return &s, nil
}

func GetAdminCredentials(ctx context.Context, pool *pgxpool.Pool) (username string, passwordMD5 string, ok bool, err error) {
	settings, err := GetAppSettings(ctx, pool)
	if err != nil {
		return "", "", false, err
	}
	if settings.AdminUsername == nil || settings.AdminPasswordMD5 == nil {
		return "", "", false, nil
	}
	user := strings.TrimSpace(*settings.AdminUsername)
	pass := strings.TrimSpace(*settings.AdminPasswordMD5)
	if user == "" || pass == "" {
		return "", "", false, nil
	}
	return user, pass, true, nil
}

func GetAdminBasePath(ctx context.Context, pool *pgxpool.Pool) (string, error) {
	settings, err := GetAppSettings(ctx, pool)
	if err != nil {
		return "", err
	}
	return settings.AdminBasePath, nil
}

// SetupAdminIfUnset sets the admin username and password hash only if the admin
// is not configured yet. It returns ok=true if the row was updated.
func SetupAdminIfUnset(ctx context.Context, pool *pgxpool.Pool, username string, passwordMD5 string) (ok bool, err error) {
	username = strings.TrimSpace(username)
	passwordMD5 = strings.TrimSpace(passwordMD5)
	if username == "" || passwordMD5 == "" {
		return false, errors.New("username and password hash are required")
	}

	tag, err := pool.Exec(ctx, `
		UPDATE app_settings
		SET admin_username = $1,
		    admin_password_md5 = $2,
		    updated_at = NOW()
		WHERE id = 1
		  AND (admin_username IS NULL OR admin_username = '')
		  AND (admin_password_md5 IS NULL OR admin_password_md5 = '')
	`, username, passwordMD5)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() == 1, nil
}

func UpdateAppSettings(ctx context.Context, pool *pgxpool.Pool, params UpdateAppSettingsParams) (*AppSettings, error) {
	if params.CheckIntervalMins < 1 {
		return nil, errors.New("check_interval_minutes must be >= 1")
	}
	if params.CheckTimeoutSecs < 1 {
		return nil, errors.New("check_timeout_seconds must be >= 1")
	}
	if params.PingTimeoutSecs < 1 {
		return nil, errors.New("ping_timeout_seconds must be >= 1")
	}
	if params.CheckConcurrency < 1 {
		return nil, errors.New("check_concurrency must be >= 1")
	}

	params.AdminBasePath = normalizeAdminBasePath(params.AdminBasePath)
	if params.AdminBasePath == "/" {
		return nil, errors.New("admin_base_path cannot be '/'")
	}
	params.SiteTitle = normalizeSiteTitle(params.SiteTitle)
	params.AnnouncementTitle = strings.TrimSpace(params.AnnouncementTitle)
	params.AnnouncementMessage = strings.TrimSpace(params.AnnouncementMessage)
	if params.AnnouncementEnabled && params.AnnouncementMessage == "" {
		return nil, errors.New("announcement_message is required when announcement is enabled")
	}

	var s AppSettings
	err := pool.QueryRow(ctx, `
		UPDATE app_settings
		SET check_interval_minutes = $1,
		    check_timeout_seconds = $2,
		    ping_timeout_seconds = $3,
		    check_concurrency = $4,
		    admin_base_path = $5,
		    site_title = $6,
		    announcement_enabled = $7,
		    announcement_title = $8,
		    announcement_message = $9,
		    updated_at = NOW()
		WHERE id = 1
		RETURNING admin_username,
		          admin_password_md5,
		          check_interval_minutes,
		          check_timeout_seconds,
		          ping_timeout_seconds,
		          check_concurrency,
		          admin_base_path,
		          site_title,
		          announcement_enabled,
		          announcement_title,
		          announcement_message
	`, params.CheckIntervalMins, params.CheckTimeoutSecs, params.PingTimeoutSecs, params.CheckConcurrency, params.AdminBasePath, params.SiteTitle, params.AnnouncementEnabled, params.AnnouncementTitle, params.AnnouncementMessage).Scan(
		&s.AdminUsername,
		&s.AdminPasswordMD5,
		&s.CheckIntervalMins,
		&s.CheckTimeoutSecs,
		&s.PingTimeoutSecs,
		&s.CheckConcurrency,
		&s.AdminBasePath,
		&s.SiteTitle,
		&s.AnnouncementEnabled,
		&s.AnnouncementTitle,
		&s.AnnouncementMessage,
	)
	if err != nil {
		return nil, err
	}
	s.AdminBasePath = normalizeAdminBasePath(s.AdminBasePath)
	s.SiteTitle = normalizeSiteTitle(s.SiteTitle)
	return &s, nil
}
