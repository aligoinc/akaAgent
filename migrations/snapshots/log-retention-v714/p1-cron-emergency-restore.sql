-- V714 p1 qua job pg_cron: dự phòng khi bước 2 không chạy được. Trả statement_timeout của role postgres về như cũ và
-- tắt job aka-v714-p1-index nếu còn bật. Chạy lại bao nhiêu lần cũng được.
DO $p1cron_emerg$
DECLARE
  v_job bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c
              WHERE s.setrole = 'postgres'::regrole AND s.setdatabase = 0 AND c LIKE 'statement\_timeout=%') THEN
    EXECUTE 'ALTER ROLE postgres RESET statement_timeout';
  END IF;
  SELECT jobid INTO v_job FROM cron.job WHERE jobname = 'aka-v714-p1-index' AND active;
  IF v_job IS NOT NULL THEN
    PERFORM cron.alter_job(v_job, active := false);
  END IF;
END $p1cron_emerg$;

SELECT (SELECT array_to_string(setconfig, ' | ') FROM pg_db_role_setting
         WHERE setrole = 'postgres'::regrole AND setdatabase = 0) AS postgres_role_settings,
       (SELECT active FROM cron.job WHERE jobname = 'aka-v714-p1-index') AS job_active,
       to_char(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS.MS') AS vn_at;
