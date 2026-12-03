#!/bin/bash
# Kiểm cục bộ 3 file migrations/snapshots/log-retention-v714/p1-cron-*.sql trên PG17 với pg_cron giả (chỉ cron.job / job_run_details /
# schedule / alter_job / unschedule). Cách chạy: SOCK_PARENT=<thư mục có đường ngắn> bash scripts/log-retention-bench/p1-cron-local-test.sh
# (đường socket Unix phải ngắn). PGBIN mặc định là postgresql@17 của Homebrew.
set -u
W=$(cd "$(dirname "$0")/../../migrations/snapshots/log-retention-v714" && pwd) || exit 1
PGBIN=${PGBIN:-/opt/homebrew/opt/postgresql@17/bin}
D=$(mktemp -d "${SOCK_PARENT:-/tmp}/p1c.XXXX") || exit 1
export LC_ALL=C
$PGBIN/initdb -D $D/data -U postgres -A trust >/dev/null || exit 1
$PGBIN/pg_ctl -D $D/data -o "-k $D -c listen_addresses='' -c statement_timeout=120000" -l $D/log start -w >/dev/null || exit 1
trap '$PGBIN/pg_ctl -D $D/data stop -m fast >/dev/null; rm -rf $D' EXIT
P() { $PGBIN/psql -h $D -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
pass=0; fail=0
ok() { if [ "$2" = "$3" ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1: got [$2] want [$3]"; fail=$((fail+1)); fi; }
P <<'SQL' || exit 1
create schema supabase_migrations; create table supabase_migrations.schema_migrations(version text primary key, name text, statements text[]);
create schema cron;
create table cron.job(jobid bigserial primary key, schedule text, command text, jobname text, active boolean default true);
create table cron.job_run_details(runid bigserial primary key, jobid bigint, status text, return_message text);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$ insert into cron.job(jobname, schedule, command) values (job_name, schedule, command) returning jobid $$;
create function cron.alter_job(job_id bigint, schedule text default null, command text default null, database text default null, username text default null, active boolean default null) returns void language sql as $$ update cron.job j set active = coalesce(alter_job.active, j.active) where j.jobid = alter_job.job_id $$;
create function cron.unschedule(job_name text) returns boolean language sql as $$ delete from cron.job where jobname = unschedule.job_name returning true $$;
create table public.auto_run_steps(id bigint primary key);
create table public.auto_campaign_run_events(id bigint primary key, run_step_id bigint references public.auto_run_steps(id) on delete set null);
insert into auto_run_steps select g from generate_series(1,1000) g;
insert into auto_campaign_run_events select g, g from generate_series(1,1000) g;
alter role postgres set search_path = "$user", public, extensions;
SQL
Q() { P -At -c "$1"; }
cfg() { Q "select array_to_string(setconfig,' | ') from pg_db_role_setting where setrole='postgres'::regrole and setdatabase=0"; }
BASE=$(cfg)
echo "== A. đường chuẩn: job bắt đầu, bước 2 thấy và trả cấu hình =="
# B giữ khoá ghi trên bảng 15 giây để CIC phải chờ (giống lúc job đang dựng).
( P -c "begin; lock table public.auto_campaign_run_events in row exclusive mode; select pg_sleep(15); commit;" >/dev/null ) &
sleep 1
P -f $W/p1-cron-1-start.sql >/dev/null || { echo "FAIL bước 1"; exit 1; }
ok "A1 role postgres có statement_timeout=0 sau bước 1" "$(cfg)" "$BASE | statement_timeout=0"
# Giả job pg_cron: phiên MỚI mở sau bước 1, in statement_timeout của phiên rồi chạy đúng lệnh của job.
CMD=$(Q "select command from cron.job where jobname='aka-v714-p1-index'")
( P -At -c "show statement_timeout" -c "$CMD" > $D/jobsession.out 2>&1 ) &
JOBPID=$!
sleep 1
OUT=$(P -At -F '|' -f $W/p1-cron-2-restore.sql)
echo "   bước 2: $OUT"
ok "A2 bước 2 thấy job đã bắt đầu" "$(echo "$OUT" | cut -d'|' -f1)" "true"
ok "A3 cấu hình role về như cũ" "$(cfg)" "$BASE"
ok "A4 job đã tắt" "$(Q "select active from cron.job where jobname='aka-v714-p1-index'")" "f"
ok "A5 phiên mới sau bước 2 có statement_timeout 2min" "$(Q 'show statement_timeout')" "2min"
wait $JOBPID
ok "A6 phiên job có statement_timeout 0" "$(head -1 $D/jobsession.out)" "0"
ok "A7 chỉ mục hợp lệ" "$(Q "select indisvalid from pg_index where indexrelid='public.idx_campaign_run_events_run_step'::regclass")" "t"
wait
echo "== B. job không bắt đầu: bước 2 chờ hết ~25 giây rồi vẫn trả cấu hình =="
Q "drop index public.idx_campaign_run_events_run_step" >/dev/null
Q "select cron.unschedule('aka-v714-p1-index')" >/dev/null
P -f $W/p1-cron-1-start.sql >/dev/null || { echo "FAIL bước 1 (B)"; exit 1; }
T0=$(date +%s); OUT=$(P -At -F '|' -f $W/p1-cron-2-restore.sql); T1=$(date +%s)
echo "   bước 2: $OUT (mất $((T1-T0)) giây)"
ok "B1 started=false" "$(echo "$OUT" | cut -d'|' -f1)" "false"
ok "B2 cấu hình role về như cũ" "$(cfg)" "$BASE"
ok "B3 job đã tắt" "$(Q "select active from cron.job where jobname='aka-v714-p1-index'")" "f"
echo "== C. job báo lỗi ngay: bước 2 thoát sớm =="
Q "select cron.unschedule('aka-v714-p1-index')" >/dev/null
P -f $W/p1-cron-1-start.sql >/dev/null || { echo "FAIL bước 1 (C)"; exit 1; }
Q "insert into cron.job_run_details(jobid, status, return_message) select jobid, 'failed', 'ERROR: lỗi giả' from cron.job where jobname='aka-v714-p1-index'" >/dev/null
T0=$(date +%s); OUT=$(P -At -F '|' -f $W/p1-cron-2-restore.sql); T1=$(date +%s)
echo "   bước 2: $OUT (mất $((T1-T0)) giây)"
ok "C1 báo lỗi của job" "$(echo "$OUT" | cut -d'|' -f2)" "ERROR: lỗi giả"
ok "C2 cấu hình role về như cũ" "$(cfg)" "$BASE"
echo "== D. dự phòng =="
Q "select cron.unschedule('aka-v714-p1-index')" >/dev/null
P -f $W/p1-cron-1-start.sql >/dev/null || { echo "FAIL bước 1 (D)"; exit 1; }
P -At -f $W/p1-cron-emergency-restore.sql >/dev/null || echo "FAIL chạy dự phòng"
ok "D1 cấu hình role về như cũ" "$(cfg)" "$BASE"
ok "D2 job đã tắt" "$(Q "select active from cron.job where jobname='aka-v714-p1-index'")" "f"
P -At -f $W/p1-cron-emergency-restore.sql >/dev/null || echo "FAIL chạy dự phòng lần 2"
ok "D3 chạy lại dự phòng vẫn đúng" "$(cfg)" "$BASE"
echo "== E. kiểm trước chặn khi đã có chỉ mục / job / role có timeout riêng =="
Q "select cron.unschedule('aka-v714-p1-index')" >/dev/null
Q "create index idx_campaign_run_events_run_step on public.auto_campaign_run_events (run_step_id)" >/dev/null
P -f $W/p1-cron-1-start.sql >/dev/null 2>&1 && R=chay || R=chan
ok "E1 đã có chỉ mục thì chặn" "$R" "chan"
ok "E2 bị chặn thì role không đổi" "$(cfg)" "$BASE"
ok "E3 bị chặn thì không có job" "$(Q "select count(*) from cron.job where jobname='aka-v714-p1-index'")" "0"
Q "drop index public.idx_campaign_run_events_run_step" >/dev/null
Q "alter role postgres set statement_timeout = '5min'" >/dev/null
P -f $W/p1-cron-1-start.sql >/dev/null 2>&1 && R=chay || R=chan
ok "E4 role đã có timeout riêng thì chặn" "$R" "chan"
Q "alter role postgres reset statement_timeout" >/dev/null
Q "select cron.schedule('aka-v714-p1-index','1 seconds','select 1')" >/dev/null
P -f $W/p1-cron-1-start.sql >/dev/null 2>&1 && R=chay || R=chan
ok "E5 đã có job cùng tên thì chặn" "$R" "chan"
echo "TỔNG: $pass đạt, $fail hỏng"
