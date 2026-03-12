package api

import (
	"io/fs"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/jackc/pgx/v5/pgxpool"

	backend "github.com/check-cx/check-cx/backend"
	"github.com/check-cx/check-cx/backend/internal/auth"
	"github.com/check-cx/check-cx/backend/internal/config"
	"github.com/check-cx/check-cx/backend/internal/scheduler"
	"github.com/check-cx/check-cx/backend/internal/sse"
)

// NewRouter creates the HTTP router with all routes.
func NewRouter(pool *pgxpool.Pool, broker *sse.Broker, cfg *config.Config, sched *scheduler.Scheduler) http.Handler {
	r := chi.NewRouter()

	initHistoryHTTPCache(cfg)

	// Middleware
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(middleware.RealIP)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   []string{"*"},
		AllowedMethods:   []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type"},
		ExposedHeaders:   []string{"Link"},
		AllowCredentials: false,
		MaxAge:           300,
	}))

	// Public API routes
	r.Route("/api/v1", func(r chi.Router) {
		r.Get("/groups", getGroupsHandler(pool))
		r.Get("/groups/{name}", getGroupDetailHandler(pool))
		r.Get("/groups/{name}/history", getGroupHistoryHandler(pool))
		r.Get("/groups/{name}/endpoints", getGroupEndpointsHandler(pool))
		r.Get("/endpoints", getAllEndpointsHandler(pool))
		r.Get("/endpoints/{id}/history", getEndpointHistoryHandler(pool))
		r.Get("/endpoint-histories", getAllEndpointHistoriesHandler(pool))
		r.Get("/site-settings", getPublicSiteSettingsHandler(pool))
		r.Get("/announcement", getPublicAnnouncementHandler(pool))
		r.Get("/stats", getStatsHandler(pool))
		r.Get("/events", sseHandler(broker))

		// Auth
		r.Get("/auth/bootstrap", authBootstrapHandler(pool))
		r.Get("/auth/admin-path/validate", authAdminPathValidateHandler(pool))
		r.Post("/auth/setup", authSetupHandler(pool, cfg.JWTSecret))
		r.Post("/auth/login", authLoginHandler(pool, cfg.JWTSecret))
		r.Post("/auth/logout", auth.LogoutHandler())
		r.With(auth.JWTMiddleware(cfg.JWTSecret)).Get("/auth/verify", auth.VerifyHandler())

		// Admin routes (JWT protected)
		r.Route("/admin", func(r chi.Router) {
			r.Use(auth.JWTMiddleware(cfg.JWTSecret))

			r.Get("/settings", adminGetSettingsHandler(pool))
			r.Put("/settings", adminUpdateSettingsHandler(pool, sched))

			r.Get("/groups", adminGetGroupsHandler(pool))
			r.Post("/groups", adminCreateGroupHandler(pool))
			r.Put("/groups/order", adminUpdateGroupOrderHandler(pool))
			r.Put("/groups/{name}", adminUpdateGroupHandler(pool))
			r.Put("/groups/{name}/maintenance", adminSetGroupMaintenanceHandler(pool))
			r.Delete("/groups/{name}/history", adminClearGroupHistoryHandler(pool))
			r.Delete("/groups/{name}", adminDeleteGroupHandler(pool))
			r.Delete("/history", adminClearAllHistoryHandler(pool))
			r.Put("/maintenance", adminSetAllMaintenanceHandler(pool))

			r.Get("/endpoints", adminGetEndpointsHandler(pool))
			r.Post("/endpoints", adminCreateEndpointHandler(pool))
			r.Put("/endpoints/{id}", adminUpdateEndpointHandler(pool))
			r.Delete("/endpoints/{id}", adminDeleteEndpointHandler(pool))
			r.Put("/endpoints/{id}/toggle", adminToggleEndpointHandler(pool))
			r.Put("/endpoints/{id}/maintenance", adminSetMaintenanceHandler(pool))

			r.Get("/request-header-groups", adminListRequestHeaderGroupsHandler(pool))
			r.Post("/request-header-groups", adminCreateRequestHeaderGroupHandler(pool))
			r.Put("/request-header-groups/{name}", adminUpdateRequestHeaderGroupHandler(pool))
			r.Delete("/request-header-groups/{name}", adminDeleteRequestHeaderGroupHandler(pool))

			r.Get("/metadata-groups", adminListMetadataGroupsHandler(pool))
			r.Post("/metadata-groups", adminCreateMetadataGroupHandler(pool))
			r.Put("/metadata-groups/{name}", adminUpdateMetadataGroupHandler(pool))
			r.Delete("/metadata-groups/{name}", adminDeleteMetadataGroupHandler(pool))

			r.Post("/check/trigger", adminTriggerCheckHandler(sched))
			r.Post("/check/trigger/{id}", adminTriggerSingleCheckHandler(pool, sched, broker))

			r.Post("/import", adminImportHandler(pool))
			r.Get("/export", adminExportHandler(pool))
		})
	})

	// Static file serving with SPA fallback
	frontendFS, err := fs.Sub(backend.FrontendFS, "frontend_dist")
	if err == nil {
		fileServer := http.FileServer(http.FS(frontendFS))
		r.Handle("/*", spaHandler(frontendFS, fileServer))
	}

	return r
}

// spaHandler serves static files and falls back to index.html for SPA routing.
func spaHandler(fsys fs.FS, fileServer http.Handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		path := r.URL.Path
		if path == "/" {
			path = "index.html"
		} else if len(path) > 0 && path[0] == '/' {
			path = path[1:]
		}

		// Try to open the file
		f, err := fsys.Open(path)
		if err != nil {
			// File not found - serve index.html for SPA
			r.URL.Path = "/"
			fileServer.ServeHTTP(w, r)
			return
		}
		f.Close()

		fileServer.ServeHTTP(w, r)
	}
}
