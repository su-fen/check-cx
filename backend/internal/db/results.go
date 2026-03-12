package db

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/check-cx/check-cx/backend/internal/models"
)

const (
	historyBucketModeRolling = "rolling"
	historyBucketModeHalfDay = "half_day"
	historyBucketModeDay     = "day"
	todayHistoryPointLimit   = 48
)

type historyBucketLayout struct {
	starts            []time.Time
	duration          time.Duration
	rangeStart        time.Time
	rangeEnd          time.Time
	mode              string
	stepSeconds       int64
	localShiftMinutes int
}

type historyAggregateRow struct {
	endpointID   string
	bucketStart  time.Time
	status       string
	latencyMs    *int
	errorMessage *string
	sampleCount  int
	successCount int
}

// InsertResult inserts a check result.
func InsertResult(ctx context.Context, pool *pgxpool.Pool, result *models.CheckResult) error {
	_, err := pool.Exec(ctx, `
		INSERT INTO check_results (endpoint_id, status, status_code, latency_ms, ping_ms, error_message, response_body, checked_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
	`, result.EndpointID, result.Status, result.StatusCode, result.LatencyMs,
		result.PingMs, result.ErrorMessage, result.ResponseBody, result.CheckedAt)
	return err
}

// GetLatestByEndpoint returns the latest check result for an endpoint.
func GetLatestByEndpoint(ctx context.Context, pool *pgxpool.Pool, endpointID string) (*models.CheckResult, error) {
	var r models.CheckResult
	err := pool.QueryRow(ctx, `
		SELECT id, endpoint_id, status, status_code, latency_ms, ping_ms, error_message, response_body, checked_at
		FROM check_results
		WHERE endpoint_id = $1
		ORDER BY checked_at DESC
		LIMIT 1
	`, endpointID).Scan(&r.ID, &r.EndpointID, &r.Status, &r.StatusCode,
		&r.LatencyMs, &r.PingMs, &r.ErrorMessage, &r.ResponseBody, &r.CheckedAt)
	if err != nil {
		return nil, err
	}
	return &r, nil
}

// GetHistory returns check result history buckets for an endpoint.
func GetHistory(ctx context.Context, pool *pgxpool.Pool, endpointID string, days int, checkIntervalMinutes int, tzOffsetMinutes int) ([]models.HistoryBucket, error) {
	if days == 1 {
		historyByEndpoint, err := getTodayHistory(ctx, pool, historyScopeEndpoint, endpointID, tzOffsetMinutes)
		if err != nil {
			return nil, err
		}
		return historyByEndpoint[endpointID], nil
	}

	layout := buildHistoryBucketLayout(time.Now().UTC(), days, checkIntervalMinutes, tzOffsetMinutes)
	aggregated, err := queryHistoryAggregates(ctx, pool, historyScopeEndpoint, endpointID, layout)
	if err != nil {
		return nil, err
	}

	filled := fillHistoryBuckets([]string{endpointID}, layout, aggregated)
	return filled[endpointID], nil
}

// GetAllHistory returns history buckets for all enabled endpoints.
func GetAllHistory(ctx context.Context, pool *pgxpool.Pool, days int, checkIntervalMinutes int, tzOffsetMinutes int) (map[string][]models.HistoryBucket, error) {
	if days == 1 {
		return getTodayHistory(ctx, pool, historyScopeAll, "", tzOffsetMinutes)
	}

	layout := buildHistoryBucketLayout(time.Now().UTC(), days, checkIntervalMinutes, tzOffsetMinutes)
	endpointIDs, err := listHistoryEndpointIDs(ctx, pool, historyScopeAll, "")
	if err != nil {
		return nil, err
	}

	aggregated, err := queryHistoryAggregates(ctx, pool, historyScopeAll, "", layout)
	if err != nil {
		return nil, err
	}
	return fillHistoryBuckets(endpointIDs, layout, aggregated), nil
}

// GetGroupHistory returns history buckets for all enabled endpoints in a group.
func GetGroupHistory(ctx context.Context, pool *pgxpool.Pool, groupName string, days int, checkIntervalMinutes int, tzOffsetMinutes int) (map[string][]models.HistoryBucket, error) {
	if days == 1 {
		return getTodayHistory(ctx, pool, historyScopeGroup, groupName, tzOffsetMinutes)
	}

	layout := buildHistoryBucketLayout(time.Now().UTC(), days, checkIntervalMinutes, tzOffsetMinutes)
	endpointIDs, err := listHistoryEndpointIDs(ctx, pool, historyScopeGroup, groupName)
	if err != nil {
		return nil, err
	}

	aggregated, err := queryHistoryAggregates(ctx, pool, historyScopeGroup, groupName, layout)
	if err != nil {
		return nil, err
	}
	return fillHistoryBuckets(endpointIDs, layout, aggregated), nil
}

func getTodayHistory(ctx context.Context, pool *pgxpool.Pool, scope historyQueryScope, scopeValue string, tzOffsetMinutes int) (map[string][]models.HistoryBucket, error) {
	rangeStart, rangeEnd := buildTodayHistoryRange(time.Now().UTC(), tzOffsetMinutes)
	endpointIDs, err := listHistoryEndpointIDs(ctx, pool, scope, scopeValue)
	if err != nil {
		return nil, err
	}

	result := make(map[string][]models.HistoryBucket, len(endpointIDs))
	for _, endpointID := range endpointIDs {
		result[endpointID] = []models.HistoryBucket{}
	}

	query, args, err := buildTodayHistoryQuery(scope, scopeValue, rangeStart, rangeEnd, todayHistoryPointLimit)
	if err != nil {
		return nil, err
	}

	rows, err := pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var endpointID string
		var status string
		var latencyMs *int
		var errorMessage *string
		var checkedAt time.Time

		if err := rows.Scan(&endpointID, &status, &latencyMs, &errorMessage, &checkedAt); err != nil {
			return nil, err
		}

		result[endpointID] = append(result[endpointID], buildHistoryPointFromCheckResult(status, latencyMs, errorMessage, checkedAt))
	}

	return result, rows.Err()
}

func buildTodayHistoryRange(now time.Time, tzOffsetMinutes int) (time.Time, time.Time) {
	now = now.UTC()
	localShiftMinutes := -tzOffsetMinutes
	localNow := now.Add(time.Duration(localShiftMinutes) * time.Minute)
	localStart := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 0, 0, 0, time.UTC)
	rangeStart := localStart.Add(-time.Duration(localShiftMinutes) * time.Minute).UTC()
	return rangeStart, now
}

func buildTodayHistoryQuery(scope historyQueryScope, scopeValue string, rangeStart time.Time, rangeEnd time.Time, limit int) (string, []any, error) {
	args := []any{rangeStart, rangeEnd}
	sourceJoin := ""
	filters := []string{
		"cr.checked_at >= $1",
		"cr.checked_at < $2",
	}

	switch scope {
	case historyScopeEndpoint:
		filters = append(filters, "cr.endpoint_id = $3")
		args = append(args, scopeValue)
	case historyScopeGroup:
		sourceJoin = "JOIN endpoints e ON e.id = cr.endpoint_id"
		filters = append(filters, "e.enabled = true", "e.group_name = $3")
		args = append(args, scopeValue)
	case historyScopeAll:
		sourceJoin = "JOIN endpoints e ON e.id = cr.endpoint_id"
		filters = append(filters, "e.enabled = true")
	default:
		return "", nil, fmt.Errorf("unsupported history scope: %s", scope)
	}

	args = append(args, limit)
	limitArgIndex := len(args)

	query := fmt.Sprintf(`
		WITH ranked AS (
			SELECT cr.endpoint_id,
			       cr.status,
			       cr.latency_ms,
			       cr.error_message,
			       cr.checked_at,
			       ROW_NUMBER() OVER (PARTITION BY cr.endpoint_id ORDER BY cr.checked_at DESC) AS row_num
			FROM check_results cr
			%s
			WHERE %s
		)
		SELECT endpoint_id,
		       status,
		       latency_ms,
		       error_message,
		       checked_at
		FROM ranked
		WHERE row_num <= $%d
		ORDER BY endpoint_id, checked_at
	`, sourceJoin, strings.Join(filters, "\n\t\t      AND "), limitArgIndex)

	return query, args, nil
}

func buildHistoryPointFromCheckResult(status string, latencyMs *int, errorMessage *string, checkedAt time.Time) models.HistoryBucket {
	successCount := 0
	rateValue := 0.0
	if isHistorySuccessStatus(status) {
		successCount = 1
		rateValue = 100
	}

	return models.HistoryBucket{
		Status:       status,
		LatencyMs:    latencyMs,
		CheckedAt:    checkedAt,
		ErrorMessage: errorMessage,
		ResponseBody: nil,
		BucketStart:  checkedAt,
		BucketEnd:    checkedAt,
		SampleCount:  1,
		SuccessCount: successCount,
		SuccessRate:  &rateValue,
		IsEmpty:      false,
	}
}

func isHistorySuccessStatus(status string) bool {
	return status == "ok" || status == "degraded"
}

type historyQueryScope string

const (
	historyScopeEndpoint historyQueryScope = "endpoint"
	historyScopeGroup    historyQueryScope = "group"
	historyScopeAll      historyQueryScope = "all"
)

func buildHistoryBucketLayout(now time.Time, days int, checkIntervalMinutes int, tzOffsetMinutes int) historyBucketLayout {
	now = now.UTC()

	switch days {
	case 1:
		return buildRollingHistoryBucketLayout(now, checkIntervalMinutes)
	case 7:
		return buildLocalHistoryBucketLayout(now, tzOffsetMinutes, 14, 12*time.Hour, historyBucketModeHalfDay)
	case 30:
		return buildLocalHistoryBucketLayout(now, tzOffsetMinutes, 30, 24*time.Hour, historyBucketModeDay)
	default:
		if days < 1 {
			days = 1
		}
		return buildLocalHistoryBucketLayout(now, tzOffsetMinutes, days, 24*time.Hour, historyBucketModeDay)
	}
}

func buildRollingHistoryBucketLayout(now time.Time, checkIntervalMinutes int) historyBucketLayout {
	if checkIntervalMinutes < 1 {
		checkIntervalMinutes = 5
	}

	duration := time.Duration(checkIntervalMinutes) * time.Minute
	currentBucketStart := now.Truncate(duration)
	starts := make([]time.Time, 48)
	for i := range starts {
		starts[i] = currentBucketStart.Add(-duration * time.Duration(len(starts)-1-i))
	}

	return historyBucketLayout{
		starts:      starts,
		duration:    duration,
		rangeStart:  starts[0],
		rangeEnd:    now,
		mode:        historyBucketModeRolling,
		stepSeconds: int64(duration / time.Second),
	}
}

func buildLocalHistoryBucketLayout(now time.Time, tzOffsetMinutes int, bucketCount int, duration time.Duration, mode string) historyBucketLayout {
	localShiftMinutes := -tzOffsetMinutes
	localNow := now.Add(time.Duration(localShiftMinutes) * time.Minute)

	var currentLocalStart time.Time
	if duration == 12*time.Hour {
		currentLocalStart = time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 0, 0, 0, time.UTC)
		if localNow.Hour() >= 12 {
			currentLocalStart = currentLocalStart.Add(12 * time.Hour)
		}
	} else {
		currentLocalStart = time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 0, 0, 0, time.UTC)
	}

	starts := make([]time.Time, bucketCount)
	for i := range starts {
		localStart := currentLocalStart.Add(-duration * time.Duration(bucketCount-1-i))
		starts[i] = localStart.Add(-time.Duration(localShiftMinutes) * time.Minute).UTC()
	}

	return historyBucketLayout{
		starts:            starts,
		duration:          duration,
		rangeStart:        starts[0],
		rangeEnd:          now,
		mode:              mode,
		localShiftMinutes: localShiftMinutes,
	}
}

func listHistoryEndpointIDs(ctx context.Context, pool *pgxpool.Pool, scope historyQueryScope, scopeValue string) ([]string, error) {
	switch scope {
	case historyScopeEndpoint:
		return []string{scopeValue}, nil
	case historyScopeGroup:
		rows, err := pool.Query(ctx, `
			SELECT id
			FROM endpoints
			WHERE enabled = true AND group_name = $1
			ORDER BY id
		`, scopeValue)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		return scanEndpointIDs(rows)
	case historyScopeAll:
		rows, err := pool.Query(ctx, `
			SELECT id
			FROM endpoints
			WHERE enabled = true
			ORDER BY id
		`)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		return scanEndpointIDs(rows)
	default:
		return nil, fmt.Errorf("unsupported history scope: %s", scope)
	}
}

func scanEndpointIDs(rows interface {
	Next() bool
	Scan(dest ...any) error
	Err() error
}) ([]string, error) {
	ids := make([]string, 0)
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func queryHistoryAggregates(ctx context.Context, pool *pgxpool.Pool, scope historyQueryScope, scopeValue string, layout historyBucketLayout) (map[string]map[string]historyAggregateRow, error) {
	query, args, err := buildHistoryAggregateQuery(scope, scopeValue, layout)
	if err != nil {
		return nil, err
	}

	rows, err := pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	return scanHistoryAggregateRows(rows)
}

func buildHistoryAggregateQuery(scope historyQueryScope, scopeValue string, layout historyBucketLayout) (string, []any, error) {
	bucketExpr, err := historyBucketExpression(layout.mode)
	if err != nil {
		return "", nil, err
	}

	args := []any{layout.rangeStart, layout.rangeEnd, layout.stepSeconds, layout.localShiftMinutes}
	sourceJoin := ""
	filters := []string{
		"cr.checked_at >= p.range_start",
		"cr.checked_at < p.range_end",
	}

	switch scope {
	case historyScopeEndpoint:
		filters = append(filters, "cr.endpoint_id = $5")
		args = append(args, scopeValue)
	case historyScopeGroup:
		sourceJoin = "JOIN endpoints e ON e.id = cr.endpoint_id"
		filters = append(filters, "e.enabled = true", "e.group_name = $5")
		args = append(args, scopeValue)
	case historyScopeAll:
		sourceJoin = "JOIN endpoints e ON e.id = cr.endpoint_id"
		filters = append(filters, "e.enabled = true")
	default:
		return "", nil, fmt.Errorf("unsupported history scope: %s", scope)
	}

	query := fmt.Sprintf(`
		WITH params AS (
			SELECT $1::timestamptz AS range_start,
			       $2::timestamptz AS range_end,
			       $3::bigint AS step_seconds,
			       $4::int AS local_shift_minutes
		),
		source AS (
			SELECT cr.endpoint_id,
			       cr.status,
			       cr.latency_ms,
			       cr.error_message,
			       cr.checked_at,
			       %s AS bucket_start
			FROM check_results cr
			JOIN params p ON TRUE
			%s
			WHERE %s
		),
		agg AS (
			SELECT endpoint_id,
			       bucket_start,
			       COUNT(*) AS sample_count,
			       COUNT(*) FILTER (WHERE status IN ('ok', 'degraded')) AS success_count,
			       ROUND(AVG(latency_ms) FILTER (WHERE status IN ('ok', 'degraded') AND latency_ms IS NOT NULL))::int AS latency_ms
			FROM source
			GROUP BY endpoint_id, bucket_start
		),
		latest AS (
			SELECT DISTINCT ON (endpoint_id, bucket_start)
			       endpoint_id,
			       bucket_start,
			       status
			FROM source
			ORDER BY endpoint_id, bucket_start, checked_at DESC
		),
		latest_error AS (
			SELECT DISTINCT ON (endpoint_id, bucket_start)
			       endpoint_id,
			       bucket_start,
			       error_message
			FROM source
			WHERE status NOT IN ('ok', 'degraded')
			  AND error_message IS NOT NULL
			ORDER BY endpoint_id, bucket_start, checked_at DESC
		)
		SELECT a.endpoint_id,
		       a.bucket_start,
		       l.status,
		       a.latency_ms,
		       le.error_message,
		       a.sample_count,
		       a.success_count
		FROM agg a
		JOIN latest l USING (endpoint_id, bucket_start)
		LEFT JOIN latest_error le USING (endpoint_id, bucket_start)
		ORDER BY a.endpoint_id, a.bucket_start
	`, bucketExpr, sourceJoin, strings.Join(filters, "\n\t\t\t  AND "))

	return query, args, nil
}

func historyBucketExpression(mode string) (string, error) {
	switch mode {
	case historyBucketModeRolling:
		return `to_timestamp(floor(extract(epoch FROM cr.checked_at) / p.step_seconds) * p.step_seconds)`, nil
	case historyBucketModeHalfDay:
		return `(
			date_trunc('day', (cr.checked_at AT TIME ZONE 'UTC') + make_interval(mins => p.local_shift_minutes))
			+ CASE
				WHEN EXTRACT(HOUR FROM (cr.checked_at AT TIME ZONE 'UTC') + make_interval(mins => p.local_shift_minutes)) >= 12 THEN INTERVAL '12 hours'
				ELSE INTERVAL '0 hours'
			  END
			- make_interval(mins => p.local_shift_minutes)
		) AT TIME ZONE 'UTC'`, nil
	case historyBucketModeDay:
		return `((date_trunc('day', (cr.checked_at AT TIME ZONE 'UTC') + make_interval(mins => p.local_shift_minutes)) - make_interval(mins => p.local_shift_minutes)) AT TIME ZONE 'UTC')`, nil
	default:
		return "", fmt.Errorf("unsupported history bucket mode: %s", mode)
	}
}

func scanHistoryAggregateRows(rows interface {
	Next() bool
	Scan(dest ...any) error
	Err() error
}) (map[string]map[string]historyAggregateRow, error) {
	aggregated := make(map[string]map[string]historyAggregateRow)
	for rows.Next() {
		var row historyAggregateRow
		if err := rows.Scan(
			&row.endpointID,
			&row.bucketStart,
			&row.status,
			&row.latencyMs,
			&row.errorMessage,
			&row.sampleCount,
			&row.successCount,
		); err != nil {
			return nil, err
		}

		key := historyBucketKey(row.bucketStart)
		if aggregated[row.endpointID] == nil {
			aggregated[row.endpointID] = make(map[string]historyAggregateRow)
		}
		aggregated[row.endpointID][key] = row
	}
	return aggregated, rows.Err()
}

func fillHistoryBuckets(endpointIDs []string, layout historyBucketLayout, aggregated map[string]map[string]historyAggregateRow) map[string][]models.HistoryBucket {
	result := make(map[string][]models.HistoryBucket, len(endpointIDs))
	for _, endpointID := range endpointIDs {
		endpointRows := aggregated[endpointID]
		buckets := make([]models.HistoryBucket, 0, len(layout.starts))
		for index, bucketStart := range layout.starts {
			bucketEnd := bucketStart.Add(layout.duration)
			if index == len(layout.starts)-1 {
				bucketEnd = layout.rangeEnd
			}
			bucket := models.HistoryBucket{
				Status:       "unknown",
				CheckedAt:    bucketEnd,
				BucketStart:  bucketStart,
				BucketEnd:    bucketEnd,
				SampleCount:  0,
				SuccessCount: 0,
				IsEmpty:      true,
			}

			if row, ok := endpointRows[historyBucketKey(bucketStart)]; ok {
				bucket.Status = row.status
				bucket.LatencyMs = row.latencyMs
				bucket.ErrorMessage = row.errorMessage
				bucket.SampleCount = row.sampleCount
				bucket.SuccessCount = row.successCount
				bucket.IsEmpty = false
				rate := float64(row.successCount) * 100 / float64(row.sampleCount)
				bucket.SuccessRate = &rate
			}

			buckets = append(buckets, bucket)
		}
		result[endpointID] = buckets
	}
	return result
}

func historyBucketKey(t time.Time) string {
	return t.UTC().Format(time.RFC3339)
}
