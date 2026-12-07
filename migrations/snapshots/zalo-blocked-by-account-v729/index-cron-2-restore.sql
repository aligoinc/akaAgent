-- V729 chỉ mục, bước 2 (chạy ngay sau index-cron-1-start.sql): chờ tối đa ~25 giây tới khi phiên của job bắt đầu lệnh tạo chỉ mục
-- (hoặc job báo lỗi), rồi trả statement_timeout của role postgres về như cũ và tắt job. Lệnh tạo chỉ mục đang chạy vẫn chạy tới xong.
-- Dự phòng khi bước này không chạy được: ALTER ROLE postgres RESET statement_timeout; SELECT cron.alter_job(<jobid>, active := false);
DO $v729cron_wait$
DECLARE
  v_job bigint;
  v_started boolean := false;
  v_failed text;
BEGIN
  SELECT jobid INTO v_job FROM cron.job WHERE jobname = 'aka-v729-index';
  FOR i IN 1..100 LOOP
    PERFORM pg_stat_clear_snapshot();
    IF EXISTS (SELECT 1 FROM pg_stat_activity a
                WHERE a.pid <> pg_backend_pid() AND a.state = 'active'
                  AND a.query LIKE 'CREATE INDEX CONCURRENTLY IF NOT EXISTS idx\_zalo\_users\_account\_blocked%') THEN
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
  IF v_job IS NOT NULL THEN
    PERFORM cron.alter_job(v_job, active := false);
  END IF;
  PERFORM set_config('aka.v729cron_started', v_started::text, false);
  PERFORM set_config('aka.v729cron_failed', coalesce(v_failed, ''), false);
END $v729cron_wait$;

SELECT current_setting('aka.v729cron_started') AS started,
       nullif(current_setting('aka.v729cron_failed'), '') AS failed_message,
       (SELECT array_to_string(setconfig, ' | ') FROM pg_db_role_setting
         WHERE setrole = 'postgres'::regrole AND setdatabase = 0) AS postgres_role_settings,
       (SELECT active FROM cron.job WHERE jobname = 'aka-v729-index') AS job_active,
       (SELECT phase FROM pg_stat_progress_create_index WHERE relid = 'public.zalo_users'::regclass LIMIT 1) AS phase,
       to_char(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS.MS') AS vn_at;
