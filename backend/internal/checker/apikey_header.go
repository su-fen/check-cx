package checker

import (
	"strings"

	"github.com/check-cx/check-cx/backend/internal/models"
)

const apiKeyPlaceholder = "{APIKEY}"

func resolveAPIKeyHeaderConfig(ep models.Endpoint) (headerName string, valueTemplate string) {
	headerName = strings.TrimSpace(ep.APIKeyHeader)
	valueTemplate = ep.APIKeyValueTemplate

	// If user didn't explicitly set anything, fallback to type defaults (保持兼容旧数据).
	if headerName == "" {
		switch ep.Type {
		case "anthropic":
			headerName = "x-api-key"
			valueTemplate = apiKeyPlaceholder
		default:
			headerName = "Authorization"
			valueTemplate = "Bearer " + apiKeyPlaceholder
		}
	}

	// If header is set but template isn't, apply a reasonable default.
	if strings.TrimSpace(valueTemplate) == "" {
		if strings.EqualFold(headerName, "Authorization") {
			valueTemplate = "Bearer " + apiKeyPlaceholder
		} else {
			valueTemplate = apiKeyPlaceholder
		}
	}

	return headerName, valueTemplate
}

func renderAPIKeyTemplate(valueTemplate string, apiKey string) string {
	if strings.Contains(valueTemplate, apiKeyPlaceholder) {
		return strings.ReplaceAll(valueTemplate, apiKeyPlaceholder, apiKey)
	}
	// If placeholder is missing, treat the template as a prefix.
	return valueTemplate + apiKey
}

func applyAPIKeyHeader(headers map[string]string, ep models.Endpoint) map[string]string {
	if strings.TrimSpace(ep.APIKey) == "" {
		return headers
	}

	headerName, valueTemplate := resolveAPIKeyHeaderConfig(ep)
	headerName = strings.TrimSpace(headerName)
	if headerName == "" {
		return headers
	}

	value := strings.TrimSpace(renderAPIKeyTemplate(valueTemplate, ep.APIKey))
	if value == "" {
		return headers
	}

	headers[headerName] = value
	return headers
}
