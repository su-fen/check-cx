package checker

import (
	"context"
	"fmt"

	"github.com/check-cx/check-cx/backend/internal/jsonutil"
	"github.com/check-cx/check-cx/backend/internal/models"
)

// AnthropicChecker checks Anthropic API endpoints.
type AnthropicChecker struct{}

func (c *AnthropicChecker) Check(ctx context.Context, ep models.Endpoint) (*models.CheckResult, error) {
	headers := map[string]string{
		"Content-Type":      "application/json",
		"anthropic-version": "2023-06-01",
	}

	headers = applyAPIKeyHeader(headers, ep)
	headers = mergeHeaders(headers, ep.RequestHeader)

	metaMap, _ := jsonutil.ParseJSONObject(ep.Metadata)
	if metaMap != nil {
		if v, ok := metaMap["anthropic-beta"]; ok {
			headers["anthropic-beta"] = fmt.Sprintf("%v", v)
			delete(metaMap, "anthropic-beta")
		}
	}

	body := map[string]interface{}{
		"model":      ep.Model,
		"max_tokens": 128,
		"messages": []map[string]string{
			{"role": "user", "content": "Hi, reply with ok"},
		},
	}
	if metaMap != nil {
		merged := jsonutil.DeepMerge(body, metaMap)
		if m, ok := merged.(map[string]any); ok {
			body = m
		}
	}
	body["model"] = ep.Model

	statusCode, latencyMs, _, respBody, err := doRequest(ctx, "POST", ep.EndpointURL, headers, body)
	if err != nil {
		return nil, fmt.Errorf("anthropic check: %w", err)
	}

	result := &models.CheckResult{
		EndpointID: ep.ID,
		StatusCode: &statusCode,
		LatencyMs:  &latencyMs,
	}

	if statusCode < 200 || statusCode >= 300 {
		status := classifyStatus(statusCode, apiError{})
		obj, ok := parseJSONObject(respBody)
		if ok {
			if apiErr, ok := extractAPIError(obj); ok {
				status = classifyStatus(statusCode, apiErr)
				msg := formatAPIError(statusCode, apiErr, respBody)
				setCheckFailure(result, status, msg, respBody)
				return result, nil
			}
		}
		msg := fmt.Sprintf("unexpected status code: %d", statusCode)
		setCheckFailure(result, status, msg, respBody)
		return result, nil
	}

	obj, ok := parseJSONObject(respBody)
	if !ok {
		msg := "unexpected response: invalid JSON"
		setCheckFailure(result, "bad_response", msg, respBody)
		return result, nil
	}
	if apiErr, ok := extractAPIError(obj); ok {
		status := classifyStatus(statusCode, apiErr)
		msg := formatAPIError(statusCode, apiErr, respBody)
		setCheckFailure(result, status, msg, respBody)
		return result, nil
	}
	if !hasArrayField(obj, "content") {
		msg := "unexpected response: missing content"
		setCheckFailure(result, "bad_response", msg, respBody)
		return result, nil
	}

	result.Status = "ok"
	return result, nil
}
