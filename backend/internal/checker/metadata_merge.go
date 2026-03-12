package checker

import (
	"encoding/json"

	"github.com/check-cx/check-cx/backend/internal/jsonutil"
)

func mergeMetadataIntoBody(body map[string]any, metadata json.RawMessage) map[string]any {
	metaObj, ok := jsonutil.ParseJSONObject(metadata)
	if !ok {
		return body
	}
	merged := jsonutil.DeepMerge(body, metaObj)
	if m, ok := merged.(map[string]any); ok {
		return m
	}
	return body
}
