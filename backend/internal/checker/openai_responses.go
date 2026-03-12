package checker

import (
	"context"
	"fmt"

	"github.com/check-cx/check-cx/backend/internal/models"
)

// OpenAIResponsesChecker checks OpenAI Responses API endpoints.
type OpenAIResponsesChecker struct{}

func (c *OpenAIResponsesChecker) Check(ctx context.Context, ep models.Endpoint) (*models.CheckResult, error) {
	headers := map[string]string{
		"Content-Type": "application/json",
	}

	headers = applyAPIKeyHeader(headers, ep)
	headers = mergeHeaders(headers, ep.RequestHeader)
	headers["Accept"] = "application/json"

	body := map[string]interface{}{
		"model": ep.Model,
		"input": "Hi, reply with ok",
	}
	body = mergeMetadataIntoBody(body, ep.Metadata)
	body["model"] = ep.Model
	body["stream"] = false

	statusCode, latencyMs, _, respBody, err := doRequest(ctx, "POST", ep.EndpointURL, headers, body)
	if err != nil {
		return nil, fmt.Errorf("openai responses check: %w", err)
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
	if !hasArrayField(obj, "output") && toString(obj["output_text"]) == "" && !hasArrayField(obj, "choices") {
		msg := "unexpected response: missing output"
		setCheckFailure(result, "bad_response", msg, respBody)
		return result, nil
	}

	result.Status = "ok"
	return result, nil
}
