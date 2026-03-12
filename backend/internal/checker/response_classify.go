package checker

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/check-cx/check-cx/backend/internal/models"
)

type apiError struct {
	Message string
	Type    string
	Code    string
}

const maxStoredResponseBodyRunes = 4000

func parseJSONObject(body []byte) (map[string]any, bool) {
	body = bytes.TrimSpace(body)
	if len(body) == 0 {
		return nil, false
	}
	if obj, ok := parseRawJSONObject(body); ok {
		return obj, true
	}
	return parseEventStreamJSONObject(body)
}

func parseRawJSONObject(body []byte) (map[string]any, bool) {
	body = bytes.TrimSpace(body)
	if len(body) == 0 {
		return nil, false
	}
	var obj map[string]any
	if err := json.Unmarshal(body, &obj); err != nil {
		return nil, false
	}
	if obj == nil {
		return nil, false
	}
	return obj, true
}

func parseEventStreamJSONObject(body []byte) (map[string]any, bool) {
	events := extractEventStreamObjects(body)
	if len(events) == 0 {
		return nil, false
	}

	for i := len(events) - 1; i >= 0; i-- {
		obj := events[i]
		if nested, ok := nestedStreamObject(obj); ok {
			if _, ok := extractAPIError(nested); ok {
				return nested, true
			}
			if isSuccessPayload(nested) {
				return nested, true
			}
		}
		if _, ok := extractAPIError(obj); ok {
			return obj, true
		}
		if isSuccessPayload(obj) {
			return obj, true
		}
	}

	var firstChoices []any
	var firstOutput []any
	var textParts []string

	for _, obj := range events {
		if firstChoices == nil {
			if choices, ok := obj["choices"].([]any); ok && len(choices) > 0 {
				firstChoices = choices
			}
		}
		if firstOutput == nil {
			if output, ok := obj["output"].([]any); ok && len(output) > 0 {
				firstOutput = output
			}
		}
		if nested, ok := nestedStreamObject(obj); ok {
			if firstChoices == nil {
				if choices, ok := nested["choices"].([]any); ok && len(choices) > 0 {
					firstChoices = choices
				}
			}
			if firstOutput == nil {
				if output, ok := nested["output"].([]any); ok && len(output) > 0 {
					firstOutput = output
				}
			}
		}
		if text := extractStreamText(obj); text != "" {
			textParts = append(textParts, text)
		}
	}

	if len(firstOutput) > 0 {
		return map[string]any{"output": firstOutput}, true
	}
	if len(firstChoices) > 0 {
		return map[string]any{"choices": firstChoices}, true
	}
	if len(textParts) > 0 {
		text := strings.TrimSpace(strings.Join(textParts, ""))
		if text != "" {
			return map[string]any{
				"output_text": text,
				"content":     []any{map[string]any{"type": "text", "text": text}},
			}, true
		}
	}

	return nil, false
}

func extractEventStreamObjects(body []byte) []map[string]any {
	var result []map[string]any
	var dataLines []string
	flush := func() {
		if len(dataLines) == 0 {
			return
		}
		payload := strings.TrimSpace(strings.Join(dataLines, "\n"))
		dataLines = dataLines[:0]
		if payload == "" || payload == "[DONE]" {
			return
		}
		if obj, ok := parseRawJSONObject([]byte(payload)); ok {
			result = append(result, obj)
		}
	}

	for _, rawLine := range bytes.Split(body, []byte("\n")) {
		line := strings.TrimRight(string(rawLine), "\r")
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			flush()
			continue
		}
		if strings.HasPrefix(trimmed, ":") {
			continue
		}
		if strings.HasPrefix(trimmed, "data:") {
			dataLines = append(dataLines, strings.TrimSpace(strings.TrimPrefix(trimmed, "data:")))
		}
	}
	flush()
	return result
}

func nestedStreamObject(obj map[string]any) (map[string]any, bool) {
	for _, key := range []string{"response", "message"} {
		if nested, ok := obj[key].(map[string]any); ok && nested != nil {
			return nested, true
		}
	}
	return nil, false
}

func isSuccessPayload(obj map[string]any) bool {
	if obj == nil {
		return false
	}
	if hasArrayField(obj, "choices") || hasArrayField(obj, "output") || hasArrayField(obj, "content") {
		return true
	}
	return strings.TrimSpace(toString(obj["output_text"])) != ""
}

func extractStreamText(obj map[string]any) string {
	if obj == nil {
		return ""
	}
	if text := strings.TrimSpace(toString(obj["output_text"])); text != "" {
		return text
	}
	if text := strings.TrimSpace(toString(obj["text"])); text != "" {
		return text
	}
	if text := strings.TrimSpace(toString(obj["delta"])); text != "" {
		return text
	}
	if deltaObj, ok := obj["delta"].(map[string]any); ok {
		if text := strings.TrimSpace(toString(deltaObj["text"])); text != "" {
			return text
		}
	}
	if nested, ok := nestedStreamObject(obj); ok {
		if text := strings.TrimSpace(toString(nested["output_text"])); text != "" {
			return text
		}
	}
	return ""
}

func extractAPIError(obj map[string]any) (apiError, bool) {
	if obj == nil {
		return apiError{}, false
	}

	if t, ok := obj["type"].(string); ok && strings.EqualFold(t, "error") {
		if eObj, ok := obj["error"].(map[string]any); ok {
			return apiError{
				Message: toString(eObj["message"]),
				Type:    toString(eObj["type"]),
				Code:    toString(eObj["code"]),
			}, true
		}
	}

	if raw, ok := obj["error"]; ok && raw != nil {
		switch v := raw.(type) {
		case string:
			msg := strings.TrimSpace(v)
			if msg == "" {
				msg = toString(obj["message"])
			}
			if msg == "" {
				msg = "error"
			}
			return apiError{Message: msg}, true
		case map[string]any:
			msg := toString(v["message"])
			if msg == "" {
				msg = toString(obj["message"])
			}
			return apiError{
				Message: msg,
				Type:    toString(v["type"]),
				Code:    toString(v["code"]),
			}, true
		}
	}

	if msg := strings.TrimSpace(toString(obj["message"])); msg != "" {
		code := strings.TrimSpace(toString(obj["code"]))
		typ := strings.TrimSpace(toString(obj["type"]))
		if code != "" || strings.Contains(strings.ToLower(msg), "error") {
			return apiError{Message: msg, Type: typ, Code: code}, true
		}
	}

	return apiError{}, false
}

func classifyStatus(statusCode int, apiErr apiError) string {
	switch {
	case statusCode == 401 || statusCode == 403:
		return "auth_error"
	case statusCode == 429:
		return "rate_limited"
	case statusCode == 404:
		return "not_found"
	case statusCode >= 500 && statusCode <= 599:
		return "upstream_error"
	}

	combined := strings.ToLower(strings.TrimSpace(apiErr.Type + " " + apiErr.Code + " " + apiErr.Message))
	switch {
	case strings.Contains(combined, "auth") || strings.Contains(combined, "unauthorized") || strings.Contains(combined, "invalid_api_key"):
		return "auth_error"
	case strings.Contains(combined, "rate") || strings.Contains(combined, "quota") || strings.Contains(combined, "too many"):
		return "rate_limited"
	}

	if statusCode >= 400 && statusCode <= 499 {
		return "bad_request"
	}
	return "bad_response"
}

func formatAPIError(statusCode int, apiErr apiError, body []byte) string {
	msg := strings.TrimSpace(apiErr.Message)
	if msg == "" {
		msg = strings.TrimSpace(string(bytes.TrimSpace(body)))
	}
	msg = strings.ReplaceAll(msg, "\n", " ")
	msg = strings.ReplaceAll(msg, "\r", " ")
	msg = strings.TrimSpace(msg)
	if len(msg) > 240 {
		msg = msg[:240] + "…"
	}
	if msg == "" {
		return fmt.Sprintf("unexpected response (status=%d)", statusCode)
	}
	return fmt.Sprintf("status=%d: %s", statusCode, msg)
}

func normalizeResponseBody(body []byte) *string {
	body = bytes.TrimSpace(body)
	if len(body) == 0 {
		return nil
	}

	var pretty bytes.Buffer
	if err := json.Indent(&pretty, body, "", "  "); err == nil {
		body = pretty.Bytes()
	}

	msg := strings.TrimSpace(string(body))
	if msg == "" {
		return nil
	}

	runes := []rune(msg)
	if len(runes) > maxStoredResponseBodyRunes {
		msg = string(runes[:maxStoredResponseBodyRunes]) + "\n…(truncated)"
	}

	return &msg
}

func setCheckFailure(result *models.CheckResult, status string, msg string, body []byte) {
	result.Status = status
	result.ErrorMessage = &msg
	result.ResponseBody = normalizeResponseBody(body)
}

func toString(v any) string {
	switch t := v.(type) {
	case string:
		return t
	case fmt.Stringer:
		return t.String()
	default:
		return ""
	}
}

func hasArrayField(obj map[string]any, key string) bool {
	if obj == nil {
		return false
	}
	_, ok := obj[key].([]any)
	return ok
}
