#!/usr/bin/env bash
# Nối hai phía Trung tâm AI: cổng công cụ của API Web (akaAgentWebApp apps/api/src/modules/ai-core, đường REST + MCP thật trên
# Fastify) gọi hàm aka_agent_ai_core thật (V739) trên cụm PostgreSQL tạm, dưới vai service_role. Bắt lệch tên hành động, tên
# trường, hình dạng kết quả giữa hai repo.
# Dùng: WEBAPP_REPO=<akaAgentWebApp> bash scripts/ai-core/api-e2e.sh
set -euo pipefail
: "${WEBAPP_REPO:?Thiếu WEBAPP_REPO (checkout akaAgentWebApp có apps/api/src/modules/ai-core)}"
source "$(dirname "$0")/pgbase-v739.sh"
trap 'stop_pg; rm -rf "$TMP"' EXIT
base_v739
psql_ -f "$ROOT/migrations/migration_v739_ai_core.sql" >/dev/null
psql_ -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261208000000', 'migration_v739_ai_core', '{}')" >/dev/null
psql_ -f "$ROOT/scripts/ai-core/api-e2e-seed.sql" >/dev/null
cd "$WEBAPP_REPO/apps/api"
AI_CORE_E2E_PSQL="$BIN/psql" AI_CORE_E2E_HOST="$TMP" AI_CORE_E2E_PORT="$PORT" npx tsx ../../scripts/ai-core/api-db-e2e.mts
