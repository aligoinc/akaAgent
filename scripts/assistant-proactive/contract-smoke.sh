#!/usr/bin/env bash
# Hợp đồng DB ↔ API / app: dựng V697 trên PG tạm, tạo đủ loại tin chủ động rồi đọc lại bằng bộ đọc thật của akaAgentWebApp.
# Dùng: WEBAPP_REPO=<akaAgentWebApp> bash scripts/assistant-proactive/contract-smoke.sh
set -euo pipefail
: "${WEBAPP_REPO:?WEBAPP_REPO}"
source "$(dirname "$0")/pgbase.sh"
trap 'stop_pg; rm -rf "$TMP"' EXIT
DIR="$ROOT/scripts/assistant-proactive"
base >/dev/null 2>&1
psql_ -f "$ROOT/migrations/migration_v697_aka_assistant_proactive.sql" >/dev/null
OUT="$TMP/contract.json"
{ sed -n '1,/^\\set QUIET 0/p' "$DIR/v697_tests.sql" | sed '$d'; cat "$DIR/contract-scenario.sql"; } | psql_ -At 2>/dev/null | grep '^{"notifications"' > "$OUT"
"$WEBAPP_REPO/node_modules/.bin/tsx" "$DIR/contract-check.mts" "$OUT"
