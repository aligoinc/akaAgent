#!/usr/bin/env bash
# Một vòng kiểm thử trang "Quản trị Trợ lý aka" (SqlServerDashboard) với V739 thật trên cụm PostgreSQL tạm (locale C.utf8 cho tìm có dấu):
# sinh dữ liệu theo hạt giống (mẫu nội bộ đã che nếu có + dữ liệu cố tình sai), gọi API thật, so đáp án độc lập, in bảng kết quả.
# Dùng: DASHBOARD_REPO=<SqlServerDashboard> bash scripts/ai-core/dashboard-vong.sh <seed> [mẫu.json] [báo_cáo.json]
set -euo pipefail
: "${DASHBOARD_REPO:?Thiếu DASHBOARD_REPO}"
SEED="${1:?Thiếu hạt giống}"
export NOTIFY_PG_PORT="${NOTIFY_PG_PORT:-55741}" NOTIFY_PG_LOCALE="${NOTIFY_PG_LOCALE:-C.utf8}"
source "$(dirname "$0")/pgbase-v739.sh"
trap 'stop_pg; rm -rf "$TMP"' EXIT
base_v739
psql_ -f "$ROOT/migrations/migration_v739_ai_core.sql" >/dev/null
cd "$DASHBOARD_REPO"
AI_CORE_E2E_HOST="$TMP" AI_CORE_E2E_PORT="$PORT" VONG_SEED="$SEED" VONG_MAU="${2:-}" VONG_OUT="${3:-/tmp/vong-$SEED.json}" \
  npx tsx --tsconfig tsconfig.json server/test-support/tro-ly-aka-quan-tri-vong.ts
