-- Gỡ V714 p2: bỏ job aka-agent-log-retention, thủ tục private.aka_agent_log_retention_run và 5 hàm phụ, bảng trạng thái / tóm tắt,
-- thiết lập log_retention.*. DÒNG ĐÃ XOÁ KHÔNG LẤY LẠI ĐƯỢC. Muốn dừng xoá mà giữ nguyên mọi thứ thì chỉ cần
--   UPDATE public.auto_system_settings SET value = 'false' WHERE key = 'log_retention.enabled';
-- Một giao dịch; chạy được qua `supabase db query --linked -f` hoặc psql. Nếu đang có lượt CALL chạy thì DROP PROCEDURE chờ khoá tối đa
-- 3 giây rồi lỗi: tắt công tắc, chờ lượt xong (≤ 80 giây) rồi chạy lại. Xoá dòng sổ:
--   DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v714_log_retention_p2_procedure';
-- Chỉ mục của p1 gỡ riêng: rollback_v714_log_retention_p1_index.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $v714_p2_rollback_pre$
BEGIN
  IF to_regprocedure('private.aka_agent_log_retention_run(integer,boolean)') IS NULL THEN
    RAISE EXCEPTION 'Gỡ V714 p2: chưa có private.aka_agent_log_retention_run';
  END IF;
END $v714_p2_rollback_pre$;

DO $v714_p2_rollback_cron$
BEGIN
  -- IF lồng: câu đọc cron.job chỉ được phân tích khi pg_cron có cài.
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.unschedule(j.jobid) FROM cron.job j WHERE j.jobname = 'aka-agent-log-retention';
  END IF;
END $v714_p2_rollback_cron$;

DROP PROCEDURE private.aka_agent_log_retention_run(integer, boolean);
DROP FUNCTION private.aka_agent_log_retention_cursor_time(text, regclass, text, text);
DROP FUNCTION private.aka_agent_log_retention_cut(regclass, text, text, bigint, timestamptz);
DROP FUNCTION private.aka_agent_log_retention_wal_backlog();
DROP FUNCTION private.aka_agent_log_retention_days(text, integer);
DROP FUNCTION private.aka_agent_log_retention_int(text, integer, integer, integer);
DROP TABLE private.aka_agent_log_retention_runs;
DROP TABLE private.aka_agent_log_retention_state;
DELETE FROM public.auto_system_settings WHERE key LIKE 'log\_retention.%';

DO $v714_p2_rollback_post$
BEGIN
  IF to_regprocedure('private.aka_agent_log_retention_run(integer,boolean)') IS NOT NULL
     OR to_regclass('private.aka_agent_log_retention_state') IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key LIKE 'log\_retention.%') THEN
    RAISE EXCEPTION 'Gỡ V714 p2 chưa sạch';
  END IF;
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM cron.job j WHERE j.jobname = 'aka-agent-log-retention') THEN
      RAISE EXCEPTION 'Gỡ V714 p2: còn job aka-agent-log-retention';
    END IF;
  END IF;
END $v714_p2_rollback_post$;

COMMIT;
