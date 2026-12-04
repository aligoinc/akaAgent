#!/bin/bash
# Kiểm cục bộ các file apply V717 bằng job pg_cron (migrations/snapshots/engine-claim-cost-v717/*.sql) trên PG17 với pg_cron giả
# (cron.job / job_run_details / schedule / alter_job / unschedule), như scripts/log-retention-bench/p1-cron-local-test.sh của V714.
# Cách chạy: SOCK_PARENT=<thư mục có đường ngắn> bash scripts/engine-claim-cost/v717-cron-local-test.sh   (PGBIN mặc định postgresql@17)
set -u
W=$(cd "$(dirname "$0")/../../migrations/snapshots/engine-claim-cost-v717" && pwd) || exit 1
PGBIN=${PGBIN:-/opt/homebrew/opt/postgresql@17/bin}
D=$(mktemp -d "${SOCK_PARENT:-/tmp}/v717c.XXXX") || exit 1
export LC_ALL=C PGCLIENTENCODING=UTF8
$PGBIN/initdb -D $D/data -U postgres -A trust --encoding=UTF8 --locale=C >/dev/null || exit 1
$PGBIN/pg_ctl -D $D/data -o "-k $D -c listen_addresses='' -c statement_timeout=120000" -l $D/log start -w >/dev/null || exit 1
trap '$PGBIN/pg_ctl -D $D/data stop -m fast >/dev/null; rm -rf $D' EXIT
P() { $PGBIN/psql -h $D -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
Q() { P -At -c "$1"; }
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
create table public.auto_campaign_details(id bigserial primary key, account_id bigint, action_code text, created_at timestamptz not null default now(), status text);
create table public.auto_campaign_input_data(id bigserial primary key, campaign_id bigint, status text default 'chờ xử lý', is_delete boolean default false, schedule timestamptz);
insert into auto_campaign_details(account_id, action_code) select g % 50, 'zalo_message_stranger' from generate_series(1, 5000) g;
insert into auto_campaign_input_data(campaign_id, status) select g % 20, case when g % 3 = 0 then 'hoàn thành' else 'chờ xử lý' end from generate_series(1, 5000) g;
alter role postgres set search_path = "$user", public, extensions;
SQL
cfg() { Q "select array_to_string(setconfig,' | ') from pg_db_role_setting where setrole='postgres'::regrole and setdatabase=0"; }
BASE=$(cfg)

run_part() {  # $1 = p1 | p2, $2 = tên job, $3 = tên chỉ mục
  echo "== $1: đường chuẩn (job bắt đầu, bước 2 thấy và trả cấu hình, bước 3 xoá job) =="
  # Một giao dịch giữ khoá ghi 15 giây để CIC phải chờ (giống lúc job đang dựng trên bảng lớn).
  ( P -c "begin; lock table public.auto_campaign_details, public.auto_campaign_input_data in row exclusive mode; select pg_sleep(15); commit;" >/dev/null ) &
  sleep 1
  P -f $W/$1-cron-1-start.sql >/dev/null || { echo "FAIL $1 bước 1"; fail=$((fail+1)); return; }
  ok "$1 A1 role postgres có statement_timeout=0 sau bước 1" "$(cfg)" "$BASE | statement_timeout=0"
  CMD=$(Q "select command from cron.job where jobname='$2'")
  ( P -At -c "show statement_timeout" -c "$CMD" > $D/job-$1.out 2>&1 ) &
  JOBPID=$!
  sleep 1
  OUT=$(P -At -F '|' -f $W/cron-2-restore.sql)
  echo "   bước 2: $OUT"
  ok "$1 A2 bước 2 thấy job đã bắt đầu" "$(echo "$OUT" | cut -d'|' -f1)" "true"
  ok "$1 A3 cấu hình role về như cũ" "$(cfg)" "$BASE"
  ok "$1 A4 job đã tắt" "$(Q "select active from cron.job where jobname='$2'")" "f"
  ok "$1 A5 phiên mới sau bước 2 có statement_timeout 2min" "$(Q 'show statement_timeout')" "2min"
  P -f $W/cron-3-finish.sql > $D/finish-early.out 2>&1 && { echo "FAIL $1 bước 3 chạy được khi CIC còn chạy"; fail=$((fail+1)); } || ok "$1 A6 bước 3 chặn khi lệnh dựng còn chạy" "$(grep -c 'vẫn đang chạy' $D/finish-early.out)" "1"
  wait $JOBPID
  ok "$1 A7 phiên job có statement_timeout 0" "$(head -1 $D/job-$1.out)" "0"
  ok "$1 A8 chỉ mục hợp lệ" "$(Q "select indisvalid from pg_index where indexrelid='public.$3'::regclass")" "t"
  wait
  OUT3=$(P -At -F '|' -f $W/cron-3-finish.sql | grep "$3")
  ok "$1 A9 bước 3 báo hợp lệ" "$(echo "$OUT3" | cut -d'|' -f3)" "hợp lệ"
  ok "$1 A10 bước 3 xoá job" "$(Q "select count(*) from cron.job where jobname='$2'")" "0"
  ok "$1 A11 bước 3 không tự ghi sổ" "$(Q "select count(*) from supabase_migrations.schema_migrations")" "0"
  P -f $W/$1-cron-1-start.sql >/dev/null 2>&1 && { echo "FAIL $1 bước 1 chạy lại khi đã có chỉ mục"; fail=$((fail+1)); } || ok "$1 A12 bước 1 chặn khi đã có chỉ mục" "$(cfg)" "$BASE"
}
run_part p1 aka-v717-p1-index idx_campaign_details_account_action_created_v717
run_part p2 aka-v717-p2-index idx_campaign_input_data_pending_head_v717
ok "định nghĩa p2 đúng như postflight của migration" "$(Q "select pg_get_indexdef('public.idx_campaign_input_data_pending_head_v717'::regclass)")" \
  "CREATE INDEX idx_campaign_input_data_pending_head_v717 ON public.auto_campaign_input_data USING btree (campaign_id, ((id + 0))) WHERE ((status = 'chờ xử lý'::text) AND (COALESCE(is_delete, false) = false))"

echo "== B. job không bắt đầu: bước 2 chờ hết ~25 giây rồi vẫn trả cấu hình; dự phòng chạy lại được =="
Q "drop index public.idx_campaign_details_account_action_created_v717" >/dev/null
P -f $W/p1-cron-1-start.sql >/dev/null || { echo "FAIL bước 1 (B)"; exit 1; }
T0=$(date +%s); OUT=$(P -At -F '|' -f $W/cron-2-restore.sql); T1=$(date +%s)
echo "   bước 2: $OUT (mất $((T1-T0)) giây)"
ok "B1 started=false" "$(echo "$OUT" | cut -d'|' -f1)" "false"
ok "B2 cấu hình role về như cũ" "$(cfg)" "$BASE"
ok "B3 job đã tắt" "$(Q "select active from cron.job where jobname='aka-v717-p1-index'")" "f"
Q "alter role postgres set statement_timeout = 0" >/dev/null; Q "update cron.job set active = true" >/dev/null
P -f $W/cron-emergency-restore.sql >/dev/null && P -f $W/cron-emergency-restore.sql >/dev/null
ok "B4 dự phòng trả cấu hình (chạy 2 lần)" "$(cfg)" "$BASE"
ok "B5 dự phòng tắt job" "$(Q "select active from cron.job where jobname='aka-v717-p1-index'")" "f"
OUT3=$(P -At -F '|' -f $W/cron-3-finish.sql | grep idx_campaign_details_account_action_created_v717)
ok "B6 bước 3 không xoá job khi chưa có chỉ mục" "$(Q "select count(*) from cron.job where jobname='aka-v717-p1-index'")" "1"

echo "== C. job báo lỗi: bước 2 thoát sớm =="
Q "select cron.unschedule('aka-v717-p1-index')" >/dev/null
P -f $W/p1-cron-1-start.sql >/dev/null || { echo "FAIL bước 1 (C)"; exit 1; }
Q "insert into cron.job_run_details(jobid, status, return_message) select jobid, 'failed', 'ERROR: giả lập lỗi' from cron.job where jobname='aka-v717-p1-index'" >/dev/null
T0=$(date +%s); OUT=$(P -At -F '|' -f $W/cron-2-restore.sql); T1=$(date +%s)
ok "C1 thấy lỗi của job" "$(echo "$OUT" | cut -d'|' -f2)" "ERROR: giả lập lỗi"
ok "C2 thoát sớm (< 5 giây)" "$([ $((T1-T0)) -lt 5 ] && echo yes || echo no)" "yes"
ok "C3 cấu hình role về như cũ" "$(cfg)" "$BASE"

echo "XONG: $pass đạt, $fail hỏng"
[ $fail -eq 0 ]
