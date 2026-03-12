package db

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type RequestHeaderGroup struct {
	Name          string          `json:"name"`
	RequestHeader json.RawMessage `json:"request_header"`
	CreatedAt     time.Time       `json:"created_at"`
	UpdatedAt     time.Time       `json:"updated_at"`
}

type MetadataGroup struct {
	Name      string          `json:"name"`
	Metadata  json.RawMessage `json:"metadata"`
	CreatedAt time.Time       `json:"created_at"`
	UpdatedAt time.Time       `json:"updated_at"`
}

func ListRequestHeaderGroups(ctx context.Context, pool *pgxpool.Pool) ([]RequestHeaderGroup, error) {
	rows, err := pool.Query(ctx, `
		SELECT name, request_header, created_at, updated_at
		FROM request_header_groups
		ORDER BY name
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []RequestHeaderGroup
	for rows.Next() {
		var g RequestHeaderGroup
		if err := rows.Scan(&g.Name, &g.RequestHeader, &g.CreatedAt, &g.UpdatedAt); err != nil {
			return nil, err
		}
		result = append(result, g)
	}
	return result, rows.Err()
}

func CreateRequestHeaderGroup(ctx context.Context, pool *pgxpool.Pool, name string, requestHeader json.RawMessage) error {
	ct, err := pool.Exec(ctx, `
		INSERT INTO request_header_groups (name, request_header)
		VALUES ($1, COALESCE($2, '{}'::jsonb))
		ON CONFLICT (name) DO NOTHING
	`, name, requestHeader)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return fmt.Errorf("request_header_group %q already exists", name)
	}
	return nil
}

func UpdateRequestHeaderGroup(ctx context.Context, pool *pgxpool.Pool, name string, requestHeader json.RawMessage) error {
	ct, err := pool.Exec(ctx, `
		UPDATE request_header_groups
		SET request_header = COALESCE($2, '{}'::jsonb),
		    updated_at = NOW()
		WHERE name = $1
	`, name, requestHeader)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return fmt.Errorf("request_header_group %q not found", name)
	}
	return nil
}

func DeleteRequestHeaderGroup(ctx context.Context, pool *pgxpool.Pool, name string) error {
	_, err := pool.Exec(ctx, `DELETE FROM request_header_groups WHERE name = $1`, name)
	return err
}

func RequestHeaderGroupExists(ctx context.Context, pool *pgxpool.Pool, name string) (bool, error) {
	var exists bool
	err := pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM request_header_groups WHERE name = $1)`, name).Scan(&exists)
	if err != nil {
		return false, err
	}
	return exists, nil
}

func EnsureRequestHeaderGroupsExist(ctx context.Context, pool *pgxpool.Pool, names []string) (created int, err error) {
	for _, name := range names {
		if name == "" {
			continue
		}
		ct, err := pool.Exec(ctx, `
			INSERT INTO request_header_groups (name)
			VALUES ($1)
			ON CONFLICT (name) DO NOTHING
		`, name)
		if err != nil {
			return created, err
		}
		created += int(ct.RowsAffected())
	}
	return created, nil
}

func ListMetadataGroups(ctx context.Context, pool *pgxpool.Pool) ([]MetadataGroup, error) {
	rows, err := pool.Query(ctx, `
		SELECT name, metadata, created_at, updated_at
		FROM metadata_groups
		ORDER BY name
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []MetadataGroup
	for rows.Next() {
		var g MetadataGroup
		if err := rows.Scan(&g.Name, &g.Metadata, &g.CreatedAt, &g.UpdatedAt); err != nil {
			return nil, err
		}
		result = append(result, g)
	}
	return result, rows.Err()
}

func CreateMetadataGroup(ctx context.Context, pool *pgxpool.Pool, name string, metadata json.RawMessage) error {
	ct, err := pool.Exec(ctx, `
		INSERT INTO metadata_groups (name, metadata)
		VALUES ($1, COALESCE($2, '{}'::jsonb))
		ON CONFLICT (name) DO NOTHING
	`, name, metadata)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return fmt.Errorf("metadata_group %q already exists", name)
	}
	return nil
}

func UpdateMetadataGroup(ctx context.Context, pool *pgxpool.Pool, name string, metadata json.RawMessage) error {
	ct, err := pool.Exec(ctx, `
		UPDATE metadata_groups
		SET metadata = COALESCE($2, '{}'::jsonb),
		    updated_at = NOW()
		WHERE name = $1
	`, name, metadata)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return fmt.Errorf("metadata_group %q not found", name)
	}
	return nil
}

func DeleteMetadataGroup(ctx context.Context, pool *pgxpool.Pool, name string) error {
	_, err := pool.Exec(ctx, `DELETE FROM metadata_groups WHERE name = $1`, name)
	return err
}

func MetadataGroupExists(ctx context.Context, pool *pgxpool.Pool, name string) (bool, error) {
	var exists bool
	err := pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM metadata_groups WHERE name = $1)`, name).Scan(&exists)
	if err != nil {
		return false, err
	}
	return exists, nil
}

func EnsureMetadataGroupsExist(ctx context.Context, pool *pgxpool.Pool, names []string) (created int, err error) {
	for _, name := range names {
		if name == "" {
			continue
		}
		ct, err := pool.Exec(ctx, `
			INSERT INTO metadata_groups (name)
			VALUES ($1)
			ON CONFLICT (name) DO NOTHING
		`, name)
		if err != nil {
			return created, err
		}
		created += int(ct.RowsAffected())
	}
	return created, nil
}
