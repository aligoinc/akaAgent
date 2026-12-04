-- V717 qua job pg_cron: dự phòng khi cron-2-restore.sql không chạy được. Trả statement_timeout của role postgres về như cũ và tắt job
-- aka-v717-p1-index / aka-v717-p2-index nếu còn bật. Chạy lại bao nhiêu lần cũng được.
DO $v717cron_emerg$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c
              WHERE s.setrole = 'postgres'::regrole AND s.setdatabase = 0 AND c LIKE 'statement\_timeout=%') THEN
    EXECUTE 'ALTER ROLE postgres RESET statement_timeout';
  END IF;
  PERFORM cron.alter_job(j.jobid, active := false) FROM cron.job j WHERE j.jobname IN ('aka-v717-p1-index', 'aka-v717-p2-index') AND j.active;
END $v717cron_emerg$;

SELECT (SELECT array_to_string(setconfig, ' | ') FROM pg_db_role_setting
         WHERE setrole = 'postgres'::regrole AND setdatabase = 0) AS postgres_role_settings,
       (SELECT string_agg(jobname || '=' || active::text, ', ') FROM cron.job WHERE jobname IN ('aka-v717-p1-index', 'aka-v717-p2-index')) AS jobs_active,
       to_char(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS.MS') AS vn_at;
