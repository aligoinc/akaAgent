#!/bin/bash
# Bài kiểm V714 (migrations/migration_v714_log_retention_p1_index.sql + _p2_procedure.sql và hai file gỡ) trên Postgres 17 CỤC BỘ.
#   SOCK_PARENT=/private/tmp/claude-501 bash scripts/log-retention-bench/v714-smoke.sh <thư mục làm việc>
# Dựng cụm tạm (archive bật để kiểm ngưỡng WAL), lược đồ như production + giả lập Supabase (v714-setup.sql), dữ liệu cỡ 1/500,
# apply p1 + p2 bằng psql như trên production, chạy v714-checks.sql, rồi kiểm chạy lại / gỡ / apply lại / sổ migration.
set -u
DIR=$(cd "$(dirname "$0")" && pwd); ROOT=$(cd "$DIR/../.." && pwd)
WORK=${1:?"thiếu thư mục làm việc"}; BIN=${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}; PORT=${PG_PORT:-55461}
mkdir -p "$WORK" || exit 1; WORK=$(cd "$WORK" && pwd)
SOCK=$(mktemp -d "${SOCK_PARENT:-/tmp}/lrb.XXXXXX") || exit 1
export LC_ALL=C PGCLIENTENCODING=UTF8
unset PGHOST PGPORT PGDATABASE PGUSER PGSERVICE
P() { "$BIN/psql" -h "$SOCK" -p "$PORT" -U postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
pass() { echo "PASS $*"; }
fail() { echo "FAIL $*"; exit 1; }
M="$ROOT/migrations"
rm -rf "$WORK/pgdata"
"$BIN/initdb" -D "$WORK/pgdata" -U postgres -A trust >/dev/null || exit 1
cat >> "$WORK/pgdata/postgresql.conf" <<CONF
port = $PORT
listen_addresses = ''
unix_socket_directories = '$SOCK'
wal_level = logical
archive_mode = on
archive_command = '/usr/bin/true'
CONF
"$BIN/pg_ctl" -D "$WORK/pgdata" -l "$WORK/postgres.log" -w start >/dev/null || exit 1
trap '"$BIN/pg_ctl" -D "$WORK/pgdata" -m fast stop >/dev/null 2>&1; rm -rf "$SOCK"' EXIT
grep -v '^#' "$DIR/days.csv" > "$WORK/days.clean.csv" || exit 1

P -d postgres -c "CREATE DATABASE v714" || exit 1
P -d v714 -f "$DIR/schema.sql" >/dev/null || exit 1
P -d v714 -f "$DIR/v714-setup.sql" >/dev/null 2>&1 || exit 1
for part in parents runs_steps_events ai_log logs zalo_cron finish; do
  P -d v714 -v scale=0.002 -v days_csv="$WORK/days.clean.csv" -v part=$part -f "$DIR/seed.sql" >/dev/null || fail "seed $part"
done
P -d v714 -c "VACUUM (ANALYZE)" || exit 1

P -d v714 -f "$M/migration_v714_log_retention_p1_index.sql" || fail "apply p1"
pass v714_p1_apply_postflight
P -d v714 -f "$M/migration_v714_log_retention_p2_procedure.sql" || fail "apply p2"
pass v714_p2_apply_postflight
P -d v714 -f "$M/migration_v714_log_retention_p1_index.sql" >/dev/null 2>&1 && fail "p1 chạy lại được"
pass v714_p1_khong_chay_lai
P -d v714 -f "$M/migration_v714_log_retention_p2_procedure.sql" >/dev/null 2>&1 && fail "p2 chạy lại được"
pass v714_p2_khong_chay_lai

P -d v714 -f "$DIR/v714-checks.sql" > "$WORK/v714-checks.log" 2>&1; rc=$?
grep -E 'PASS|FAIL' "$WORK/v714-checks.log"
[ $rc -eq 0 ] || fail "v714-checks.sql (xem $WORK/v714-checks.log)"

# Hai lượt cùng lúc: lượt sau thoát ngay nhờ khoá advisory, không ghi dòng tóm tắt.
P -d v714 -c "SELECT pg_advisory_lock(hashtextextended('aka_agent_log_retention', 0)), pg_sleep(3)" >/dev/null &
sleep 1
n0=$(P -d v714 -At -c "SELECT count(*) FROM private.aka_agent_log_retention_runs")
P -d v714 -c "CALL private.aka_agent_log_retention_run(2000, false)" >/dev/null 2>&1
n1=$(P -d v714 -At -c "SELECT count(*) FROM private.aka_agent_log_retention_runs")
wait
[ "$n0" = "$n1" ] && pass v714_hai_luot_cung_luc || fail "hai lượt cùng lúc ($n0 → $n1)"

P -d v714 -f "$M/rollback_v714_log_retention_p2_procedure.sql" || fail "gỡ p2"
left=$(P -d v714 -At -c "SELECT (SELECT count(*) FROM cron.job WHERE jobname = 'aka-agent-log-retention')
  + (SELECT count(*) FROM public.auto_system_settings WHERE key LIKE 'log\_retention.%')
  + (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'private' AND p.proname LIKE 'aka\_agent\_log\_retention%')
  + (CASE WHEN to_regclass('private.aka_agent_log_retention_state') IS NULL AND to_regclass('private.aka_agent_log_retention_runs') IS NULL THEN 0 ELSE 1 END)")
[ "$left" = 0 ] && pass v714_go_p2_sach || fail "gỡ p2 còn $left đối tượng"
P -d v714 -f "$M/rollback_v714_log_retention_p1_index.sql" || fail "gỡ p1"
[ "$(P -d v714 -At -c "SELECT to_regclass('public.idx_campaign_run_events_run_step') IS NULL")" = t ] && pass v714_go_p1_sach || fail "gỡ p1"
P -d v714 -f "$M/migration_v714_log_retention_p1_index.sql" >/dev/null && P -d v714 -f "$M/migration_v714_log_retention_p2_procedure.sql" >/dev/null \
  && pass v714_apply_lai_sau_khi_go || fail "apply lại sau khi gỡ"

# Sổ migration chặn chạy lại.
P -d v714 -f "$M/rollback_v714_log_retention_p2_procedure.sql" >/dev/null || fail "gỡ p2 lần 2"
P -d v714 -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261203000000', ARRAY['x'], 'migration_v714_log_retention_p2_procedure')" || exit 1
P -d v714 -f "$M/migration_v714_log_retention_p2_procedure.sql" > "$WORK/ledger.log" 2>&1 && fail "sổ migration không chặn p2"
grep -q 'đã có trong sổ migration' "$WORK/ledger.log" && pass v714_so_migration_chan_p2 || fail "lỗi lạ khi sổ chặn p2"
echo "XONG"
