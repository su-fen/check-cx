package api

import (
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/check-cx/check-cx/backend/internal/auth"
	"github.com/check-cx/check-cx/backend/internal/db"
	"github.com/check-cx/check-cx/backend/internal/scheduler"
)

var (
	adminBasePathRE    = regexp.MustCompile(`^/[A-Za-z0-9_-]+$`)
	adminPathSegmentRE = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)
	maxAuthBodyBytes   = int64(1 << 20) // 1MB
)

func authBootstrapHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		_, _, ok, err := db.GetAdminCredentials(r.Context(), pool)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		jsonResponse(w, http.StatusOK, map[string]any{
			"setup_required": !ok,
		})
	}
}

func authAdminPathValidateHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		segment := strings.TrimSpace(r.URL.Query().Get("segment"))
		if segment == "" || !adminPathSegmentRE.MatchString(segment) {
			jsonResponse(w, http.StatusOK, map[string]any{"valid": false})
			return
		}

		basePath, err := db.GetAdminBasePath(r.Context(), pool)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}

		expectedSegment := strings.TrimPrefix(strings.TrimSpace(basePath), "/")
		jsonResponse(w, http.StatusOK, map[string]any{
			"valid": segment == expectedSegment,
		})
	}
}

func authSetupHandler(pool *pgxpool.Pool, jwtSecret string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Username string `json:"username"`
			Password string `json:"password"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, maxAuthBodyBytes)).Decode(&req); err != nil {
			jsonError(w, http.StatusBadRequest, "invalid request body")
			return
		}

		username := strings.TrimSpace(req.Username)
		password := req.Password
		if username == "" || strings.TrimSpace(password) == "" {
			jsonError(w, http.StatusBadRequest, "username and password are required")
			return
		}
		if strings.TrimSpace(jwtSecret) == "" {
			jsonError(w, http.StatusInternalServerError, "JWT_SECRET is not configured")
			return
		}

		sum := md5.Sum([]byte(password)) // Required by product spec (not recommended for security).
		passwordMD5 := hex.EncodeToString(sum[:])

		ok, err := db.SetupAdminIfUnset(r.Context(), pool, username, passwordMD5)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if !ok {
			auth.ClearAuthCookie(w, r)
			jsonError(w, http.StatusConflict, "admin already configured")
			return
		}

		token, err := auth.GenerateToken(username, jwtSecret)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, "failed to generate token")
			return
		}

		auth.SetAuthCookie(w, r, token)
		jsonResponse(w, http.StatusOK, map[string]any{
			"authenticated": true,
			"username":      username,
		})
	}
}

func authLoginHandler(pool *pgxpool.Pool, jwtSecret string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Username string `json:"username"`
			Password string `json:"password"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, maxAuthBodyBytes)).Decode(&req); err != nil {
			jsonError(w, http.StatusBadRequest, "invalid request body")
			return
		}

		username := strings.TrimSpace(req.Username)
		password := req.Password
		if username == "" || strings.TrimSpace(password) == "" {
			auth.ClearAuthCookie(w, r)
			jsonError(w, http.StatusBadRequest, "username and password are required")
			return
		}
		if strings.TrimSpace(jwtSecret) == "" {
			jsonError(w, http.StatusInternalServerError, "JWT_SECRET is not configured")
			return
		}

		storedUser, storedPassMD5, ok, err := db.GetAdminCredentials(r.Context(), pool)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if !ok {
			auth.ClearAuthCookie(w, r)
			jsonError(w, http.StatusConflict, "admin setup required")
			return
		}

		sum := md5.Sum([]byte(password)) // Required by product spec (not recommended for security).
		passwordMD5 := hex.EncodeToString(sum[:])

		if username != storedUser || !strings.EqualFold(passwordMD5, storedPassMD5) {
			auth.ClearAuthCookie(w, r)
			jsonError(w, http.StatusUnauthorized, "invalid credentials")
			return
		}

		token, err := auth.GenerateToken(username, jwtSecret)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, "failed to generate token")
			return
		}

		auth.SetAuthCookie(w, r, token)
		jsonResponse(w, http.StatusOK, map[string]any{
			"authenticated": true,
			"username":      username,
		})
	}
}

func adminGetSettingsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		settings, err := db.GetAppSettings(r.Context(), pool)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}

		jsonResponse(w, http.StatusOK, map[string]any{
			"check_interval_minutes": settings.CheckIntervalMins,
			"check_timeout_seconds":  settings.CheckTimeoutSecs,
			"ping_timeout_seconds":   settings.PingTimeoutSecs,
			"check_concurrency":      settings.CheckConcurrency,
			"admin_base_path":        settings.AdminBasePath,
			"site_title":             settings.SiteTitle,
			"announcement_enabled":   settings.AnnouncementEnabled,
			"announcement_title":     settings.AnnouncementTitle,
			"announcement_message":   settings.AnnouncementMessage,
		})
	}
}

func getPublicSiteSettingsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		settings, err := db.GetAppSettings(r.Context(), pool)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}

		jsonResponse(w, http.StatusOK, map[string]any{
			"site_title": settings.SiteTitle,
		})
	}
}

func getPublicAnnouncementHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		settings, err := db.GetAppSettings(r.Context(), pool)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}

		jsonResponse(w, http.StatusOK, map[string]any{
			"enabled": settings.AnnouncementEnabled,
			"title":   settings.AnnouncementTitle,
			"message": settings.AnnouncementMessage,
		})
	}
}

func adminUpdateSettingsHandler(pool *pgxpool.Pool, sched *scheduler.Scheduler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			CheckIntervalMinutes int    `json:"check_interval_minutes"`
			CheckTimeoutSeconds  int    `json:"check_timeout_seconds"`
			PingTimeoutSeconds   int    `json:"ping_timeout_seconds"`
			CheckConcurrency     int    `json:"check_concurrency"`
			AdminBasePath        string `json:"admin_base_path"`
			SiteTitle            string `json:"site_title"`
			AnnouncementEnabled  bool   `json:"announcement_enabled"`
			AnnouncementTitle    string `json:"announcement_title"`
			AnnouncementMessage  string `json:"announcement_message"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, maxAuthBodyBytes)).Decode(&req); err != nil {
			jsonError(w, http.StatusBadRequest, "invalid request body")
			return
		}

		adminBasePath := strings.TrimSpace(req.AdminBasePath)
		if len(adminBasePath) > 1 {
			adminBasePath = strings.TrimSuffix(adminBasePath, "/")
		}
		if adminBasePath != "" && !strings.HasPrefix(adminBasePath, "/") {
			adminBasePath = "/" + adminBasePath
		}
		if !adminBasePathRE.MatchString(adminBasePath) {
			jsonError(w, http.StatusBadRequest, "admin_base_path must match ^/[A-Za-z0-9_-]+$")
			return
		}

		updated, err := db.UpdateAppSettings(r.Context(), pool, db.UpdateAppSettingsParams{
			CheckIntervalMins:   req.CheckIntervalMinutes,
			CheckTimeoutSecs:    req.CheckTimeoutSeconds,
			PingTimeoutSecs:     req.PingTimeoutSeconds,
			CheckConcurrency:    req.CheckConcurrency,
			AdminBasePath:       adminBasePath,
			SiteTitle:           req.SiteTitle,
			AnnouncementEnabled: req.AnnouncementEnabled,
			AnnouncementTitle:   req.AnnouncementTitle,
			AnnouncementMessage: req.AnnouncementMessage,
		})
		if err != nil {
			jsonError(w, http.StatusBadRequest, err.Error())
			return
		}

		interval := time.Duration(updated.CheckIntervalMins) * time.Minute
		pingTimeout := time.Duration(updated.PingTimeoutSecs) * time.Second
		checkTimeout := time.Duration(updated.CheckTimeoutSecs) * time.Second
		sched.UpdateSettings(interval, updated.CheckConcurrency, pingTimeout, checkTimeout)

		jsonResponse(w, http.StatusOK, map[string]any{
			"check_interval_minutes": updated.CheckIntervalMins,
			"check_timeout_seconds":  updated.CheckTimeoutSecs,
			"ping_timeout_seconds":   updated.PingTimeoutSecs,
			"check_concurrency":      updated.CheckConcurrency,
			"admin_base_path":        updated.AdminBasePath,
			"site_title":             updated.SiteTitle,
			"announcement_enabled":   updated.AnnouncementEnabled,
			"announcement_title":     updated.AnnouncementTitle,
			"announcement_message":   updated.AnnouncementMessage,
		})
	}
}
