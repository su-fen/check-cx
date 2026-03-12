package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/check-cx/check-cx/backend/internal/db"
	"github.com/check-cx/check-cx/backend/internal/models"
	"github.com/check-cx/check-cx/backend/internal/sse"
)

const maxHistoryLimit = 240

type groupDetailResponse struct {
	Group               *db.GroupSummary                  `json:"group"`
	Endpoints           []db.EndpointWithStatus           `json:"endpoints"`
	Histories           map[string][]models.HistoryBucket `json:"histories"`
	LastUpdated         *time.Time                        `json:"last_updated"`
	PollIntervalMinutes int                               `json:"poll_interval_minutes"`
	PollIntervalLabel   string                            `json:"poll_interval_label"`
}

func jsonResponse(w http.ResponseWriter, status int, data interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}

func jsonError(w http.ResponseWriter, status int, msg string) {
	jsonResponse(w, status, map[string]string{"error": msg})
}

func parseDays(r *http.Request, defaultDays int) int {
	days := defaultDays
	if d := r.URL.Query().Get("days"); d != "" {
		if v, err := strconv.Atoi(d); err == nil && v > 0 {
			days = v
		}
	}
	return days
}

func parseLimit(r *http.Request, defaultLimit int) int {
	limit := defaultLimit
	if l := r.URL.Query().Get("limit"); l != "" {
		if v, err := strconv.Atoi(l); err == nil && v > 0 {
			if v > maxHistoryLimit {
				v = maxHistoryLimit
			}
			limit = v
		}
	}
	return limit
}

func parseTZOffsetMinutes(r *http.Request) int {
	value := 0
	if raw := r.URL.Query().Get("tz_offset_minutes"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			if parsed < -840 {
				parsed = -840
			}
			if parsed > 840 {
				parsed = 840
			}
			value = parsed
		}
	}
	return value
}

// getGroupsHandler returns group summaries with status.
func getGroupsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		summaries, err := db.GetGroupSummaries(r.Context(), pool)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if summaries == nil {
			summaries = []db.GroupSummary{}
		}
		jsonResponse(w, http.StatusOK, summaries)
	}
}

// getGroupEndpointsHandler returns endpoints with status for a group.
func getGroupEndpointsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		name := chi.URLParam(r, "name")
		days := parseDays(r, 7)

		endpoints, err := db.GetEndpointsWithStatus(r.Context(), pool, name, days)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if endpoints == nil {
			endpoints = []db.EndpointWithStatus{}
		}
		jsonResponse(w, http.StatusOK, endpoints)
	}
}

func formatPollIntervalLabel(minutes int) string {
	if minutes <= 0 {
		return "未配置"
	}
	return fmt.Sprintf("%d 分钟", minutes)
}

func latestHistoryCheckedAt(histories map[string][]models.HistoryBucket) *time.Time {
	var latest *time.Time
	for _, points := range histories {
		for _, point := range points {
			if point.IsEmpty {
				continue
			}
			checkedAt := point.CheckedAt
			if latest == nil || checkedAt.After(*latest) {
				t := checkedAt
				latest = &t
			}
		}
	}
	return latest
}

// getGroupDetailHandler returns a single group's aggregate detail payload.
func getGroupDetailHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		name := chi.URLParam(r, "name")
		days := parseDays(r, 7)
		tzOffsetMinutes := parseTZOffsetMinutes(r)

		summary, err := db.GetGroupSummary(r.Context(), pool, name)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if summary == nil {
			jsonError(w, http.StatusNotFound, "group not found")
			return
		}

		settings, err := db.GetAppSettings(r.Context(), pool)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}

		endpoints, err := db.GetEndpointsWithStatus(r.Context(), pool, name, days)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if endpoints == nil {
			endpoints = []db.EndpointWithStatus{}
		}

		histories, err := db.GetGroupHistory(r.Context(), pool, name, days, 0, tzOffsetMinutes)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if histories == nil {
			histories = map[string][]models.HistoryBucket{}
		}

		jsonResponse(w, http.StatusOK, groupDetailResponse{
			Group:               summary,
			Endpoints:           endpoints,
			Histories:           histories,
			LastUpdated:         latestHistoryCheckedAt(histories),
			PollIntervalMinutes: settings.CheckIntervalMins,
			PollIntervalLabel:   formatPollIntervalLabel(settings.CheckIntervalMins),
		})
	}
}

// getAllEndpointsHandler returns all enabled endpoints with status.
func getAllEndpointsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		days := parseDays(r, 7)

		endpoints, err := db.GetAllEndpointsWithStatus(r.Context(), pool, days)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if endpoints == nil {
			endpoints = []db.EndpointWithStatus{}
		}
		jsonResponse(w, http.StatusOK, endpoints)
	}
}

// getEndpointHistoryHandler returns check history for an endpoint.
func getEndpointHistoryHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := chi.URLParam(r, "id")
		days := parseDays(r, 7)
		tzOffsetMinutes := parseTZOffsetMinutes(r)

		cacheKey := fmt.Sprintf("endpoint-history:%s:days=%d:tz=%d", id, days, tzOffsetMinutes)
		payload, cacheStatus, err := historyCachedSingleflightJSON(r, cacheKey, days, func(ctx context.Context) (any, error) {
			return db.GetHistory(ctx, pool, id, days, 0, tzOffsetMinutes)
		})
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if headerKey := historyCacheHeaderName(); headerKey != "" {
			w.Header().Set(headerKey, cacheStatus)
		}
		jsonResponseBytes(w, http.StatusOK, payload)
	}
}

// getGroupHistoryHandler returns check history for all enabled endpoints in a group.
func getGroupHistoryHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		name := chi.URLParam(r, "name")
		days := parseDays(r, 7)
		tzOffsetMinutes := parseTZOffsetMinutes(r)

		cacheKey := fmt.Sprintf("group-history:%s:days=%d:tz=%d", name, days, tzOffsetMinutes)
		payload, cacheStatus, err := historyCachedSingleflightJSON(r, cacheKey, days, func(ctx context.Context) (any, error) {
			history, err := db.GetGroupHistory(ctx, pool, name, days, 0, tzOffsetMinutes)
			if err != nil {
				return nil, err
			}
			if history == nil {
				history = map[string][]models.HistoryBucket{}
			}
			return history, nil
		})
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if headerKey := historyCacheHeaderName(); headerKey != "" {
			w.Header().Set(headerKey, cacheStatus)
		}
		jsonResponseBytes(w, http.StatusOK, payload)
	}
}

// getAllEndpointHistoriesHandler returns check history for all enabled endpoints.
func getAllEndpointHistoriesHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		days := parseDays(r, 7)
		tzOffsetMinutes := parseTZOffsetMinutes(r)

		cacheKey := fmt.Sprintf("all-endpoint-histories:days=%d:tz=%d", days, tzOffsetMinutes)
		payload, cacheStatus, err := historyCachedSingleflightJSON(r, cacheKey, days, func(ctx context.Context) (any, error) {
			history, err := db.GetAllHistory(ctx, pool, days, 0, tzOffsetMinutes)
			if err != nil {
				return nil, err
			}
			if history == nil {
				history = map[string][]models.HistoryBucket{}
			}
			return history, nil
		})
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if headerKey := historyCacheHeaderName(); headerKey != "" {
			w.Header().Set(headerKey, cacheStatus)
		}
		jsonResponseBytes(w, http.StatusOK, payload)
	}
}

// getStatsHandler returns overall stats.
func getStatsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		summaries, err := db.GetGroupSummaries(r.Context(), pool)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}

		totalEndpoints := 0
		totalOk := 0
		totalError := 0
		totalMaintenance := 0
		for _, s := range summaries {
			totalEndpoints += s.TotalCount
			totalOk += s.OkCount
			totalError += s.ErrorCount
			totalMaintenance += s.MaintenanceCount
		}

		overallStatus := "OPERATIONAL"
		if totalEndpoints > 0 && totalError > 0 {
			if totalError*2 < totalEndpoints {
				overallStatus = "DEGRADED"
			} else {
				overallStatus = "OUTAGE"
			}
		}

		jsonResponse(w, http.StatusOK, map[string]interface{}{
			"total_endpoints":   totalEndpoints,
			"ok_count":          totalOk,
			"error_count":       totalError,
			"maintenance_count": totalMaintenance,
			"overall_status":    overallStatus,
			"groups":            len(summaries),
		})
	}
}

// sseHandler streams server-sent events to clients.
func sseHandler(broker *sse.Broker) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		flusher, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "streaming not supported", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Connection", "keep-alive")
		w.Header().Set("X-Accel-Buffering", "no")

		ch := broker.Subscribe()
		defer broker.Unsubscribe(ch)

		// Send initial connected event
		fmt.Fprintf(w, "event: connected\ndata: {}\n\n")
		flusher.Flush()

		ctx := r.Context()
		for {
			select {
			case <-ctx.Done():
				return
			case event, ok := <-ch:
				if !ok {
					return
				}
				data, err := json.Marshal(event.Data)
				if err != nil {
					continue
				}
				fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event.Type, data)
				flusher.Flush()
			}
		}
	}
}
