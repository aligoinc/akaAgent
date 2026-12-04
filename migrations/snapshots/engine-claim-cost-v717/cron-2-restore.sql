-- V717 qua job pg_cron, bước 2 (chạy ngay sau p1-cron-1-start.sql hoặc p2-cron-1-start.sql): chờ tối đa ~25 giây tới khi phiên của job
-- bắt đầu lệnh tạo chỉ mục (hoặc job báo lỗi), rồi trả statement_timeout của role postgres về như cũ và tắt job để không chạy lần nữa.
-- Lệnh tạo chỉ mục đang chạy vẫn chạy tiếp tới xong (tắt job không dừng lượt đang chạy). Job được xoá hẳn ở cron-3-finish-p1/p2.sql.
DO $v717cron_wait$
DECLARE
  v_job bigint;
  v_started boolean := false;
  v_failed text;
BEGIN
  SELECT jobid INTO v_job FROM cron.job WHERE jobname IN ('aka-v717-p1-index', 'aka-v717-p2-index') AND active ORDER BY jobid DESC LIMIT 1;
  FOR i IN 1..100 LOOP
    PERFORM pg_stat_clear_snapshot();
    IF EXISTS (SELECT 1 FROM pg_stat_activity a
                WHERE a.pid <> pg_backend_pid() AND a.state = 'active'
                  AND (a.query LIKE 'CREATE INDEX CONCURRENTLY idx\_campaign\_details\_account\_action\_created\_v717%'
                       OR a.query LIKE 'CREATE INDEX CONCURRENTLY idx\_campaign\_input\_data\_pending\_head\_v717%')) THEN
      v_started := true;
      EXIT;
    END IF;
    IF v_job IS NOT NULL THEN
      SELECT d.return_message INTO v_failed
        FROM cron.job_run_details d WHERE d.jobid = v_job AND d.status = 'failed' ORDER BY d.runid LIMIT 1;
      IF v_failed IS NOT NULL THEN
        EXIT;
      END IF;
    END IF;
    PERFORM pg_sleep(0.25);
  END LOOP;
  EXECUTE 'ALTER ROLE postgres RESET statement_timeout';
  PERFORM cron.alter_job(j.jobid, active := false) FROM cron.job j WHERE j.jobname IN ('aka-v717-p1-index', 'aka-v717-p2-index') AND j.active;
  PERFORM set_config('aka.v717cron_started', v_started::text, false);
  PERFORM set_config('aka.v717cron_failed', coalesce(v_failed, ''), false);
END $v717cron_wait$;

SELECT current_setting('aka.v717cron_started') AS started,
       nullif(current_setting('aka.v717cron_failed'), '') AS failed_message,
       (SELECT array_to_string(setconfig, ' | ') FROM pg_db_role_setting
         WHERE setrole = 'postgres'::regrole AND setdatabase = 0) AS postgres_role_settings,
       (SELECT string_agg(jobname || '=' || active::text, ', ') FROM cron.job WHERE jobname IN ('aka-v717-p1-index', 'aka-v717-p2-index')) AS jobs_active,
       (SELECT a.pid || ' ' || coalesce(a.application_name, '') || ' since '
                 || to_char(a.backend_start AT TIME ZONE 'Asia/Ho_Chi_Minh', 'HH24:MI:SS.MS')
          FROM pg_stat_activity a
         WHERE a.pid <> pg_backend_pid() AND a.state = 'active'
           AND a.query LIKE 'CREATE INDEX CONCURRENTLY idx\_campaign\_%\_v717%' LIMIT 1) AS cic_backend,
       (SELECT phase FROM pg_stat_progress_create_index
         WHERE relid IN ('public.auto_campaign_details'::regclass, 'public.auto_campaign_input_data'::regclass) LIMIT 1) AS phase,
       to_char(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS.MS') AS vn_at;
