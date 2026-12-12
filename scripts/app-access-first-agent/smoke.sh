#!/usr/bin/env bash
# Kiểm V763 trên PostgreSQL cục bộ, dựng từ bản chụp production của V731 + live-functions.sql.
# Chạy: PGBIN=/opt/homebrew/opt/postgresql@17/bin bash scripts/app-access-first-agent/smoke.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
PGBIN=${PGBIN:-/usr/lib/postgresql/17/bin}; HERE=scripts/app-access-first-agent
MIG=migrations/migration_v763_app_access_first_agent_package.sql; RB=migrations/rollback_v763_app_access_first_agent_package.sql
DIR=$(mktemp -d /tmp/v763.XXXX); PORT=${PORT:-55763}; export LC_ALL=C
trap '"$PGBIN/pg_ctl" -D "$DIR/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
"$PGBIN/initdb" -D "$DIR/data" -U pgadmin -A trust -E UTF8 >/dev/null
"$PGBIN/pg_ctl" -D "$DIR/data" -o "-p $PORT -k $DIR -h ''" -l "$DIR/log" start -w >/dev/null
Q="$PGBIN/psql -X -q -v ON_ERROR_STOP=1 -h $DIR -p $PORT -d postgres"; P="$Q -U postgres"
$Q -U pgadmin -c "CREATE ROLE postgres LOGIN CREATEROLE NOSUPERUSER" -c "ALTER DATABASE postgres OWNER TO postgres"
node scripts/sms-auto-account-app-access/build-fixture.cjs > "$DIR/fixture.sql"
$P -f "$DIR/fixture.sql" >/dev/null; $P -f migrations/migration_v731_sms_auto_account_app_access.sql >/dev/null; $P -f $HERE/live-functions.sql >/dev/null
OUT="$DIR/out"; : > "$OUT"
say() { echo "$1" | tee -a "$OUT"; }
run() { $P -v phase="$1" -f $HERE/checks.sql 2>&1 | sed 's/^psql:[^ ]* *//; s/^NOTICE:  //' | tee -a "$OUT"; }
val() { $P -At -c "$1"; }
refuse() { if o=$($P -f "$1" 2>&1); then say "FAIL $2"; elif grep -qF "$3" <<<"$o"; then say "PASS $2"; else say "FAIL $2: $o"; fi; }
say "== Trước migration"; run before
# Ba tổ chức có sẵn lúc apply: A có gói mà chưa ai bật, B đã bật tay (như 2637), C chỉ có Chat.
A=$(val "SELECT t.org()"); B=$(val "SELECT t.org(1)"); C=$(val "SELECT t.org()")
for o in $A $B $C; do val "SELECT t.pkg($o,5)" >/dev/null; done
val "SELECT t.pkg($A,16)" >/dev/null; val "SELECT t.pkg($B,16)" >/dev/null
val "UPDATE public.org_staff SET is_aka_agent_enabled=true WHERE id=(SELECT max(id) FROM public.org_staff WHERE organization_id=$B)"
say "== Apply"; $P -f $MIG
[ "$(val "SELECT concat_ws(' ',t.agent($A),t.mark($A),t.agent($B),t.mark($B),t.agent($C),t.mark($C))")" = "1 admin 01 already_enabled 0 -" ] && say "PASS ba tổ chức có sẵn đúng kết quả" || say "FAIL ba tổ chức có sẵn"
run after
refuse $MIG "chạy lại khi hàm đã có: dừng" "đã có trên DB"
say "== Hai giao dịch cùng thêm gói"
D=$(val "SELECT t.org()"); val "SELECT t.pkg($D,5)" >/dev/null
$P -c "BEGIN" -c "SELECT t.pkg($D,16)" -c "SELECT pg_sleep(1)" -c "COMMIT" >/dev/null & sleep 0.3
$P -c "SELECT t.pkg($D,17)" >/dev/null; wait
[ "$(val "SELECT t.agent($D)||t.mark($D)||(SELECT count(*) FROM public.org_organization_product WHERE organization_id=$D)")" = "1admin3" ] && say "PASS hai giao dịch: bật một lần, đủ gói" || say "FAIL hai giao dịch"
say "== Khoá bị giữ lâu"
D=$(val "SELECT t.org()"); val "SELECT t.pkg($D,5)" >/dev/null
$P -c "BEGIN" -c "SELECT pg_advisory_xact_lock(hashtextextended('aka-agent-staff-management:$D',0))" -c "SELECT pg_sleep(4)" -c "COMMIT" >/dev/null & sleep 0.3
$P -c "SELECT t.pkg($D,16)" >/dev/null 2>&1; R=$(val "SELECT t.agent($D)||(SELECT count(*) FROM public.org_organization_product WHERE organization_id=$D)"); wait
[ "$R" = "02" ] && say "PASS khoá bị giữ quá 2 giây: gói vẫn ghi, bỏ qua bước bật" || say "FAIL khoá bị giữ: $R"
say "== Gỡ"; $P -f $RB; run before
$P -c "INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES('1','migration_v763_x')"; refuse $MIG "sổ đã có V763: dừng" "đã có trong sổ"
$P -c "DELETE FROM supabase_migrations.schema_migrations"
$Q -U pgadmin -c "ALTER FUNCTION private.app_access_initialize(bigint) COST 101"; refuse $MIG "hàm phụ thuộc đã đổi: dừng" "khác bản đã đọc"
$Q -U pgadmin -c "ALTER FUNCTION private.app_access_initialize(bigint) COST 100"
say "== Apply lại"; $P -f $MIG >/dev/null 2>&1; run after
echo "Tổng: $(grep -c 'PASS ' "$OUT") đạt, $(grep -c 'FAIL ' "$OUT" || true) hỏng"
! grep -qE 'FAIL |ERROR' "$OUT"
