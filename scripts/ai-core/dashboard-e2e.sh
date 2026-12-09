#!/usr/bin/env bash
# Nối trang "Quản trị Trợ lý aka" của dashboard nội bộ (SqlServerDashboard server/tro-ly-aka-quan-tri.routes.ts, Express thật, quyền super
# admin thật) với aka_agent_ai_core thật (V739, các hành động admin_*) trên cụm PostgreSQL tạm, dưới vai service_role.
# Dùng: DASHBOARD_REPO=<SqlServerDashboard> bash scripts/ai-core/dashboard-e2e.sh   (dashboard cần node_modules: npm ci)
set -euo pipefail
: "${DASHBOARD_REPO:?Thiếu DASHBOARD_REPO (checkout SqlServerDashboard có server/tro-ly-aka-quan-tri.routes.ts)}"
export NOTIFY_PG_PORT="${NOTIFY_PG_PORT:-55740}"
source "$(dirname "$0")/pgbase-v739.sh"
trap 'stop_pg; rm -rf "$TMP"' EXIT
base_v739
psql_ -f "$ROOT/migrations/migration_v739_ai_core.sql" >/dev/null
psql_ -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261208000000', 'migration_v739_ai_core', '{}')" >/dev/null
psql_ -f "$ROOT/scripts/ai-core/api-e2e-seed.sql" >/dev/null
cd "$DASHBOARD_REPO"
AI_CORE_E2E_HOST="$TMP" AI_CORE_E2E_PORT="$PORT" npx tsx --tsconfig tsconfig.json --test server/test-support/tro-ly-aka-quan-tri-pg-e2e.ts
