package jsonutil

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"
)

func NormalizeRawJSON(raw json.RawMessage) json.RawMessage {
	raw = json.RawMessage(bytes.TrimSpace(raw))
	if len(raw) == 0 || bytes.Equal(raw, []byte("null")) {
		return nil
	}

	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		inner := strings.TrimSpace(s)
		if inner == "" || inner == "null" {
			return nil
		}
		if json.Valid([]byte(inner)) {
			return json.RawMessage(inner)
		}
	}

	return raw
}

func ParseJSONObject(raw json.RawMessage) (map[string]any, bool) {
	raw = NormalizeRawJSON(raw)
	if raw == nil {
		return nil, false
	}

	var obj map[string]any
	if err := json.Unmarshal(raw, &obj); err != nil {
		return nil, false
	}
	if obj == nil {
		return nil, false
	}
	return obj, true
}

func DeepMerge(base any, override any) any {
	baseMap, baseOk := base.(map[string]any)
	overrideMap, overrideOk := override.(map[string]any)
	if baseOk && overrideOk {
		out := make(map[string]any, len(baseMap))
		for k, v := range baseMap {
			out[k] = v
		}
		for k, v := range overrideMap {
			if existing, ok := out[k]; ok {
				out[k] = DeepMerge(existing, v)
			} else {
				out[k] = v
			}
		}
		return out
	}
	return override
}

func DeepMergeObjects(base map[string]any, override map[string]any) map[string]any {
	if base == nil && override == nil {
		return nil
	}
	if base == nil {
		return DeepMerge(map[string]any{}, override).(map[string]any)
	}
	if override == nil {
		return DeepMerge(map[string]any{}, base).(map[string]any)
	}
	return DeepMerge(base, override).(map[string]any)
}

func DeepMergeJSONObjectRaw(baseRaw json.RawMessage, overrideRaw json.RawMessage) (json.RawMessage, error) {
	baseObj, _ := ParseJSONObject(baseRaw)
	overrideObj, _ := ParseJSONObject(overrideRaw)
	merged := DeepMergeObjects(baseObj, overrideObj)
	if merged == nil {
		return nil, nil
	}
	b, err := json.Marshal(merged)
	if err != nil {
		return nil, err
	}
	return json.RawMessage(b), nil
}

func MergeStringMapRaw(baseRaw json.RawMessage, overrideRaw json.RawMessage) (json.RawMessage, error) {
	baseObj, baseOk := ParseJSONObject(baseRaw)
	overrideObj, overrideOk := ParseJSONObject(overrideRaw)
	if !baseOk && !overrideOk {
		return nil, nil
	}

	baseMap, err := toStringMap(baseObj)
	if err != nil {
		return nil, err
	}
	overrideMap, err := toStringMap(overrideObj)
	if err != nil {
		return nil, err
	}

	out := make(map[string]string, len(baseMap)+len(overrideMap))
	for k, v := range baseMap {
		out[k] = v
	}
	for k, v := range overrideMap {
		out[k] = v
	}
	if len(out) == 0 {
		return nil, nil
	}
	b, err := json.Marshal(out)
	if err != nil {
		return nil, err
	}
	return json.RawMessage(b), nil
}

func toStringMap(obj map[string]any) (map[string]string, error) {
	if obj == nil {
		return map[string]string{}, nil
	}
	out := make(map[string]string, len(obj))
	for k, v := range obj {
		if k == "" || v == nil {
			continue
		}
		switch val := v.(type) {
		case string:
			out[k] = val
		case bool, float64:
			out[k] = fmt.Sprintf("%v", val)
		case map[string]any, []any:
			return nil, fmt.Errorf("invalid header value type for %q", k)
		default:
			out[k] = fmt.Sprintf("%v", val)
		}
	}
	return out, nil
}
