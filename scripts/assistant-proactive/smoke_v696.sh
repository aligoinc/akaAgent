#!/usr/bin/env bash
# V696 (Trợ lý aka chủ động, đợt 1) trên cụm PostgreSQL tạm: nền thông báo + Trợ lý aka (pgbase.sh), áp V696, bộ kiểm hành vi,
# apply lại bị từ chối, gỡ trả đúng ràng buộc / không còn đối tượng, apply lại sau khi gỡ.
# Dùng: bash scripts/assistant-proactive/smoke_v696.sh
set -euo pipefail
source "$(dirname "$0")/pgbase.sh"
trap 'stop_pg; rm -rf "$TMP"' EXIT
DIR="$ROOT/scripts/assistant-proactive"
base
CON_BEFORE="$(psql_ -At -c "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'auto_notifications_event_type_check'")"
psql_ -f "$ROOT/migrations/migration_v696_aka_assistant_proactive.sql" >/dev/null
echo "ok  - V696 applied"
out="$(psql_ -At -f "$DIR/v696_tests.sql" 2>&1)" || { echo "$out" | tail -12; echo FAIL; exit 1; }
grep -E '^(ok|==)' <<<"$out"
grep -q '^DONE$' <<<"$out" || { echo "FAIL: bộ kiểm không chạy hết"; exit 1; }
n="$(grep -c '^ok' <<<"$out")"
echo "($n ca)"
psql_ -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261130999999', 'migration_v696_aka_assistant_proactive', '{}')" >/dev/null
if psql_ -f "$ROOT/migrations/migration_v696_aka_assistant_proactive.sql" >/dev/null 2>&1; then echo "FAIL: apply lại không bị từ chối"; exit 1; fi
echo "ok  - apply lại bị từ chối"
psql_ -f "$ROOT/migrations/rollback_v696_aka_assistant_proactive.sql" >/dev/null
[ "$(psql_ -At -c "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'auto_notifications_event_type_check'")" = "$CON_BEFORE" ] \
  || { echo "FAIL: gỡ không trả đúng ràng buộc"; exit 1; }
[ "$(psql_ -At -c "SELECT count(*) FROM pg_proc WHERE proname LIKE 'aka_agent_proactive%' OR proname = 'aka_agent_control_assistant_proactive'")" = 0 ] \
  || { echo "FAIL: còn hàm"; exit 1; }
[ "$(psql_ -At -c "SELECT (to_regclass('private.auto_assistant_signals') IS NULL)::text || (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_aka_agent_proactive_divert')")" = "true0" ] \
  || { echo "FAIL: còn bảng / trigger"; exit 1; }
[ "$(psql_ -At -c "SELECT count(*) FROM auto_notifications WHERE event_type NOT IN ('campaign.status_changed','account.status_changed','report.scheduled','data_group.membership_changed','system.test','system.verify_email','package.expiring','assistant.result','report.morning')")" = 0 ] \
  || { echo "FAIL: còn thông báo loại mới"; exit 1; }
echo "ok  - gỡ: ràng buộc như trước, không còn hàm / bảng / trigger / thông báo mới"
psql_ -c "DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v696_aka_assistant_proactive'" >/dev/null
psql_ -f "$ROOT/migrations/migration_v696_aka_assistant_proactive.sql" >/dev/null
echo "ok  - apply lại sau khi gỡ"
echo PASS
