package models

import (
	"encoding/json"
	"time"
)

// Endpoint represents a monitored API endpoint.
type Endpoint struct {
	ID                  string          `json:"id" db:"id"`
	Name                string          `json:"name" db:"name"`
	Type                string          `json:"type" db:"type"`
	Model               string          `json:"model" db:"model"`
	EndpointURL         string          `json:"endpoint_url" db:"endpoint_url"`
	APIKey              string          `json:"-" db:"api_key"`
	APIKeyHeader        string          `json:"api_key_header,omitempty" db:"api_key_header"`
	APIKeyValueTemplate string          `json:"api_key_value_template,omitempty" db:"api_key_value_template"`
	Enabled             bool            `json:"enabled" db:"enabled"`
	IsMaintenance       bool            `json:"is_maintenance" db:"is_maintenance"`
	RequestHeader       json.RawMessage `json:"request_header,omitempty" db:"request_header"`
	RequestHeaderGroup  *string         `json:"request_header_group,omitempty" db:"request_header_group"`
	GroupName           string          `json:"group_name" db:"group_name"`
	Metadata            json.RawMessage `json:"metadata,omitempty" db:"metadata"`
	MetadataGroup       *string         `json:"metadata_group,omitempty" db:"metadata_group"`
	CreatedAt           time.Time       `json:"created_at" db:"created_at"`
	UpdatedAt           time.Time       `json:"updated_at" db:"updated_at"`
}

// CheckResult represents the result of a single endpoint check.
type CheckResult struct {
	ID           string    `json:"id" db:"id"`
	EndpointID   string    `json:"endpoint_id" db:"endpoint_id"`
	Status       string    `json:"status" db:"status"`
	StatusCode   *int      `json:"status_code,omitempty" db:"status_code"`
	LatencyMs    *int      `json:"latency_ms,omitempty" db:"latency_ms"`
	PingMs       *int      `json:"ping_ms,omitempty" db:"ping_ms"`
	ErrorMessage *string   `json:"error_message,omitempty" db:"error_message"`
	ResponseBody *string   `json:"response_body,omitempty" db:"response_body"`
	CheckedAt    time.Time `json:"checked_at" db:"checked_at"`
}

type HistoryBucket struct {
	Status       string    `json:"status"`
	LatencyMs    *int      `json:"latency_ms,omitempty"`
	CheckedAt    time.Time `json:"checked_at"`
	ErrorMessage *string   `json:"error_message,omitempty"`
	ResponseBody *string   `json:"response_body,omitempty"`
	BucketStart  time.Time `json:"bucket_start"`
	BucketEnd    time.Time `json:"bucket_end"`
	SampleCount  int       `json:"sample_count"`
	SuccessCount int       `json:"success_count"`
	SuccessRate  *float64  `json:"success_rate,omitempty"`
	IsEmpty      bool      `json:"is_empty"`
}

// SSEEvent represents a server-sent event.
type SSEEvent struct {
	Type string      `json:"type"`
	Data interface{} `json:"data"`
}
