package db

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// GroupInfo represents a group for admin listing.
type GroupInfo struct {
	Name         string `json:"name"`
	Tag          string `json:"tag"`
	WebsiteURL   string `json:"website_url"`
	DisplayOrder int    `json:"display_order"`
}

// GroupSummary represents aggregated status for a group.
type GroupSummary struct {
	GroupName        string `json:"group_name"`
	Tag              string `json:"tag"`
	WebsiteURL       string `json:"website_url"`
	TotalCount       int    `json:"total_count"`
	OkCount          int    `json:"ok_count"`
	ErrorCount       int    `json:"error_count"`
	MaintenanceCount int    `json:"maintenance_count"`
}

const groupSummaryBaseQuery = `
	SELECT g.name, g.tag, g.website_url,
	       COUNT(e.id) as total_count,
	       COUNT(e.id) FILTER (WHERE e.is_maintenance IS NOT TRUE AND lr.status IN ('ok', 'degraded')) as ok_count,
	       COUNT(e.id) FILTER (WHERE e.is_maintenance IS NOT TRUE AND (lr.status NOT IN ('ok', 'degraded', 'maintenance') OR lr.status IS NULL)) as error_count,
	       COUNT(e.id) FILTER (WHERE e.is_maintenance = true OR lr.status = 'maintenance') as maintenance_count
	FROM groups g
	LEFT JOIN endpoints e ON e.group_name = g.name AND e.enabled = true
	LEFT JOIN LATERAL (
		SELECT status FROM check_results
		WHERE endpoint_id = e.id
		ORDER BY checked_at DESC LIMIT 1
	) lr ON true
`

// GetGroupSummaries returns aggregated endpoint status per group.
func GetGroupSummaries(ctx context.Context, pool *pgxpool.Pool) ([]GroupSummary, error) {
	rows, err := pool.Query(ctx, groupSummaryBaseQuery+`
		GROUP BY g.name, g.tag, g.website_url, g.display_order
		ORDER BY g.display_order, g.name
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var summaries []GroupSummary
	for rows.Next() {
		var s GroupSummary
		if err := rows.Scan(&s.GroupName, &s.Tag, &s.WebsiteURL, &s.TotalCount, &s.OkCount, &s.ErrorCount, &s.MaintenanceCount); err != nil {
			return nil, err
		}
		summaries = append(summaries, s)
	}
	return summaries, rows.Err()
}

// GetGroupSummary returns aggregated endpoint status for a single group.
func GetGroupSummary(ctx context.Context, pool *pgxpool.Pool, name string) (*GroupSummary, error) {
	row := pool.QueryRow(ctx, groupSummaryBaseQuery+`
		WHERE g.name = $1
		GROUP BY g.name, g.tag, g.website_url, g.display_order
	`, name)

	var summary GroupSummary
	if err := row.Scan(
		&summary.GroupName,
		&summary.Tag,
		&summary.WebsiteURL,
		&summary.TotalCount,
		&summary.OkCount,
		&summary.ErrorCount,
		&summary.MaintenanceCount,
	); err != nil {
		if err == pgx.ErrNoRows {
			return nil, nil
		}
		return nil, err
	}

	return &summary, nil
}

// CreateGroup creates a new group.
func CreateGroup(ctx context.Context, pool *pgxpool.Pool, name, tag, websiteURL string) error {
	_, err := pool.Exec(ctx, `
		INSERT INTO groups (name, tag, website_url) VALUES ($1, $2, $3)
		ON CONFLICT (name) DO UPDATE SET tag = EXCLUDED.tag, website_url = EXCLUDED.website_url
	`, name, tag, websiteURL)
	return err
}

// UpdateGroup updates a group's tag.
func UpdateGroup(ctx context.Context, pool *pgxpool.Pool, name, tag, websiteURL string) error {
	ct, err := pool.Exec(ctx, `UPDATE groups SET tag = $2, website_url = $3 WHERE name = $1`, name, tag, websiteURL)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return fmt.Errorf("group %q not found", name)
	}
	return nil
}

// SetGroupDisplayOrders updates groups' display_order based on the given ordered list.
// The first group in the slice will have display_order = 0, second = 1, etc.
func SetGroupDisplayOrders(ctx context.Context, pool *pgxpool.Pool, orderedNames []string) error {
	if len(orderedNames) == 0 {
		return nil
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	for i, name := range orderedNames {
		ct, err := tx.Exec(ctx, `UPDATE groups SET display_order = $2 WHERE name = $1`, name, i)
		if err != nil {
			return err
		}
		if ct.RowsAffected() == 0 {
			return fmt.Errorf("group %q not found", name)
		}
	}

	return tx.Commit(ctx)
}

// DeleteGroup deletes a group and all endpoints under it.
func DeleteGroup(ctx context.Context, pool *pgxpool.Pool, name string) (int64, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx)

	deletedEndpoints, err := tx.Exec(ctx, `DELETE FROM endpoints WHERE group_name = $1`, name)
	if err != nil {
		return 0, err
	}

	if _, err := tx.Exec(ctx, `DELETE FROM groups WHERE name = $1`, name); err != nil {
		return 0, err
	}

	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}

	return deletedEndpoints.RowsAffected(), nil
}

// GetAllGroups returns all groups for admin.
func GetAllGroups(ctx context.Context, pool *pgxpool.Pool) ([]GroupInfo, error) {
	rows, err := pool.Query(ctx, `SELECT name, tag, website_url, display_order FROM groups ORDER BY display_order, name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var groups []GroupInfo
	for rows.Next() {
		var g GroupInfo
		if err := rows.Scan(&g.Name, &g.Tag, &g.WebsiteURL, &g.DisplayOrder); err != nil {
			return nil, err
		}
		groups = append(groups, g)
	}
	return groups, rows.Err()
}

// EnsureGroupsExist creates groups from endpoint data if they don't exist.
func EnsureGroupsExist(ctx context.Context, pool *pgxpool.Pool, groupNames []string) error {
	for _, name := range groupNames {
		_, err := pool.Exec(ctx, `
			INSERT INTO groups (name) VALUES ($1)
			ON CONFLICT (name) DO NOTHING
		`, name)
		if err != nil {
			return fmt.Errorf("ensure group %q: %w", name, err)
		}
	}
	return nil
}
