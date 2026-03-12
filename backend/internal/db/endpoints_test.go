package db

import (
	"encoding/json"
	"testing"
)

func TestEndpointWithStatusJSONOmitsSensitiveFields(t *testing.T) {
	payload := EndpointWithStatus{
		ID:            "ep-1",
		Name:          "OpenAI Health",
		Type:          "openai",
		Model:         "gpt-5.1",
		EndpointURL:   "https://api.example.com/v1/chat/completions",
		GroupName:     "openai",
		Enabled:       true,
		IsMaintenance: false,
		LatestStatus:  "ok",
		Availability:  99.5,
		TotalChecks:   20,
		SuccessChecks: 19,
	}

	raw, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("marshal endpoint payload: %v", err)
	}

	var decoded map[string]any
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("decode endpoint payload: %v", err)
	}

	expectedFields := []string{
		"id",
		"name",
		"type",
		"model",
		"endpoint_url",
		"group_name",
		"enabled",
		"is_maintenance",
		"latest_status",
		"availability",
		"total_checks",
		"success_checks",
	}
	for _, field := range expectedFields {
		if _, ok := decoded[field]; !ok {
			t.Fatalf("expected public field %q to be present; payload=%s", field, raw)
		}
	}

	sensitiveFields := []string{
		"api_key",
		"api_key_header",
		"api_key_value_template",
		"request_header",
		"request_header_group",
		"metadata",
		"metadata_group",
		"created_at",
		"updated_at",
	}
	for _, field := range sensitiveFields {
		if _, ok := decoded[field]; ok {
			t.Fatalf("sensitive field %q must not be exposed; payload=%s", field, raw)
		}
	}
}
