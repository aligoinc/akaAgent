#!/bin/bash
# Bench giữ dữ liệu 7 bảng log trên Postgres 17 CỤC BỘ (cụm tạm, socket riêng, không TCP). Không kết nối tới máy nào khác.
#   scripts/log-retention-bench/run.sh <thư mục làm việc> [check|perf|all] [scale perf, mặc định 0.05]
# Kết quả ghi vào <thư mục làm việc>/results. Xem README.md.
set -u
DIR=$(cd "$(dirname "$0")" && pwd)
WORK=${1:?"thiếu thư mục làm việc"}; MODE=${2:-all}; SCALE=${3:-0.05}
BIN=${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}
PORT=${PG_PORT:-55441}
mkdir -p "$WORK/results" || exit 1
WORK=$(cd "$WORK" && pwd); RES="$WORK/results"
SOCK=$(mktemp -d "${SOCK_PARENT:-/tmp}/lrb.XXXXXX") || exit 1   # đường dẫn socket phải ngắn (< 104 ký tự)
export LC_ALL=C PGCLIENTENCODING=UTF8
unset PGHOST PGPORT PGDATABASE PGUSER PGSERVICE
P() { "$BIN/psql" -h "$SOCK" -p "$PORT" -U postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
log() { echo "[$(date +%H:%M:%S)] $*" | tee -a "$RES/run.log"; }
grep -v '^#' "$DIR/days.csv" > "$WORK/days.clean.csv" || exit 1

init_cluster() {
  rm -rf "$WORK/pgdata"
  "$BIN/initdb" -D "$WORK/pgdata" -U postgres -A trust >/dev/null || exit 1
  cat >> "$WORK/pgdata/postgresql.conf" <<EOF
port = $PORT
listen_addresses = ''
unix_socket_directories = '$SOCK'
shared_buffers = 2GB
wal_level = logical
wal_compression = zstd
full_page_writes = on
checkpoint_timeout = 300
max_wal_size = 4GB
min_wal_size = 2GB
maintenance_work_mem = 2GB
autovacuum = on
autovacuum_naptime = 60
autovacuum_max_workers = 3
autovacuum_vacuum_scale_factor = 0.2
autovacuum_vacuum_threshold = 50
autovacuum_vacuum_insert_scale_factor = 0.2
autovacuum_vacuum_insert_threshold = 1000
autovacuum_vacuum_cost_delay = 2ms
autovacuum_vacuum_cost_limit = -1
vacuum_cost_limit = 200
track_io_timing = on
jit = off
max_connections = 100
EOF
  "$BIN/pg_ctl" -D "$WORK/pgdata" -l "$WORK/postgres.log" -w start >/dev/null || exit 1
}
stop_cluster() { "$BIN/pg_ctl" -D "$WORK/pgdata" -m fast stop >/dev/null 2>&1; rm -rf "$SOCK"; }
trap stop_cluster EXIT

load_db() { # $1 = db, $2 = scale
  P -d postgres -c "CREATE DATABASE $1" || exit 1
  P -d "$1" -f "$DIR/schema.sql" || exit 1
  P -d "$1" -f "$DIR/retention.sql" || exit 1
  P -d "$1" -f "$DIR/sampler.sql" || exit 1
  local seedargs="-v scale=$2 -v days_csv=$WORK/days.clean.csv -f $DIR/seed.sql"
  P -d "$1" -v part=parents $seedargs || exit 1
  local pids=""
  for part in runs_steps_events ai_log logs zalo_cron; do
    P -d "$1" -v part=$part $seedargs > "$RES/seed_$1_$part.log" 2>&1 &
    pids="$pids $!"
  done
  local rc=0; for p in $pids; do wait $p || rc=1; done
  [ $rc -eq 0 ] || { log "seed lỗi, xem $RES/seed_$1_*.log"; exit 1; }
  P -d "$1" -v part=finish $seedargs >/dev/null || exit 1
  P -d "$1" -c "VACUUM (ANALYZE)" || exit 1
  P -d "$1" -c "CHECKPOINT" || exit 1
}

sizes() { # $1 = db
  P -d "$1" -A -F ' | ' -c "SELECT c.oid::regclass AS bang,
    pg_size_pretty(pg_total_relation_size(c.oid)) tong, pg_size_pretty(pg_relation_size(c.oid)) heap,
    pg_size_pretty(coalesce(pg_total_relation_size(nullif(c.reltoastrelid, 0)), 0)) toast, pg_size_pretty(pg_indexes_size(c.oid)) chi_muc,
    c.reltuples::bigint AS dong_uoc
    FROM pg_class c WHERE c.oid IN ('public.auto_run_steps'::regclass, 'public.auto_campaign_run_events'::regclass, 'public.auto_runs'::regclass,
      'public.ai_log'::regclass, 'public.auto_campaign_logs'::regclass, 'public.auto_zalo_api_error_logs'::regclass, 'cron.job_run_details'::regclass)
    ORDER BY pg_total_relation_size(c.oid) DESC"
}

start_writers() { # $1 = nhãn, $2 = số giây
  for w in desktop:8 logs:85 events:4 ai:1.5 zalo:4 cron:1.5 reads:15; do
    local name=${w%%:*} rate=${w##*:}
    ( cd "$RES" && "$BIN/pgbench" -n -h "$SOCK" -p "$PORT" -U postgres -c 2 -j 1 -R "$rate" -T "$2" -f "$DIR/writers/$name.sql" -r -l \
        --log-prefix="pgb_$1_$name" lrb_perf > "$RES/pgb_$1_$name.out" 2>&1 ) &
  done
}

if [ "$MODE" = check ] || [ "$MODE" = all ]; then
  log "khởi tạo cụm, seed DB kiểm tính đúng (scale 0.002)"
  init_cluster
  load_db lrb_check 0.002
  sizes lrb_check > "$RES/check_sizes.txt"
  log "chạy correctness.sql"
  P -d lrb_check -f "$DIR/correctness.sql" > "$RES/check.log" 2>&1; rc=$?
  grep -E 'PASS|FAIL|ERROR' "$RES/check.log" | tee -a "$RES/run.log"
  [ $rc -eq 0 ] || { log "correctness lỗi (rc=$rc)"; exit 1; }
  # Hai lượt chạy cùng lúc: lượt sau thoát ngay nhờ khoá advisory.
  P -d lrb_check -c "SELECT pg_advisory_lock(hashtextextended('aka_agent_log_retention', 0)), pg_sleep(3)" >/dev/null &
  sleep 1
  P -d lrb_check -c "TRUNCATE private.aka_agent_log_retention_batches" -c "CALL private.aka_agent_log_retention_run(2000, false)" 2>&1 | tail -1 >> "$RES/check.log"
  wait
  n=$(P -d lrb_check -At -c "SELECT count(*) FROM private.aka_agent_log_retention_batches")
  [ "$n" = 0 ] && log "PASS hai_luot_cung_luc_luot_sau_thoat" || { log "FAIL hai_luot_cung_luc ($n lô)"; exit 1; }
  log "cấu hình anh chốt 03/12 (bước 60, lượt 90, log 90; không xoá sự kiện / ai_log / lỗi Zalo / cron)"
  load_db lrb_check2 0.002
  P -d lrb_check2 -f "$DIR/correctness_decided.sql" > "$RES/check_decided.log" 2>&1; rc=$?
  grep -E 'PASS|FAIL|ERROR' "$RES/check_decided.log" | tee -a "$RES/run.log"
  [ $rc -eq 0 ] || { log "correctness_decided lỗi (rc=$rc)"; exit 1; }
  stop_cluster; SOCK=$(mktemp -d "${SOCK_PARENT:-/tmp}/lrb.XXXXXX")
fi

if [ "$MODE" = perf ] || [ "$MODE" = all ]; then
  log "khởi tạo cụm, seed DB đo (scale $SCALE)"
  init_cluster
  t0=$(date +%s); load_db lrb_perf "$SCALE"; log "seed xong sau $(( $(date +%s) - t0 )) giây"
  sizes lrb_perf > "$RES/perf_sizes_before.txt"; cat "$RES/perf_sizes_before.txt" | tee -a "$RES/run.log"
  P -d lrb_perf -c "INSERT INTO public.auto_system_settings (key, value) VALUES ('log_retention.enabled','true'), ('log_retention.probe_locks','true')"

  log "E1–E3: chi phí khoá ngoại khi xoá (giao dịch ROLLBACK)"
  P -d lrb_perf -f "$DIR/experiments_before_index.sql" > "$RES/experiments_before_index.txt" 2>&1 || { log "experiments_before_index lỗi"; exit 1; }

  log "CREATE INDEX CONCURRENTLY run_step_id khi app đang ghi (150 giây tải ghi; 30 giây đầu làm mốc)"
  now_s() { python3 -c 'import time; print(time.time())'; }
  P -d lrb_perf -c "CALL public.bench_sample_locks(150)" >/dev/null 2>&1 &
  echo "writers_start=$(now_s)" > "$RES/phases_cic.txt"
  start_writers cic 150
  sleep 30
  echo "cic_start=$(now_s)" >> "$RES/phases_cic.txt"
  P -d lrb_perf -c "SET statement_timeout = 0" -c "CREATE INDEX CONCURRENTLY idx_campaign_run_events_run_step ON public.auto_campaign_run_events (run_step_id)" || exit 1
  echo "cic_end=$(now_s)" >> "$RES/phases_cic.txt"
  wait
  P -d lrb_perf -At -c "SELECT pg_relation_size('public.idx_campaign_run_events_run_step')" | sed 's/^/index_bytes=/' >> "$RES/phases_cic.txt"
  P -d lrb_perf -c "\\copy (SELECT * FROM public.bench_lock_samples ORDER BY at) TO '$RES/locks_cic.csv' CSV HEADER" && P -d lrb_perf -c "TRUNCATE public.bench_lock_samples"

  log "E4–E5: sau khi có chỉ mục (giao dịch ROLLBACK)"
  P -d lrb_perf -f "$DIR/experiments_after_index.sql" > "$RES/experiments_after_index.txt" 2>&1 || { log "experiments_after_index lỗi"; exit 1; }

  P -d lrb_perf -c "SELECT relname, autovacuum_count, vacuum_count, n_dead_tup FROM pg_stat_user_tables WHERE relname IN ('auto_run_steps','auto_campaign_run_events','auto_runs','ai_log','auto_campaign_logs','auto_zalo_api_error_logs') ORDER BY 1" > "$RES/vacuum_stats_before.txt"
  log "Đợt đầu, phần 1: không có tải ghi (đo thời gian / WAL từng lô sạch), 4 lượt CALL"
  for i in 1 2 3 4; do P -d lrb_perf -c "SET statement_timeout = '120s'" -c "CALL private.aka_agent_log_retention_run(80000, false)" >/dev/null 2>&1 || log "CALL $i lỗi"; done
  P -d lrb_perf -At -c "SELECT max(call_id) FROM private.aka_agent_log_retention_batches" > "$RES/clean_last_call.txt"

  log "Đợt đầu, phần 2: có tải ghi gấp 3 giờ cao điểm (300 giây; 30 giây đầu không xoá để làm mốc)"
  P -d lrb_perf -c "CALL public.bench_sample_locks(300)" >/dev/null 2>&1 &
  echo "writers_start=$(now_s)" > "$RES/phases_ret.txt"
  start_writers ret 300
  sleep 30
  echo "calls_start=$(now_s)" >> "$RES/phases_ret.txt"
  end=$(( $(date +%s) + 260 ))
  while [ "$(date +%s)" -lt "$end" ]; do
    P -d lrb_perf -c "SET statement_timeout = '120s'" -c "CALL private.aka_agent_log_retention_run(80000, false)" >/dev/null 2>&1 || log "CALL lỗi khi có tải ghi"
    done_all=$(P -d lrb_perf -At -c "SELECT coalesce(bool_and((last_result->>'caughtUp')::boolean), false) FROM private.aka_agent_log_retention_state")
    [ "$done_all" = t ] && break
  done
  echo "calls_end=$(now_s)" >> "$RES/phases_ret.txt"
  wait
  P -d lrb_perf -c "\copy (SELECT * FROM public.bench_lock_samples ORDER BY at) TO '$RES/locks_ret.csv' CSV HEADER"

  log "Đợt đầu, phần 3: chạy nốt tới khi bắt kịp (không tải ghi)"
  for i in $(seq 1 40); do
    done_all=$(P -d lrb_perf -At -c "SELECT coalesce(bool_and((last_result->>'caughtUp')::boolean), false) FROM private.aka_agent_log_retention_state")
    [ "$done_all" = t ] && break
    P -d lrb_perf -c "SET statement_timeout = '120s'" -c "CALL private.aka_agent_log_retention_run(80000, false)" >/dev/null 2>&1 || log "CALL lỗi"
  done
  P -d lrb_perf -c "\copy (SELECT * FROM private.aka_agent_log_retention_batches ORDER BY id) TO '$RES/batches.csv' CSV HEADER"
  P -d lrb_perf -c "SELECT step, next_id, last_result FROM private.aka_agent_log_retention_state ORDER BY step" > "$RES/state_after.txt"

  log "VACUUM từng bảng sau checkpoint (như autovacuum chạy sau)"
  P -d lrb_perf -f "$DIR/vacuum_after.sql" > "$RES/vacuum_after.txt" 2>&1 || log "vacuum_after lỗi"
  sizes lrb_perf > "$RES/perf_sizes_after.txt"
  P -d lrb_perf -c "SELECT relname, autovacuum_count, vacuum_count, n_dead_tup FROM pg_stat_user_tables WHERE relname IN ('auto_run_steps','auto_campaign_run_events','auto_runs','ai_log','auto_campaign_logs','auto_zalo_api_error_logs') ORDER BY 1" > "$RES/vacuum_stats.txt"

  log "Một lượt khi đã bắt kịp (chi phí lượt rỗng)"
  P -d lrb_perf -c "\timing on" -c "CALL private.aka_agent_log_retention_run(80000, false)" 2>&1 | grep -i time >> "$RES/noop_call.txt"
  log "xong; tổng hợp: python3 $DIR/summarize.py $RES"
fi
