package db

import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"
)

func PruneCheckResults(ctx context.Context, pool *pgxpool.Pool, retentionDays int) (int64, error) {
	if retentionDays <= 0 {
		return 0, nil
	}
	ct, err := pool.Exec(ctx, `
		DELETE FROM check_results
		WHERE checked_at < NOW() - make_interval(days => $1)
	`, retentionDays)
	if err != nil {
		return 0, err
	}
	return ct.RowsAffected(), nil
}

// ClearGroupCheckResults deletes all check history for endpoints under a group.
func ClearGroupCheckResults(ctx context.Context, pool *pgxpool.Pool, groupName string) (int64, error) {
	ct, err := pool.Exec(ctx, `
		DELETE FROM check_results cr
		USING endpoints e
		WHERE cr.endpoint_id = e.id
		  AND e.group_name = $1
	`, groupName)
	if err != nil {
		return 0, err
	}
	return ct.RowsAffected(), nil
}

// ClearAllCheckResults deletes all check history records.
func ClearAllCheckResults(ctx context.Context, pool *pgxpool.Pool) (int64, error) {
	ct, err := pool.Exec(ctx, `DELETE FROM check_results`)
	if err != nil {
		return 0, err
	}
	return ct.RowsAffected(), nil
}
