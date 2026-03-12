#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE'
Usage:
  bash scripts/checkcx-admin.sh maintenance-all on|off
  bash scripts/checkcx-admin.sh maintenance-group on|off "<GROUP_NAME>"
  bash scripts/checkcx-admin.sh trigger
  bash scripts/checkcx-admin.sh groups
  bash scripts/checkcx-admin.sh group-test "<GROUP_NAME>" [--keep] [--days N] [--timeout S] [--interval S]

Environment:
  ENV_FILE   Path to .env (default: .env)
  BASE_URL   Backend base URL (default: http://localhost:${PORT:-8080})

Notes:
  - Uses ADMIN_USERNAME / ADMIN_PASSWORD from ENV_FILE or current env.
  - group-test workflow: maintenance off -> trigger -> wait -> print summary -> maintenance on (unless --keep).
USAGE
}

die() {
  echo "error: $*" >&2
  exit 1
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "missing required command: $1"
}

urlencode() {
  python3 -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read().rstrip(), safe=""))'
}

load_env() {
  local env_file="${ENV_FILE:-.env}"
  if [[ -f "$env_file" ]]; then
    set -a
    # shellcheck disable=SC1090
    source "$env_file"
    set +a
  fi
}

api_base() {
  local port="${PORT:-8080}"
  local base="${BASE_URL:-http://localhost:${port}}"
  base="${base%/}"
  echo "${base}/api/v1"
}

login() {
  [[ -n "${ADMIN_USERNAME:-}" ]] || die "ADMIN_USERNAME is required (set in ENV_FILE or env)"
  [[ -n "${ADMIN_PASSWORD:-}" ]] || die "ADMIN_PASSWORD is required (set in ENV_FILE or env)"

  local base
  base="$(api_base)"

  local cookie_jar resp ok
  cookie_jar="$(mktemp)"
  resp="$(
    python3 - <<'PY' | curl -sS -c "${cookie_jar}" -X POST "${base}/auth/login" -H 'Content-Type: application/json' --data-binary @-
import os, json
print(json.dumps({"username": os.environ.get("ADMIN_USERNAME", ""), "password": os.environ.get("ADMIN_PASSWORD", "")}))
PY
  )"

  ok="$(python3 - <<'PY' <<<"$resp"
import sys, json
try:
  data = json.loads(sys.stdin.read() or "{}")
  print("1" if data.get("authenticated") else "")
except Exception:
  print("")
PY
  )"

  if [[ -z "$ok" ]]; then
    rm -f "$cookie_jar"
    die "login failed (BASE_URL=${BASE_URL:-}, response=$(echo "$resp" | head -c 160))"
  fi

  echo "$cookie_jar"
}

list_groups() {
  local base cookie_jar
  base="$(api_base)"
  cookie_jar="$(login)"
  curl -sS -b "$cookie_jar" "${base}/admin/groups" | python3 - <<'PY'
import sys, json
groups = json.load(sys.stdin) if sys.stdin.readable() else []
if not isinstance(groups, list):
  groups = []
for g in groups:
  name = (g or {}).get("name")
  if name:
    print(name)
PY
  rm -f "$cookie_jar"
}

set_group_maintenance() {
  local group_name="$1"
  local enabled="$2" # true|false

  local base cookie_jar enc
  base="$(api_base)"
  cookie_jar="$(login)"
  enc="$(printf '%s' "$group_name" | urlencode)"

  curl -sS -X PUT \
    -b "$cookie_jar" \
    -H 'Content-Type: application/json' \
    --data-binary "{\"is_maintenance\":${enabled}}" \
    "${base}/admin/groups/${enc}/maintenance" >/dev/null
  rm -f "$cookie_jar"
}

maintenance_all() {
  local enabled="$1" # true|false
  while IFS= read -r name; do
    [[ -n "$name" ]] || continue
    set_group_maintenance "$name" "$enabled"
  done < <(list_groups)
}

trigger_check() {
  local base cookie_jar
  base="$(api_base)"
  cookie_jar="$(login)"
  curl -sS -X POST -b "$cookie_jar" "${base}/admin/check/trigger" >/dev/null
  rm -f "$cookie_jar"
}

fetch_group_endpoints() {
  local group_name="$1"
  local days="$2"

  local base enc
  base="$(api_base)"
  enc="$(printf '%s' "$group_name" | urlencode)"
  curl -sS "${base}/groups/${enc}/endpoints?days=${days}"
}

wait_group_ready() {
  local group_name="$1"
  local days="$2"
  local timeout_s="$3"
  local interval_s="$4"

  local deadline
  deadline=$(( $(date +%s) + timeout_s ))
  while true; do
    local json maint
    json="$(fetch_group_endpoints "$group_name" "$days")"
    maint="$(python3 - <<'PY' <<<"$json"
import sys, json
data = sys.stdin.read() or "[]"
try:
  eps = json.loads(data)
except Exception:
  sys.stderr.write("invalid JSON from group endpoints API\n")
  sys.exit(1)
if not isinstance(eps, list):
  eps = []
print(sum(1 for e in eps if (e or {}).get("latest_status") == "maintenance"))
PY
    )"
    if [[ "${maint}" == "0" ]]; then
      return 0
    fi
    if (( $(date +%s) >= deadline )); then
      return 1
    fi
    sleep "${interval_s}"
  done
}

print_group_summary() {
  local group_name="$1"
  local days="$2"

  fetch_group_endpoints "$group_name" "$days" | python3 - <<'PY'
import sys, json
from collections import Counter
eps = json.load(sys.stdin)
if not isinstance(eps, list):
  eps = []
status = Counter((e or {}).get("latest_status") or "unknown" for e in eps)
total = len(eps)

print(f"total: {total}")
for k, v in sorted(status.items(), key=lambda kv: (-kv[1], kv[0])):
  print(f"{k}: {v}")
print("--")
for e in eps:
  if not isinstance(e, dict):
    continue
  name = e.get("name", "")
  st = e.get("latest_status") or "unknown"
  lat = e.get("latest_latency_ms")
  ping = e.get("latest_ping_ms")
  lat_s = "--" if lat is None else f"{lat}ms"
  ping_s = "--" if ping is None else f"{ping}ms"
  print(f"{st}\t{lat_s}\t{ping_s}\t{name}")
PY
}

group_test() {
  local group_name="$1"
  shift

  local keep="0"
  local days="7"
  local timeout_s="120"
  local interval_s="2"

  while [[ $# -gt 0 ]]; do
    case "$1" in
      --keep) keep="1"; shift ;;
      --days) days="${2:-}"; shift 2 ;;
      --timeout) timeout_s="${2:-}"; shift 2 ;;
      --interval) interval_s="${2:-}"; shift 2 ;;
      -h|--help) usage; exit 0 ;;
      *) die "unknown flag: $1" ;;
    esac
  done

  set_group_maintenance "$group_name" "false"
  trigger_check
  if ! wait_group_ready "$group_name" "$days" "$timeout_s" "$interval_s"; then
    echo "warning: timeout waiting for checks (group=${group_name})" >&2
  fi

  echo "== ${group_name} =="
  print_group_summary "$group_name" "$days"

  if [[ "$keep" != "1" ]]; then
    set_group_maintenance "$group_name" "true"
  fi
}

main() {
  require_cmd curl
  require_cmd python3
  load_env

  local cmd="${1:-}"
  case "$cmd" in
    maintenance-all)
      [[ $# -eq 2 ]] || die "usage: maintenance-all on|off"
      case "$2" in
        on) maintenance_all "true" ;;
        off) maintenance_all "false" ;;
        *) die "usage: maintenance-all on|off" ;;
      esac
      ;;
    maintenance-group)
      [[ $# -ge 3 ]] || die "usage: maintenance-group on|off \"<GROUP_NAME>\""
      local mode="$2"
      shift 2
      local group_name="$*"
      case "$mode" in
        on) set_group_maintenance "$group_name" "true" ;;
        off) set_group_maintenance "$group_name" "false" ;;
        *) die "usage: maintenance-group on|off \"<GROUP_NAME>\"" ;;
      esac
      ;;
    trigger)
      trigger_check
      ;;
    groups)
      list_groups
      ;;
    group-test)
      [[ $# -ge 2 ]] || die "usage: group-test \"<GROUP_NAME>\" [--keep] [--days N] [--timeout S] [--interval S]"
      local group_name="$2"
      shift 2
      group_test "$group_name" "$@"
      ;;
    -h|--help|"")
      usage
      ;;
    *)
      die "unknown command: $cmd (use --help)"
      ;;
  esac
}

main "$@"
