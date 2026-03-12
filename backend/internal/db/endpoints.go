package db

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/check-cx/check-cx/backend/internal/jsonutil"
	"github.com/check-cx/check-cx/backend/internal/models"
)

// EndpointWithStatus contains an endpoint and its latest check status.
type EndpointWithStatus struct {
	ID            string  `json:"id"`
	Name          string  `json:"name"`
	Type          string  `json:"type"`
	Model         string  `json:"model"`
	EndpointURL   string  `json:"endpoint_url"`
	GroupName     string  `json:"group_name"`
	Enabled       bool    `json:"enabled"`
	IsMaintenance bool    `json:"is_maintenance"`
	LatestStatus  string  `json:"latest_status"`
	LatestLatency *int    `json:"latest_latency_ms"`
	LatestPing    *int    `json:"latest_ping_ms"`
	Availability  float64 `json:"availability"`
	TotalChecks   int     `json:"total_checks"`
	SuccessChecks int     `json:"success_checks"`
}

// UpsertEndpoints batch upserts endpoints.
func UpsertEndpoints(ctx context.Context, pool *pgxpool.Pool, endpoints []models.Endpoint) error {
	if len(endpoints) == 0 {
		return nil
	}

	for _, ep := range endpoints {
		_, err := pool.Exec(ctx, `
			INSERT INTO endpoints (id, name, type, model, endpoint, api_key, api_key_header, api_key_value_template, enabled, is_maintenance,
			                       request_header, request_header_group, group_name, metadata, metadata_group,
			                       created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
			ON CONFLICT (id) DO UPDATE SET
				name = EXCLUDED.name,
				type = EXCLUDED.type,
				model = EXCLUDED.model,
				endpoint = EXCLUDED.endpoint,
				api_key = EXCLUDED.api_key,
				api_key_header = EXCLUDED.api_key_header,
				api_key_value_template = EXCLUDED.api_key_value_template,
				enabled = EXCLUDED.enabled,
				is_maintenance = EXCLUDED.is_maintenance,
				request_header = EXCLUDED.request_header,
				request_header_group = COALESCE(EXCLUDED.request_header_group, endpoints.request_header_group),
				group_name = EXCLUDED.group_name,
				metadata = EXCLUDED.metadata,
				metadata_group = COALESCE(EXCLUDED.metadata_group, endpoints.metadata_group),
				updated_at = NOW()
		`, ep.ID, ep.Name, ep.Type, ep.Model, ep.EndpointURL, ep.APIKey, ep.APIKeyHeader, ep.APIKeyValueTemplate, ep.Enabled, ep.IsMaintenance,
			ep.RequestHeader, ep.RequestHeaderGroup, ep.GroupName, ep.Metadata, ep.MetadataGroup, ep.CreatedAt, ep.UpdatedAt)
		if err != nil {
			return fmt.Errorf("upsert endpoint %s: %w", ep.ID, err)
		}
	}
	return nil
}

// GetAllEnabled returns all enabled endpoints.
func GetAllEnabled(ctx context.Context, pool *pgxpool.Pool) ([]models.Endpoint, error) {
	rows, err := pool.Query(ctx, `
		SELECT e.id, e.name, e.type, e.model, e.endpoint, e.api_key, e.api_key_header, e.api_key_value_template, e.enabled, e.is_maintenance,
		       e.request_header, e.request_header_group, rhg.request_header,
		       e.group_name,
		       e.metadata, e.metadata_group, mg.metadata,
		       e.created_at, e.updated_at
		FROM endpoints e
		LEFT JOIN request_header_groups rhg ON rhg.name = e.request_header_group
		LEFT JOIN metadata_groups mg ON mg.name = e.metadata_group
		WHERE e.enabled = true
		ORDER BY e.group_name, e.name
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var endpoints []models.Endpoint
	for rows.Next() {
		var ep models.Endpoint

		var customRequestHeader json.RawMessage
		var groupRequestHeader json.RawMessage
		var customMetadata json.RawMessage
		var groupMetadata json.RawMessage

		err := rows.Scan(
			&ep.ID, &ep.Name, &ep.Type, &ep.Model, &ep.EndpointURL, &ep.APIKey, &ep.APIKeyHeader, &ep.APIKeyValueTemplate,
			&ep.Enabled, &ep.IsMaintenance,
			&customRequestHeader, &ep.RequestHeaderGroup, &groupRequestHeader,
			&ep.GroupName,
			&customMetadata, &ep.MetadataGroup, &groupMetadata,
			&ep.CreatedAt, &ep.UpdatedAt,
		)
		if err != nil {
			return nil, err
		}

		mergedHeaders, err := jsonutil.MergeStringMapRaw(groupRequestHeader, customRequestHeader)
		if err != nil {
			mergedHeaders = jsonutil.NormalizeRawJSON(customRequestHeader)
		}
		mergedMetadata, err := jsonutil.DeepMergeJSONObjectRaw(groupMetadata, customMetadata)
		if err != nil {
			mergedMetadata = jsonutil.NormalizeRawJSON(customMetadata)
		}

		ep.RequestHeader = mergedHeaders
		ep.Metadata = mergedMetadata

		endpoints = append(endpoints, ep)
	}
	return endpoints, rows.Err()
}

// GetByGroup returns endpoints for a specific group.
func GetByGroup(ctx context.Context, pool *pgxpool.Pool, groupName string) ([]models.Endpoint, error) {
	rows, err := pool.Query(ctx, `
		SELECT id, name, type, model, endpoint, api_key, api_key_header, api_key_value_template, enabled, is_maintenance,
		       request_header, request_header_group, group_name, metadata, metadata_group, created_at, updated_at
		FROM endpoints WHERE group_name = $1 AND enabled = true
		ORDER BY name
	`, groupName)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	return scanEndpoints(rows)
}

// GetEndpointsWithStatus returns endpoints with their latest check status.
func GetEndpointsWithStatus(ctx context.Context, pool *pgxpool.Pool, groupName string, days int) ([]EndpointWithStatus, error) {
	query := `
		SELECT e.id, e.name, e.type, e.model, e.endpoint, e.group_name, e.enabled, e.is_maintenance,
		       CASE
		           WHEN e.is_maintenance = true OR lr.status = 'maintenance' THEN 'maintenance'
		           ELSE COALESCE(lr.status, 'unknown')
		       END as latest_status,
		       CASE
		           WHEN e.is_maintenance = true OR lr.status = 'maintenance' THEN NULL
		           ELSE lr.latency_ms
		       END as latest_latency,
		       CASE
		           WHEN e.is_maintenance = true OR lr.status = 'maintenance' THEN NULL
		           ELSE lr.ping_ms
		       END as latest_ping,
		       COALESCE(stats.total, 0) as total_checks,
		       COALESCE(stats.success, 0) as success_checks
		FROM endpoints e
		LEFT JOIN LATERAL (
			SELECT status, latency_ms, ping_ms
			FROM check_results
			WHERE endpoint_id = e.id
			ORDER BY checked_at DESC
			LIMIT 1
		) lr ON true
		LEFT JOIN LATERAL (
			SELECT COUNT(*) as total,
			       COUNT(*) FILTER (WHERE status IN ('ok', 'degraded')) as success
			FROM check_results
			WHERE endpoint_id = e.id
			  AND checked_at > NOW() - make_interval(days => $2)
		) stats ON true
		WHERE e.group_name = $1 AND e.enabled = true
		ORDER BY e.name
	`
	rows, err := pool.Query(ctx, query, groupName, days)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	return scanEndpointWithStatusRows(rows)
}

// GetAllEndpointsWithStatus returns all enabled endpoints with their latest check status.
func GetAllEndpointsWithStatus(ctx context.Context, pool *pgxpool.Pool, days int) ([]EndpointWithStatus, error) {
	query := `
		SELECT e.id, e.name, e.type, e.model, e.endpoint, e.group_name, e.enabled, e.is_maintenance,
		       CASE
		           WHEN e.is_maintenance = true OR lr.status = 'maintenance' THEN 'maintenance'
		           ELSE COALESCE(lr.status, 'unknown')
		       END as latest_status,
		       CASE
		           WHEN e.is_maintenance = true OR lr.status = 'maintenance' THEN NULL
		           ELSE lr.latency_ms
		       END as latest_latency,
		       CASE
		           WHEN e.is_maintenance = true OR lr.status = 'maintenance' THEN NULL
		           ELSE lr.ping_ms
		       END as latest_ping,
		       COALESCE(stats.total, 0) as total_checks,
		       COALESCE(stats.success, 0) as success_checks
		FROM endpoints e
		LEFT JOIN LATERAL (
			SELECT status, latency_ms, ping_ms
			FROM check_results
			WHERE endpoint_id = e.id
			ORDER BY checked_at DESC
			LIMIT 1
		) lr ON true
		LEFT JOIN LATERAL (
			SELECT COUNT(*) as total,
			       COUNT(*) FILTER (WHERE status IN ('ok', 'degraded')) as success
			FROM check_results
			WHERE endpoint_id = e.id
			  AND checked_at > NOW() - make_interval(days => $1)
		) stats ON true
		WHERE e.enabled = true
		ORDER BY e.group_name, e.name
	`
	rows, err := pool.Query(ctx, query, days)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	return scanEndpointWithStatusRows(rows)
}

func scanEndpointWithStatusRows(rows interface {
	Next() bool
	Scan(dest ...any) error
	Err() error
}) ([]EndpointWithStatus, error) {

	var result []EndpointWithStatus
	for rows.Next() {
		var ews EndpointWithStatus
		err := rows.Scan(
			&ews.ID, &ews.Name, &ews.Type, &ews.Model, &ews.EndpointURL, &ews.GroupName,
			&ews.Enabled, &ews.IsMaintenance,
			&ews.LatestStatus, &ews.LatestLatency, &ews.LatestPing,
			&ews.TotalChecks, &ews.SuccessChecks,
		)
		if err != nil {
			return nil, err
		}
		if ews.TotalChecks > 0 {
			ews.Availability = float64(ews.SuccessChecks) / float64(ews.TotalChecks) * 100
		}
		result = append(result, ews)
	}
	return result, rows.Err()
}

// GetEndpointByID returns a single endpoint by ID (without api_key for public use).
func GetEndpointByID(ctx context.Context, pool *pgxpool.Pool, id string) (*models.Endpoint, error) {
	var ep models.Endpoint

	var customRequestHeader json.RawMessage
	var groupRequestHeader json.RawMessage
	var customMetadata json.RawMessage
	var groupMetadata json.RawMessage

	err := pool.QueryRow(ctx, `
		SELECT e.id, e.name, e.type, e.model, e.endpoint, e.api_key, e.api_key_header, e.api_key_value_template, e.enabled, e.is_maintenance,
		       e.request_header, e.request_header_group, rhg.request_header,
		       e.group_name,
		       e.metadata, e.metadata_group, mg.metadata,
		       e.created_at, e.updated_at
		FROM endpoints e
		LEFT JOIN request_header_groups rhg ON rhg.name = e.request_header_group
		LEFT JOIN metadata_groups mg ON mg.name = e.metadata_group
		WHERE e.id = $1
	`, id).Scan(
		&ep.ID, &ep.Name, &ep.Type, &ep.Model, &ep.EndpointURL, &ep.APIKey, &ep.APIKeyHeader, &ep.APIKeyValueTemplate,
		&ep.Enabled, &ep.IsMaintenance,
		&customRequestHeader, &ep.RequestHeaderGroup, &groupRequestHeader,
		&ep.GroupName,
		&customMetadata, &ep.MetadataGroup, &groupMetadata,
		&ep.CreatedAt, &ep.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	mergedHeaders, err := jsonutil.MergeStringMapRaw(groupRequestHeader, customRequestHeader)
	if err != nil {
		mergedHeaders = jsonutil.NormalizeRawJSON(customRequestHeader)
	}
	mergedMetadata, err := jsonutil.DeepMergeJSONObjectRaw(groupMetadata, customMetadata)
	if err != nil {
		mergedMetadata = jsonutil.NormalizeRawJSON(customMetadata)
	}

	ep.RequestHeader = mergedHeaders
	ep.Metadata = mergedMetadata

	return &ep, nil
}

// CreateEndpoint inserts a new endpoint.
func CreateEndpoint(ctx context.Context, pool *pgxpool.Pool, ep *models.Endpoint) error {
	_, err := pool.Exec(ctx, `
		INSERT INTO endpoints (id, name, type, model, endpoint, api_key, api_key_header, api_key_value_template, enabled, is_maintenance,
		                       request_header, request_header_group, group_name, metadata, metadata_group, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NOW(), NOW())
	`, ep.ID, ep.Name, ep.Type, ep.Model, ep.EndpointURL, ep.APIKey, ep.APIKeyHeader, ep.APIKeyValueTemplate, ep.Enabled,
		ep.IsMaintenance, ep.RequestHeader, ep.RequestHeaderGroup, ep.GroupName, ep.Metadata, ep.MetadataGroup)
	return err
}

// UpdateEndpoint updates an existing endpoint.
func UpdateEndpoint(ctx context.Context, pool *pgxpool.Pool, ep *models.Endpoint) error {
	_, err := pool.Exec(ctx, `
		UPDATE endpoints SET name=$2, type=$3, model=$4, endpoint=$5, api_key=$6, api_key_header=$7, api_key_value_template=$8,
		       enabled=$9, is_maintenance=$10, request_header=$11, request_header_group=$12,
		       group_name=$13, metadata=$14, metadata_group=$15, updated_at=NOW()
		WHERE id = $1
	`, ep.ID, ep.Name, ep.Type, ep.Model, ep.EndpointURL, ep.APIKey, ep.APIKeyHeader, ep.APIKeyValueTemplate, ep.Enabled,
		ep.IsMaintenance, ep.RequestHeader, ep.RequestHeaderGroup, ep.GroupName, ep.Metadata, ep.MetadataGroup)
	return err
}

// DeleteEndpoint deletes an endpoint by ID.
func DeleteEndpoint(ctx context.Context, pool *pgxpool.Pool, id string) error {
	_, err := pool.Exec(ctx, `DELETE FROM endpoints WHERE id = $1`, id)
	return err
}

// ToggleEndpoint enables or disables an endpoint.
func ToggleEndpoint(ctx context.Context, pool *pgxpool.Pool, id string, enabled bool) error {
	_, err := pool.Exec(ctx, `UPDATE endpoints SET enabled = $2, updated_at = NOW() WHERE id = $1`, id, enabled)
	return err
}

// SetMaintenance sets the maintenance flag on an endpoint.
func SetMaintenance(ctx context.Context, pool *pgxpool.Pool, id string, maintenance bool) error {
	_, err := pool.Exec(ctx, `UPDATE endpoints SET is_maintenance = $2, updated_at = NOW() WHERE id = $1`, id, maintenance)
	return err
}

// SetGroupMaintenance sets the maintenance flag for all endpoints in a group.
func SetGroupMaintenance(ctx context.Context, pool *pgxpool.Pool, groupName string, maintenance bool) (int64, error) {
	ct, err := pool.Exec(ctx, `
		UPDATE endpoints
		SET is_maintenance = $2, updated_at = NOW()
		WHERE group_name = $1
	`, groupName, maintenance)
	if err != nil {
		return 0, err
	}
	return ct.RowsAffected(), nil
}

// SetAllMaintenance sets the maintenance flag for all endpoints.
func SetAllMaintenance(ctx context.Context, pool *pgxpool.Pool, maintenance bool) (int64, error) {
	ct, err := pool.Exec(ctx, `
		UPDATE endpoints
		SET is_maintenance = $1, updated_at = NOW()
	`, maintenance)
	if err != nil {
		return 0, err
	}
	return ct.RowsAffected(), nil
}

// GetAllEndpoints returns all endpoints including api_key (for admin).
func GetAllEndpoints(ctx context.Context, pool *pgxpool.Pool) ([]models.Endpoint, error) {
	rows, err := pool.Query(ctx, `
		SELECT id, name, type, model, endpoint, api_key, api_key_header, api_key_value_template, enabled, is_maintenance,
		       request_header, request_header_group, group_name, metadata, metadata_group, created_at, updated_at
		FROM endpoints ORDER BY group_name, name
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	return scanEndpoints(rows)
}

// GetAllEndpointsForExport returns all endpoints for JSON export.
func GetAllEndpointsForExport(ctx context.Context, pool *pgxpool.Pool) ([]models.Endpoint, error) {
	return GetAllEndpoints(ctx, pool)
}

// scanEndpoints is a helper to scan endpoint rows.
func scanEndpoints(rows interface {
	Next() bool
	Scan(dest ...any) error
	Err() error
}) ([]models.Endpoint, error) {
	var endpoints []models.Endpoint
	for rows.Next() {
		var ep models.Endpoint
		err := rows.Scan(&ep.ID, &ep.Name, &ep.Type, &ep.Model, &ep.EndpointURL, &ep.APIKey, &ep.APIKeyHeader, &ep.APIKeyValueTemplate,
			&ep.Enabled, &ep.IsMaintenance, &ep.RequestHeader, &ep.RequestHeaderGroup,
			&ep.GroupName, &ep.Metadata, &ep.MetadataGroup, &ep.CreatedAt, &ep.UpdatedAt)
		if err != nil {
			return nil, err
		}
		endpoints = append(endpoints, ep)
	}
	return endpoints, rows.Err()
}

// CollectGroupNames returns unique group names from a slice of endpoints.
func CollectGroupNames(endpoints []models.Endpoint) []string {
	seen := make(map[string]struct{})
	var names []string
	for _, ep := range endpoints {
		if _, ok := seen[ep.GroupName]; !ok {
			seen[ep.GroupName] = struct{}{}
			names = append(names, ep.GroupName)
		}
	}
	return names
}
