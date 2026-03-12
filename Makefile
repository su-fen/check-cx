.PHONY: dev-frontend dev-backend build build-frontend build-backend clean \
	maintenance-all-on maintenance-all-off maintenance-group-on maintenance-group-off \
	check-trigger group-test list-groups

dev-frontend:
	cd frontend && npm run dev

dev-backend:
	cd backend && go run ./cmd/server

build: build-frontend build-backend

build-frontend:
	cd frontend && npm ci && npm run build

build-backend: build-frontend
	mkdir -p backend/frontend_dist
	cp -r frontend/dist/* backend/frontend_dist/
	cd backend && go build -o ../bin/check-cx ./cmd/server

clean:
	rm -rf bin/ frontend/dist/ backend/frontend_dist/

list-groups:
	bash scripts/checkcx-admin.sh groups

maintenance-all-on:
	bash scripts/checkcx-admin.sh maintenance-all on

maintenance-all-off:
	bash scripts/checkcx-admin.sh maintenance-all off

maintenance-group-on:
	@test -n "$(GROUP)" || (echo "GROUP is required, e.g. make $@ GROUP='Cubence'" && exit 1)
	bash scripts/checkcx-admin.sh maintenance-group on "$(GROUP)"

maintenance-group-off:
	@test -n "$(GROUP)" || (echo "GROUP is required, e.g. make $@ GROUP='Cubence'" && exit 1)
	bash scripts/checkcx-admin.sh maintenance-group off "$(GROUP)"

check-trigger:
	bash scripts/checkcx-admin.sh trigger

group-test:
	@test -n "$(GROUP)" || (echo "GROUP is required, e.g. make $@ GROUP='Cubence'" && exit 1)
	bash scripts/checkcx-admin.sh group-test "$(GROUP)" $(ARGS)
