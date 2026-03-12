package checker

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

var sharedClient = &http.Client{
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

const maxResponseBytes = 1 << 20 // 1MB

// doRequest performs an HTTP request and returns the status code, latency in ms, content-type and a bounded response body.
func doRequest(ctx context.Context, method, url string, headers map[string]string, body interface{}) (statusCode int, latencyMs int, contentType string, respBody []byte, err error) {
	var reqBody io.Reader
	if body != nil {
		jsonBytes, err := json.Marshal(body)
		if err != nil {
			return 0, 0, "", nil, fmt.Errorf("marshal request body: %w", err)
		}
		reqBody = bytes.NewReader(jsonBytes)
	}

	req, err := http.NewRequestWithContext(ctx, method, url, reqBody)
	if err != nil {
		return 0, 0, "", nil, fmt.Errorf("create request: %w", err)
	}

	for k, v := range headers {
		req.Header.Set(k, v)
	}

	start := time.Now()
	resp, err := sharedClient.Do(req)
	if err != nil {
		return 0, 0, "", nil, fmt.Errorf("execute request: %w", err)
	}
	defer resp.Body.Close()

	contentType = resp.Header.Get("Content-Type")

	// Read the (bounded) response body to include error details and measure latency.
	respBody, _ = io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes+1))
	latencyMs = int(time.Since(start).Milliseconds())
	if len(respBody) > maxResponseBytes {
		respBody = respBody[:maxResponseBytes]
	}

	return resp.StatusCode, latencyMs, contentType, respBody, nil
}

// mergeHeaders merges base headers with custom headers from a JSON-encoded raw message.
func mergeHeaders(base map[string]string, requestHeader json.RawMessage) map[string]string {
	if len(requestHeader) == 0 || string(requestHeader) == "null" || string(requestHeader) == "" {
		return base
	}

	// requestHeader is a JSON string containing a JSON object, e.g. "{\"User-Agent\": \"...\"}"
	var headerStr string
	if err := json.Unmarshal(requestHeader, &headerStr); err == nil {
		// It was a JSON string; now parse the inner JSON object
		var extra map[string]string
		if err := json.Unmarshal([]byte(headerStr), &extra); err == nil {
			for k, v := range extra {
				base[k] = v
			}
			return base
		}
	}

	// Try parsing as a direct JSON object
	var extra map[string]string
	if err := json.Unmarshal(requestHeader, &extra); err == nil {
		for k, v := range extra {
			base[k] = v
		}
	}

	return base
}
