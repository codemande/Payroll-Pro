#!/usr/bin/env bash
# Builds the images, starts the demo with docker compose and checks that it really works end to end through the
# web container (the same address a browser uses): health, the page, sign-in, data, read-only demo and origin check.
# Needs Docker with the compose plugin and curl. CI runs this too.
#
#   bash docker/smoke-test.sh            (uses port 18080; override with WEB_PORT=...)
set -euo pipefail
cd "$(dirname "$0")/.."

export WEB_PORT="${WEB_PORT:-18080}"
export COMPOSE_PROJECT_NAME="payroll-pro-smoke"
base="http://127.0.0.1:${WEB_PORT}"
jar="$(mktemp)"

cleanup() {
  code=$?
  if [ "$code" -ne 0 ]; then
    echo "---- smoke test FAILED (exit $code). Container logs: ----"
    docker compose logs --no-color --tail=80 || true
  fi
  docker compose down --volumes --remove-orphans >/dev/null 2>&1 || true
  rm -f "$jar"
  exit "$code"
}
trap cleanup EXIT

pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; exit 1; }
expect_contains() { # name, text, needle
  case "$2" in *"$3"*) pass "$1" ;; *) echo "got: $2"; fail "$1 (expected to contain: $3)" ;; esac
}

echo "Building and starting the demo (docker compose up --wait) ..."
docker compose up -d --build --wait --wait-timeout 240

expect_contains "web health" "$(curl -fsS "$base/healthz")" "ok"
expect_contains "API health through nginx (demo mode)" "$(curl -fsS "$base/api/health")" '"mode":"demo"'
expect_contains "the page is served" "$(curl -fsS "$base/")" '<div id="root">'
expect_contains "unknown paths fall back to the app (SPA routing)" "$(curl -fsS "$base/employees")" '<div id="root">'

login="$(curl -fsS -c "$jar" -H "Origin: $base" -H 'Content-Type: application/json' \
  -d '{"email":"admin@payrollpro.example","password":"Demo-Pass-123"}' "$base/api/auth/login")"
expect_contains "admin can sign in" "$login" "Login successful"

me="$(curl -fsS -b "$jar" -H "Origin: $base" "$base/api/auth/me")"
expect_contains "the demo has three companies" "$me" '"currency":"JPY"'
expect_contains "the demo has a naira company" "$me" '"currency":"NGN"'
# with several companies the active one is named in X-Company-Id (the first company in the list)
company_id="$(printf '%s' "$me" | sed -n 's/.*"companies":\[{"id":"\([0-9a-f-]*\)".*/\1/p')"
[ -n "$company_id" ] && pass "found the first company id" || fail "could not read a company id from /api/auth/me"

status="$(curl -s -o /dev/null -w '%{http_code}' -b "$jar" -H "Origin: $base" "$base/api/employees")"
[ "$status" = "400" ] && pass "several companies: the request must name one (400)" || fail "no company header returned $status"
status="$(curl -s -o /dev/null -w '%{http_code}' -b "$jar" -H "Origin: $base" -H 'X-Company-Id: 00000000-0000-4000-8000-000000000000' "$base/api/employees")"
[ "$status" = "403" ] && pass "a company the login is not in is refused (403)" || fail "unknown company returned $status"

employees="$(curl -fsS -b "$jar" -H "Origin: $base" -H "X-Company-Id: $company_id" "$base/api/employees?limit=3")"
expect_contains "demo employees exist" "$employees" "EMP-1001"
runs="$(curl -fsS -b "$jar" -H "Origin: $base" -H "X-Company-Id: $company_id" "$base/api/payroll/runs")"
expect_contains "locked payroll runs exist" "$runs" '"status":"locked"'

status="$(curl -s -o /dev/null -w '%{http_code}' -H 'Origin: http://evil.example' -H 'Content-Type: application/json' \
  -d '{"email":"x","password":"y"}' "$base/api/auth/login")"
[ "$status" = "403" ] && pass "a request from another website is refused (403)" || fail "origin check returned $status"

viewer_jar="$(mktemp)"
curl -fsS -c "$viewer_jar" -X POST -H "Origin: $base" "$base/api/auth/demo" >/dev/null
status="$(curl -s -o /dev/null -w '%{http_code}' -b "$viewer_jar" -H "Origin: $base" -H 'Content-Type: application/json' \
  -H "X-Company-Id: $company_id" -d '{"title":"Nope","department":"Nope"}' "$base/api/positions")"
rm -f "$viewer_jar"
[ "$status" = "403" ] && pass "the read-only demo cannot change data (403)" || fail "viewer write returned $status"

echo "All Docker smoke checks passed."
