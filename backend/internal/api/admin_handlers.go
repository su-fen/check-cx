package api

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/check-cx/check-cx/backend/internal/db"
	"github.com/check-cx/check-cx/backend/internal/models"
	"github.com/check-cx/check-cx/backend/internal/scheduler"
	"github.com/check-cx/check-cx/backend/internal/sse"
)

// endpointRequest is used for JSON decoding since models.Endpoint has json:"-" on APIKey.
type endpointRequest struct {
	ID                  string          `json:"id"`
	Name                string          `json:"name"`
	Type                string          `json:"type"`
	Model               string          `json:"model"`
	EndpointURL         string          `json:"endpoint_url"`
	APIKey              string          `json:"api_key"`
	APIKeyHeader        string          `json:"api_key_header,omitempty"`
	APIKeyValueTemplate string          `json:"api_key_value_template,omitempty"`
	Enabled             bool            `json:"enabled"`
	IsMaintenance       bool            `json:"is_maintenance"`
	RequestHeader       json.RawMessage `json:"request_header,omitempty"`
	RequestHeaderGroup  string          `json:"request_header_group,omitempty"`
	GroupName           string          `json:"group_name"`
	Metadata            json.RawMessage `json:"metadata,omitempty"`
	MetadataGroup       string          `json:"metadata_group,omitempty"`
}

func stringPtrOrNil(s string) *string {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	return &s
}

func derefString(ptr *string) string {
	if ptr == nil {
		return ""
	}
	return *ptr
}

func (r *endpointRequest) toEndpoint() models.Endpoint {
	return models.Endpoint{
		ID:                  r.ID,
		Name:                r.Name,
		Type:                r.Type,
		Model:               r.Model,
		EndpointURL:         r.EndpointURL,
		APIKey:              r.APIKey,
		APIKeyHeader:        r.APIKeyHeader,
		APIKeyValueTemplate: r.APIKeyValueTemplate,
		Enabled:             r.Enabled,
		IsMaintenance:       r.IsMaintenance,
		RequestHeader:       r.RequestHeader,
		RequestHeaderGroup:  stringPtrOrNil(r.RequestHeaderGroup),
		GroupName:           r.GroupName,
		Metadata:            r.Metadata,
		MetadataGroup:       stringPtrOrNil(r.MetadataGroup),
	}
}

const maxImportBodyBytes = 5 << 20 // 5MB

func decodeEndpointRequests(r *http.Request) ([]endpointRequest, error) {
	contentType := r.Header.Get("Content-Type")
	if strings.HasPrefix(contentType, "multipart/form-data") {
		if err := r.ParseMultipartForm(maxImportBodyBytes); err != nil {
			return nil, err
		}
		file, _, err := r.FormFile("file")
		if err != nil {
			return nil, err
		}
		defer file.Close()

		data, err := io.ReadAll(io.LimitReader(file, maxImportBodyBytes))
		if err != nil {
			return nil, err
		}

		var endpoints []endpointRequest
		if err := json.Unmarshal(data, &endpoints); err != nil {
			return nil, err
		}
		return endpoints, nil
	}

	var endpoints []endpointRequest
	if err := json.NewDecoder(io.LimitReader(r.Body, maxImportBodyBytes)).Decode(&endpoints); err != nil {
		return nil, err
	}
	return endpoints, nil
}

// Admin group handlers

func adminGetGroupsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		groups, err := db.GetAllGroups(r.Context(), pool)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if groups == nil {
			groups = []db.GroupInfo{}
		}
		jsonResponse(w, http.StatusOK, groups)
	}
}

func adminCreateGroupHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Name       string `json:"name"`
			Tag        string `json:"tag"`
			WebsiteURL string `json:"website_url"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			jsonError(w, http.StatusBadRequest, "invalid request body")
			return
		}
		if req.Name == "" {
			jsonError(w, http.StatusBadRequest, "name is required")
			return
		}
		if req.Tag == "" {
			req.Tag = "public"
		}

		if err := db.CreateGroup(r.Context(), pool, req.Name, req.Tag, strings.TrimSpace(req.WebsiteURL)); err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		jsonResponse(w, http.StatusCreated, map[string]string{"status": "created"})
	}
}

func adminUpdateGroupOrderHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Order []string `json:"order"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			jsonError(w, http.StatusBadRequest, "invalid request body")
			return
		}
		if len(req.Order) == 0 {
			jsonError(w, http.StatusBadRequest, "order is required")
			return
		}

		seen := make(map[string]struct{}, len(req.Order))
		for _, name := range req.Order {
			if name == "" {
				jsonError(w, http.StatusBadRequest, "order contains empty group name")
				return
			}
			if _, ok := seen[name]; ok {
				jsonError(w, http.StatusBadRequest, "order contains duplicate group name")
				return
			}
			seen[name] = struct{}{}
		}

		if err := db.SetGroupDisplayOrders(r.Context(), pool, req.Order); err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		jsonResponse(w, http.StatusOK, map[string]string{"status": "updated"})
	}
}

func adminUpdateGroupHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		name := chi.URLParam(r, "name")
		var req struct {
			Tag        string `json:"tag"`
			WebsiteURL string `json:"website_url"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			jsonError(w, http.StatusBadRequest, "invalid request body")
			return
		}

		if err := db.UpdateGroup(r.Context(), pool, name, req.Tag, strings.TrimSpace(req.WebsiteURL)); err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		jsonResponse(w, http.StatusOK, map[string]string{"status": "updated"})
	}
}

func adminDeleteGroupHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		name := chi.URLParam(r, "name")
		deletedEndpoints, err := db.DeleteGroup(r.Context(), pool, name)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		purgeHistoryHTTPCache()
		jsonResponse(w, http.StatusOK, map[string]any{
			"status":            "deleted",
			"deleted_endpoints": deletedEndpoints,
		})
	}
}

func adminSetGroupMaintenanceHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		name := chi.URLParam(r, "name")
		var req struct {
			Maintenance bool `json:"is_maintenance"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			jsonError(w, http.StatusBadRequest, "invalid request body")
			return
		}

		affected, err := db.SetGroupMaintenance(r.Context(), pool, name, req.Maintenance)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		purgeHistoryHTTPCache()
		jsonResponse(w, http.StatusOK, map[string]interface{}{
			"status":   "updated",
			"affected": affected,
		})
	}
}

func adminSetAllMaintenanceHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Maintenance bool `json:"is_maintenance"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			jsonError(w, http.StatusBadRequest, "invalid request body")
			return
		}

		affected, err := db.SetAllMaintenance(r.Context(), pool, req.Maintenance)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		purgeHistoryHTTPCache()
		jsonResponse(w, http.StatusOK, map[string]interface{}{
			"status":   "updated",
			"affected": affected,
		})
	}
}

func adminClearGroupHistoryHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		name := chi.URLParam(r, "name")
		deletedLogs, err := db.ClearGroupCheckResults(r.Context(), pool, name)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		purgeHistoryHTTPCache()
		jsonResponse(w, http.StatusOK, map[string]any{
			"status":       "deleted",
			"deleted_logs": deletedLogs,
		})
	}
}

func adminClearAllHistoryHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		deletedLogs, err := db.ClearAllCheckResults(r.Context(), pool)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		purgeHistoryHTTPCache()
		jsonResponse(w, http.StatusOK, map[string]any{
			"status":       "deleted",
			"deleted_logs": deletedLogs,
		})
	}
}

// Admin endpoint handlers

func adminGetEndpointsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		endpoints, err := db.GetAllEndpoints(r.Context(), pool)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if endpoints == nil {
			endpoints = []models.Endpoint{}
		}
		// For admin, include api_key in response
		type adminEndpoint struct {
			models.Endpoint
			APIKey string `json:"api_key"`
		}
		result := make([]adminEndpoint, len(endpoints))
		for i, ep := range endpoints {
			result[i] = adminEndpoint{Endpoint: ep, APIKey: ep.APIKey}
		}
		jsonResponse(w, http.StatusOK, result)
	}
}

func adminCreateEndpointHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req endpointRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			jsonError(w, http.StatusBadRequest, "invalid request body")
			return
		}

		ep := req.toEndpoint()
		if ep.ID == "" {
			ep.ID = uuid.New().String()
		}

		if ep.RequestHeaderGroup != nil {
			exists, err := db.RequestHeaderGroupExists(r.Context(), pool, *ep.RequestHeaderGroup)
			if err != nil {
				jsonError(w, http.StatusInternalServerError, err.Error())
				return
			}
			if !exists {
				jsonError(w, http.StatusBadRequest, "request_header_group not found")
				return
			}
		}
		if ep.MetadataGroup != nil {
			exists, err := db.MetadataGroupExists(r.Context(), pool, *ep.MetadataGroup)
			if err != nil {
				jsonError(w, http.StatusInternalServerError, err.Error())
				return
			}
			if !exists {
				jsonError(w, http.StatusBadRequest, "metadata_group not found")
				return
			}
		}

		if err := db.CreateEndpoint(r.Context(), pool, &ep); err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		purgeHistoryHTTPCache()
		jsonResponse(w, http.StatusCreated, ep)
	}
}

func adminUpdateEndpointHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := chi.URLParam(r, "id")
		var req endpointRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			jsonError(w, http.StatusBadRequest, "invalid request body")
			return
		}
		ep := req.toEndpoint()
		ep.ID = id

		if ep.RequestHeaderGroup != nil {
			exists, err := db.RequestHeaderGroupExists(r.Context(), pool, *ep.RequestHeaderGroup)
			if err != nil {
				jsonError(w, http.StatusInternalServerError, err.Error())
				return
			}
			if !exists {
				jsonError(w, http.StatusBadRequest, "request_header_group not found")
				return
			}
		}
		if ep.MetadataGroup != nil {
			exists, err := db.MetadataGroupExists(r.Context(), pool, *ep.MetadataGroup)
			if err != nil {
				jsonError(w, http.StatusInternalServerError, err.Error())
				return
			}
			if !exists {
				jsonError(w, http.StatusBadRequest, "metadata_group not found")
				return
			}
		}

		if err := db.UpdateEndpoint(r.Context(), pool, &ep); err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		purgeHistoryHTTPCache()
		jsonResponse(w, http.StatusOK, ep)
	}
}

func adminDeleteEndpointHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := chi.URLParam(r, "id")
		if err := db.DeleteEndpoint(r.Context(), pool, id); err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		purgeHistoryHTTPCache()
		jsonResponse(w, http.StatusOK, map[string]string{"status": "deleted"})
	}
}

func adminToggleEndpointHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := chi.URLParam(r, "id")
		var req struct {
			Enabled bool `json:"enabled"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			jsonError(w, http.StatusBadRequest, "invalid request body")
			return
		}
		if err := db.ToggleEndpoint(r.Context(), pool, id, req.Enabled); err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		purgeHistoryHTTPCache()
		jsonResponse(w, http.StatusOK, map[string]string{"status": "updated"})
	}
}

func adminSetMaintenanceHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := chi.URLParam(r, "id")
		var req struct {
			Maintenance bool `json:"is_maintenance"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			jsonError(w, http.StatusBadRequest, "invalid request body")
			return
		}
		if err := db.SetMaintenance(r.Context(), pool, id, req.Maintenance); err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		purgeHistoryHTTPCache()
		jsonResponse(w, http.StatusOK, map[string]string{"status": "updated"})
	}
}

// Check trigger handlers

func adminTriggerCheckHandler(sched *scheduler.Scheduler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		go sched.TriggerCheck()
		jsonResponse(w, http.StatusAccepted, map[string]string{"status": "check triggered"})
	}
}

func adminTriggerSingleCheckHandler(pool *pgxpool.Pool, sched *scheduler.Scheduler, broker *sse.Broker) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := chi.URLParam(r, "id")
		ep, err := db.GetEndpointByID(r.Context(), pool, id)
		if err != nil {
			jsonError(w, http.StatusNotFound, "endpoint not found")
			return
		}

		go func() {
			ctx := context.Background()
			result := sched.RunSingleCheck(ctx, *ep)
			if result != nil {
				_ = db.InsertResult(ctx, pool, result)
				broker.Publish(models.SSEEvent{
					Type: "check_result",
					Data: result,
				})
			}
		}()

		jsonResponse(w, http.StatusAccepted, map[string]string{"status": "check triggered"})
	}
}

// Import/Export handlers

func adminImportHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		reqs, err := decodeEndpointRequests(r)
		if err != nil {
			jsonError(w, http.StatusBadRequest, "invalid import payload")
			return
		}
		if reqs == nil {
			reqs = []endpointRequest{}
		}

		now := time.Now()
		endpoints := make([]models.Endpoint, 0, len(reqs))
		for _, req := range reqs {
			ep := req.toEndpoint()
			if ep.Name == "" || ep.Type == "" || ep.Model == "" || ep.EndpointURL == "" || ep.GroupName == "" {
				jsonError(w, http.StatusBadRequest, "invalid endpoint data")
				return
			}
			if ep.ID == "" {
				ep.ID = uuid.New().String()
			} else if _, err := uuid.Parse(ep.ID); err != nil {
				jsonError(w, http.StatusBadRequest, "invalid endpoint id")
				return
			}
			if ep.CreatedAt.IsZero() {
				ep.CreatedAt = now
			}
			if ep.UpdatedAt.IsZero() {
				ep.UpdatedAt = now
			}
			endpoints = append(endpoints, ep)
		}

		if len(endpoints) == 0 {
			jsonResponse(w, http.StatusOK, map[string]interface{}{
				"status": "imported",
				"count":  0,
			})
			return
		}

		// Ensure payload groups exist (to satisfy FK constraints).
		requestHeaderGroupNames := make(map[string]struct{})
		metadataGroupNames := make(map[string]struct{})
		for _, ep := range endpoints {
			if ep.RequestHeaderGroup != nil {
				requestHeaderGroupNames[*ep.RequestHeaderGroup] = struct{}{}
			}
			if ep.MetadataGroup != nil {
				metadataGroupNames[*ep.MetadataGroup] = struct{}{}
			}
		}
		var rhNames []string
		for name := range requestHeaderGroupNames {
			rhNames = append(rhNames, name)
		}
		var mdNames []string
		for name := range metadataGroupNames {
			mdNames = append(mdNames, name)
		}
		if _, err := db.EnsureRequestHeaderGroupsExist(r.Context(), pool, rhNames); err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if _, err := db.EnsureMetadataGroupsExist(r.Context(), pool, mdNames); err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}

		// Ensure groups exist
		groupNames := db.CollectGroupNames(endpoints)
		if err := db.EnsureGroupsExist(r.Context(), pool, groupNames); err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}

		if err := db.UpsertEndpoints(r.Context(), pool, endpoints); err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		purgeHistoryHTTPCache()
		jsonResponse(w, http.StatusOK, map[string]interface{}{
			"status": "imported",
			"count":  len(endpoints),
		})
	}
}

func adminExportHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		endpoints, err := db.GetAllEndpointsForExport(r.Context(), pool)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if endpoints == nil {
			endpoints = []models.Endpoint{}
		}

		export := make([]endpointRequest, 0, len(endpoints))
		for _, ep := range endpoints {
			export = append(export, endpointRequest{
				ID:                  ep.ID,
				Name:                ep.Name,
				Type:                ep.Type,
				Model:               ep.Model,
				EndpointURL:         ep.EndpointURL,
				APIKey:              ep.APIKey,
				APIKeyHeader:        ep.APIKeyHeader,
				APIKeyValueTemplate: ep.APIKeyValueTemplate,
				Enabled:             ep.Enabled,
				IsMaintenance:       ep.IsMaintenance,
				RequestHeader:       ep.RequestHeader,
				RequestHeaderGroup:  derefString(ep.RequestHeaderGroup),
				GroupName:           ep.GroupName,
				Metadata:            ep.Metadata,
				MetadataGroup:       derefString(ep.MetadataGroup),
			})
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Content-Disposition", "attachment; filename=endpoints_export.json")
		json.NewEncoder(w).Encode(export)
	}
}

type requestHeaderGroupRequest struct {
	Name          string          `json:"name"`
	RequestHeader json.RawMessage `json:"request_header"`
}

type metadataGroupRequest struct {
	Name     string          `json:"name"`
	Metadata json.RawMessage `json:"metadata"`
}

func validateJSONObject(raw json.RawMessage) error {
	if len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	var v any
	if err := json.Unmarshal(raw, &v); err != nil {
		return err
	}
	if v == nil {
		return nil
	}
	if _, ok := v.(map[string]any); !ok {
		return fmt.Errorf("must be a JSON object")
	}
	return nil
}

func validateRequestHeaderObject(raw json.RawMessage) error {
	if len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	var v any
	if err := json.Unmarshal(raw, &v); err != nil {
		return err
	}
	if v == nil {
		return nil
	}
	obj, ok := v.(map[string]any)
	if !ok {
		return fmt.Errorf("must be a JSON object")
	}
	for k, val := range obj {
		if k == "" {
			return fmt.Errorf("header key must not be empty")
		}
		if val == nil {
			continue
		}
		if _, ok := val.(string); !ok {
			return fmt.Errorf("header value for %q must be a string", k)
		}
	}
	return nil
}

// Request header group handlers

func adminListRequestHeaderGroupsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		groups, err := db.ListRequestHeaderGroups(r.Context(), pool)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if groups == nil {
			groups = []db.RequestHeaderGroup{}
		}
		jsonResponse(w, http.StatusOK, groups)
	}
}

func adminCreateRequestHeaderGroupHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req requestHeaderGroupRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			jsonError(w, http.StatusBadRequest, "invalid request body")
			return
		}
		req.Name = strings.TrimSpace(req.Name)
		if req.Name == "" {
			jsonError(w, http.StatusBadRequest, "name is required")
			return
		}
		if err := validateRequestHeaderObject(req.RequestHeader); err != nil {
			jsonError(w, http.StatusBadRequest, "request_header must be a JSON object with string values")
			return
		}

		if err := db.CreateRequestHeaderGroup(r.Context(), pool, req.Name, req.RequestHeader); err != nil {
			if strings.Contains(err.Error(), "already exists") {
				jsonError(w, http.StatusConflict, err.Error())
				return
			}
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		jsonResponse(w, http.StatusCreated, map[string]string{"status": "created"})
	}
}

func adminUpdateRequestHeaderGroupHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimSpace(chi.URLParam(r, "name"))
		if name == "" {
			jsonError(w, http.StatusBadRequest, "name is required")
			return
		}
		var req requestHeaderGroupRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			jsonError(w, http.StatusBadRequest, "invalid request body")
			return
		}
		if err := validateRequestHeaderObject(req.RequestHeader); err != nil {
			jsonError(w, http.StatusBadRequest, "request_header must be a JSON object with string values")
			return
		}

		if err := db.UpdateRequestHeaderGroup(r.Context(), pool, name, req.RequestHeader); err != nil {
			if strings.Contains(err.Error(), "not found") {
				jsonError(w, http.StatusNotFound, err.Error())
				return
			}
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		jsonResponse(w, http.StatusOK, map[string]string{"status": "updated"})
	}
}

func adminDeleteRequestHeaderGroupHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimSpace(chi.URLParam(r, "name"))
		if name == "" {
			jsonError(w, http.StatusBadRequest, "name is required")
			return
		}
		if err := db.DeleteRequestHeaderGroup(r.Context(), pool, name); err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		jsonResponse(w, http.StatusOK, map[string]string{"status": "deleted"})
	}
}

// Metadata group handlers

func adminListMetadataGroupsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		groups, err := db.ListMetadataGroups(r.Context(), pool)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if groups == nil {
			groups = []db.MetadataGroup{}
		}
		jsonResponse(w, http.StatusOK, groups)
	}
}

func adminCreateMetadataGroupHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req metadataGroupRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			jsonError(w, http.StatusBadRequest, "invalid request body")
			return
		}
		req.Name = strings.TrimSpace(req.Name)
		if req.Name == "" {
			jsonError(w, http.StatusBadRequest, "name is required")
			return
		}
		if err := validateJSONObject(req.Metadata); err != nil {
			jsonError(w, http.StatusBadRequest, "metadata must be a JSON object")
			return
		}

		if err := db.CreateMetadataGroup(r.Context(), pool, req.Name, req.Metadata); err != nil {
			if strings.Contains(err.Error(), "already exists") {
				jsonError(w, http.StatusConflict, err.Error())
				return
			}
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		jsonResponse(w, http.StatusCreated, map[string]string{"status": "created"})
	}
}

func adminUpdateMetadataGroupHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimSpace(chi.URLParam(r, "name"))
		if name == "" {
			jsonError(w, http.StatusBadRequest, "name is required")
			return
		}
		var req metadataGroupRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			jsonError(w, http.StatusBadRequest, "invalid request body")
			return
		}
		if err := validateJSONObject(req.Metadata); err != nil {
			jsonError(w, http.StatusBadRequest, "metadata must be a JSON object")
			return
		}

		if err := db.UpdateMetadataGroup(r.Context(), pool, name, req.Metadata); err != nil {
			if strings.Contains(err.Error(), "not found") {
				jsonError(w, http.StatusNotFound, err.Error())
				return
			}
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		jsonResponse(w, http.StatusOK, map[string]string{"status": "updated"})
	}
}

func adminDeleteMetadataGroupHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimSpace(chi.URLParam(r, "name"))
		if name == "" {
			jsonError(w, http.StatusBadRequest, "name is required")
			return
		}
		if err := db.DeleteMetadataGroup(r.Context(), pool, name); err != nil {
			jsonError(w, http.StatusInternalServerError, err.Error())
			return
		}
		jsonResponse(w, http.StatusOK, map[string]string{"status": "deleted"})
	}
}
