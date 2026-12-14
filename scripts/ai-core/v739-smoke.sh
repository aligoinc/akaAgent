#!/usr/bin/env bash
# Kiểm V739 (Trung tâm AI) trên cụm PostgreSQL tạm: nền như production (pgbase-v739.sh), áp V739, chạy v739_tests.sql, áp lại bị từ
# chối, gỡ (rollback_v739) trả ràng buộc / hàm về như trước, áp lại sau khi gỡ được.
# Dùng: bash scripts/ai-core/v739-smoke.sh
set -euo pipefail
source "$(dirname "$0")/pgbase-v739.sh"
trap 'stop_pg; rm -rf "$TMP"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
base_v739
fp() { psql_ -At -c "SELECT md5(string_agg(p.oid::regprocedure::text || md5(pg_get_functiondef(p.oid)), ',' ORDER BY p.oid::regprocedure::text) || coalesce((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'auto_assistant_signal_prefs_code_check'), '')) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('public', 'private') AND p.prokind = 'f' AND p.proname !~ '^(fx_|fixture_)'"; }
BEFORE="$(fp)"
psql_ -f "$ROOT/migrations/migration_v739_ai_core.sql" >/dev/null
psql_ -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261208000000', 'migration_v739_ai_core', '{}')" >/dev/null
psql_ -f "$ROOT/scripts/ai-core/v739_tests.sql"
out="$(psql_ -f "$ROOT/migrations/migration_v739_ai_core.sql" 2>&1 || true)"
grep -q 'không chạy lại' <<<"$out" || { echo "$out" | tail -3; fail "áp lại không bị chặn"; }
echo "ok  - áp lại V739 bị chặn"
psql_ -f "$ROOT/migrations/rollback_v739_ai_core.sql" >/dev/null
psql_ -c "DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v739_ai_core'" >/dev/null
[ "$(fp)" = "$BEFORE" ] || fail "gỡ không trả hàm / ràng buộc về như trước"
[ "$(psql_ -At -c "SELECT count(*) FROM auto_system_settings WHERE key = 'ai_core.config'")" = 0 ] || fail "gỡ còn dòng thiết lập"
echo "ok  - gỡ trả hàm / ràng buộc về như trước"
psql_ -f "$ROOT/migrations/migration_v739_ai_core.sql" >/dev/null
echo "ok  - áp lại sau khi gỡ"
echo "PASS"
