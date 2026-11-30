#!/usr/bin/env bash
# CI / LOCAL TEST ONLY: run the browser journeys, the accessibility scan and the performance budget against the local
# stand-in (an imitation of Supabase), never against a real Supabase project.
#
#   bash scripts/dev/ci-e2e.sh
#
# Needs: Postgres 16 reachable at DATABASE_ADMIN_URL (default 127.0.0.1:54329, user postgres, trust auth) and Playwright's Chromium.
# Phases:
#   A. database WITHOUT migration 009  -> journeys, accessibility scan, then Lighthouse (the database must be up while Lighthouse runs)
#   B. database WITH migration 009     -> admin approves the exact version of a listing (journey 4)
#   C. a PRODUCTION build (NEXT_PUBLIC_APP_ENV=production) -> no banner, open to search engines (production-mode journey)
# The app has an in-memory rate limiter, so it is restarted between scripts to stop one script's traffic from blocking the next.
# Logs go to /tmp/claude-0 (CI uploads that folder if the job fails).
set -uo pipefail
cd "$(dirname "$0")/../.."
mkdir -p /tmp/claude-0
export DATABASE_ADMIN_URL="${DATABASE_ADMIN_URL:-postgres://postgres@127.0.0.1:54329/postgres}"
export DATABASE_URL="${DATABASE_URL:-postgres://postgres@127.0.0.1:54329/studojob_local}"

failed=0
summary=()

fresh_db() {
  node scripts/dev/local-db.mjs --proposed --seed "$@" >/tmp/claude-0/local-db.log 2>&1 || { echo "database setup failed:"; tail -20 /tmp/claude-0/local-db.log; exit 1; }
}
start_standin() {
  pkill -f local-supabase.mjs 2>/dev/null || true
  sleep 1
  nohup node scripts/dev/local-supabase.mjs >/tmp/claude-0/ns.log 2>&1 &
  for _ in $(seq 1 30); do curl -s localhost:54331/__health >/dev/null && return 0; sleep 1; done
  echo "stand-in did not start:"; tail -20 /tmp/claude-0/ns.log; exit 1
}
restart_app() { bash scripts/dev/run-local.sh --no-build >/dev/null || { echo "app did not start"; exit 1; }; }
journey() {
  local name="$1"
  echo "=== journey: $name"
  local start=$SECONDS
  node "scripts/dev/e2e/$name.mjs"
  local rc=$?
  summary+=("$(printf '%-14s %s (%ss)' "$name" "$([ $rc -eq 0 ] && echo PASS || echo FAIL)" "$((SECONDS - start))")")
  [ $rc -ne 0 ] && failed=1
  restart_app
}

# ---- Phase A: database without migration 009 ---------------------------------------------------------------------
fresh_db
start_standin
bash scripts/dev/run-local.sh || { echo "app build or start failed"; exit 1; }   # builds once, then starts
for name in e8 signup keyboard member settings community admin-review metrics deletion audit ops a11y layout-shift marketplace open-redirect export-paging search stage4 pwa; do journey "$name"; done

if [ "${RUN_LIGHTHOUSE:-1}" = "1" ]; then
  echo "=== performance budget (Lighthouse), with the stand-in and database running"
  start=$SECONDS
  CHROME_PATH="$(node -e "console.log(require('playwright').chromium.executablePath())")" npx --yes @lhci/cli@0.14.0 autorun
  rc=$?
  summary+=("$(printf '%-14s %s (%ss)' lighthouse "$([ $rc -eq 0 ] && echo PASS || echo FAIL)" "$((SECONDS - start))")")
  [ $rc -ne 0 ] && failed=1
fi

# ---- Phase B: database with migration 009 ------------------------------------------------------------------------
fresh_db --with-009
start_standin
restart_app
journey moderation009
journey admin-review   # same screen, but Publish now goes through approve_job() with the reviewed version

# ---- Phase C: a PRODUCTION build must look like production (no banner anywhere, open to search engines) ------------------------
echo "=== production-mode build"
if NEXT_PUBLIC_APP_ENV=production bash scripts/dev/run-local.sh >/tmp/claude-0/prod-build-ci.log 2>&1; then
  journey production-mode
else
  tail -30 /tmp/claude-0/prod-build-ci.log
  summary+=("$(printf '%-14s %s' production-mode 'FAIL (build)')")
  failed=1
fi

pkill -f local-supabase.mjs 2>/dev/null || true
pkill -f "next start" 2>/dev/null || true
echo
echo "================ summary ================"
printf '%s\n' "${summary[@]}"
exit $failed
