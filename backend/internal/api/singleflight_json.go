package api

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"golang.org/x/sync/singleflight"
)

const singleflightDBTimeout = 30 * time.Second

var jsonSingleflight singleflight.Group

func jsonResponseBytes(w http.ResponseWriter, status int, payload []byte) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = w.Write(payload)
}

func singleflightJSON(ctx context.Context, key string, fn func(context.Context) (any, error)) ([]byte, error) {
	ch := jsonSingleflight.DoChan(key, func() (any, error) {
		runCtx, cancel := context.WithTimeout(context.Background(), singleflightDBTimeout)
		defer cancel()

		value, err := fn(runCtx)
		if err != nil {
			return nil, err
		}
		payload, err := json.Marshal(value)
		if err != nil {
			return nil, err
		}
		return payload, nil
	})

	select {
	case result := <-ch:
		if result.Err != nil {
			return nil, result.Err
		}
		return result.Val.([]byte), nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}
