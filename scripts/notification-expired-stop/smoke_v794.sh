#!/usr/bin/env bash
# V794 trên cụm PostgreSQL tạm (không chạm DB thật): hai hàm cục bộ phải trùng md5 bản đang chạy trên akachat 14/12/2026, áp V794,
# bộ kiểm hành vi, áp lại bị từ chối, gỡ trả đúng bản cũ, áp lại sau khi gỡ, và các chốt chặn của migration.
# Dùng: scripts/notification-expired-stop/smoke_v794.sh   (chạy bằng root thì đặt NOTIFY_PG_TMP vào thư mục user postgres đọc được)
set -euo pipefail
source "$(dirname "$0")/../notification-daily-reports/pgenv.sh"
trap 'stop_pg; rm -rf "$TMP"' EXIT
APPLY="$ROOT/migrations/migration_v794_notification_stop_when_expired.sql"
ROLLBACK="$ROOT/migrations/rollback_v794_notification_stop_when_expired.sql"
REPORTS="private.aka_agent_notification_schedule_reports(timestamp with time zone)"
FANOUT="private.aka_agent_notification_fanout(bigint)"
HELPER="private.aka_agent_notification_org_active(bigint,timestamp with time zone)"
# md5(pg_get_functiondef) đọc trên akachat 14/12/2026 (trước V794) và đích của V794.
REPORTS_OLD=c72d5b2380e374a7c6061a6b87367269; REPORTS_NEW=eb10ef5a029e74869b40d9a5502188a2
FANOUT_OLD=461b803b4ce316a214e4615679f40668;  FANOUT_NEW=a4cde0e7a12621da5e0db6c5f2ac30e8
m() { psql_ -At -c "SELECT md5(pg_get_functiondef('$1'::regprocedure))"; }
q() { psql_ -At -c "$1"; }
fail() { echo "FAIL: $*"; exit 1; }
state() { echo "$(m "$REPORTS") $(m "$FANOUT") $(q "SELECT to_regprocedure('$HELPER') IS NOT NULL") $(q "SELECT count(*) FROM auto_system_settings WHERE key LIKE 'notifications.expired%'")"; }
OLD_STATE="$REPORTS_OLD $FANOUT_OLD f 0"
NEW_STATE="$REPORTS_NEW $FANOUT_NEW t 2"
# Migration tự BEGIN/COMMIT nên lỗi giữa chừng là huỷ cả giao dịch; psql thoát khác 0.
refused() { if psql_ -f "$1" >/dev/null 2>&1; then fail "$2"; fi; }

fresh; psql_ -f "$ROOT/scripts/notification-daily-reports/v621_fixture.sql" >/dev/null 2>&1
psql_ -f "$ROOT/migrations/migration_v621_notification_daily_reports.sql" >/dev/null
[ "$(state)" = "$OLD_STATE" ] || fail "nền cục bộ khác production: $(state)"
echo "ok  - hai hàm cục bộ trước V794 = md5 production"

psql_ -f "$APPLY" >/dev/null
[ "$(state)" = "$NEW_STATE" ] || fail "sau V794: $(state)"
echo "ok  - V794 áp được, hai hàm ra đúng md5 đích"

out="$(psql_ -At -f "$ROOT/scripts/notification-expired-stop/v794_tests.sql" 2>&1)" || { echo "$out" | tail -8; fail "bộ kiểm hành vi"; }
grep -E '^(ok|==)' <<<"$out"
[ "$(grep -c '^ok' <<<"$out")" = 37 ] || { echo "$out"; fail "cần 37 ca đạt, có $(grep -c '^ok' <<<"$out")"; }

refused "$APPLY" "áp lại không bị từ chối"
[ "$(state)" = "$NEW_STATE" ] || fail "áp lại làm đổi trạng thái: $(state)"
echo "ok  - áp lại bị từ chối, không đổi gì"

psql_ -f "$ROLLBACK" >/dev/null
[ "$(state)" = "$OLD_STATE" ] || fail "gỡ không trả đúng bản cũ: $(state)"
echo "ok  - gỡ trả đúng hai hàm cũ, xoá hàm mới và hai dòng cài đặt"
refused "$ROLLBACK" "gỡ lần hai không bị từ chối"
echo "ok  - gỡ lần hai bị từ chối"

# Chốt chặn: sổ migration đã có V794.
q "INSERT INTO supabase_migrations.schema_migrations VALUES ('20991231000000', 'migration_v794_notification_stop_when_expired', '{}')" >/dev/null
refused "$APPLY" "sổ đã có V794 mà vẫn áp"
q "DELETE FROM supabase_migrations.schema_migrations WHERE version = '20991231000000'" >/dev/null
[ "$(state)" = "$OLD_STATE" ] || fail "bị từ chối vì sổ mà vẫn đổi: $(state)"
echo "ok  - sổ migration đã có V794: từ chối"

# Chốt chặn: một trong hai hàm khác bản đã đọc (ai đó sửa fanout sau 14/12) thì dừng, không để lại hàm mới hay dòng cài đặt.
q "DO \$\$ BEGIN EXECUTE replace(pg_get_functiondef('$FANOUT'::regprocedure), 'v_email_capped boolean := false;', 'v_email_capped boolean := false; -- sửa sau 14/12'); END \$\$" >/dev/null
[ "$(m "$FANOUT")" != "$FANOUT_OLD" ] || fail "không sửa được fanout để thử chốt chặn"
refused "$APPLY" "fanout khác bản đã đọc mà vẫn áp"
[ "$(m "$REPORTS") $(q "SELECT to_regprocedure('$HELPER') IS NOT NULL") $(q "SELECT count(*) FROM auto_system_settings WHERE key LIKE 'notifications.expired%'")" = "$REPORTS_OLD f 0" ] \
  || fail "bị từ chối giữa chừng mà để lại thay đổi"
echo "ok  - hàm khác bản đã đọc: từ chối, huỷ cả giao dịch (lập lịch không bị đổi dở)"
q "DO \$\$ BEGIN EXECUTE replace(pg_get_functiondef('$FANOUT'::regprocedure), ' -- sửa sau 14/12', ''); END \$\$" >/dev/null
[ "$(state)" = "$OLD_STATE" ] || fail "không trả được fanout về bản cũ: $(state)"

# Chốt chặn: đã có dòng cài đặt trùng khoá.
q "INSERT INTO auto_system_settings (key, value) VALUES ('notifications.expired_stop', 'on')" >/dev/null
refused "$APPLY" "đã có dòng cài đặt mà vẫn áp"
q "DELETE FROM auto_system_settings WHERE key = 'notifications.expired_stop'" >/dev/null
echo "ok  - đã có dòng cài đặt trùng khoá: từ chối"

psql_ -f "$APPLY" >/dev/null
[ "$(state)" = "$NEW_STATE" ] || fail "áp lại sau khi gỡ: $(state)"
[ "$(q "SELECT value FROM auto_system_settings WHERE key = 'notifications.expired_stop'")" = off ] || fail "áp lại phải để công tắc off"
echo "ok  - áp lại sau khi gỡ, công tắc lại là off"
echo "PASS V794"
