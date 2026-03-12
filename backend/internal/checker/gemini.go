package checker

import (
	"context"
	"fmt"

	"github.com/check-cx/check-cx/backend/internal/models"
)

// GeminiNativeChecker checks Gemini API endpoints using the native format.
type GeminiNativeChecker struct{}

func (c *GeminiNativeChecker) Check(ctx context.Context, ep models.Endpoint) (*models.CheckResult, error) {
	headers := map[string]string{
		"Content-Type": "application/json",
	}

	headers = applyAPIKeyHeader(headers, ep)
	headers = mergeHeaders(headers, ep.RequestHeader)

	body := map[string]interface{}{
		"contents": []map[string]interface{}{
			{
				"parts": []map[string]string{
					{"text": "Hi, reply with ok"},
				},
			},
		},
	}
	body = mergeMetadataIntoBody(body, ep.Metadata)

	statusCode, latencyMs, _, respBody, err := doRequest(ctx, "POST", ep.EndpointURL, headers, body)
	if err != nil {
		return nil, fmt.Errorf("gemini native check: %w", err)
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
	if !hasArrayField(obj, "candidates") {
		msg := "unexpected response: missing candidates"
		setCheckFailure(result, "bad_response", msg, respBody)
		return result, nil
	}

	result.Status = "ok"
	return result, nil
}

// GeminiCompatChecker checks Gemini endpoints using OpenAI-compatible format.
type GeminiCompatChecker struct{}

func (c *GeminiCompatChecker) Check(ctx context.Context, ep models.Endpoint) (*models.CheckResult, error) {
	headers := map[string]string{
		"Content-Type": "application/json",
	}

	headers = applyAPIKeyHeader(headers, ep)
	headers = mergeHeaders(headers, ep.RequestHeader)

	body := map[string]interface{}{
		"model": ep.Model,
		"messages": []map[string]string{
			{"role": "user", "content": "Hi, reply with ok"},
		},
		"max_tokens": 128,
	}
	body = mergeMetadataIntoBody(body, ep.Metadata)
	body["model"] = ep.Model

	statusCode, latencyMs, _, respBody, err := doRequest(ctx, "POST", ep.EndpointURL, headers, body)
	if err != nil {
		return nil, fmt.Errorf("gemini compat check: %w", err)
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
	if !hasArrayField(obj, "choices") {
		msg := "unexpected response: missing choices"
		setCheckFailure(result, "bad_response", msg, respBody)
		return result, nil
	}

	result.Status = "ok"
	return result, nil
}
