-- V714 p1 qua một job pg_cron, không cần mật khẩu DB (anh chốt 03/12/2026: "Làm cách job"). Bước 1, một giao dịch.
-- Vì sao: lệnh CREATE INDEX CONCURRENTLY trên bảng 18 GB chạy quá 2 phút. Phiên Management API (CLI / SQL Editor) và
-- phiên job pg_cron đều có statement_timeout 2 phút từ file cấu hình server. Lệnh này cũng không chạy được chung với
-- lệnh khác trong một lần gửi, vì CLI gửi cả chuỗi trong một giao dịch. Cách làm:
--   - tạm đặt statement_timeout = 0 cho role postgres (chỉ áp cho phiên MỚI mở sau lúc commit);
--   - đặt job pg_cron 'aka-v714-p1-index' chạy lệnh tạo chỉ mục. Job mở một phiên mới nên không bị cắt sau 2 phút.
-- Bước 2 (p1-cron-2-restore.sql) chạy ngay sau đó: thấy job bắt đầu thì trả statement_timeout về như cũ và tắt job.
-- Lỗi ở bất kỳ câu nào thì cả giao dịch huỷ, không đổi gì.
DO $p1cron_pre$
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v714_log_retention_p1_index') THEN
    RAISE EXCEPTION 'V714 p1 đã có trong sổ migration, không chạy lại';
  END IF;
  IF to_regclass('public.idx_campaign_run_events_run_step') IS NOT NULL THEN
    RAISE EXCEPTION 'Đã có public.idx_campaign_run_events_run_step (lần trước bị ngắt thì đang INVALID): gỡ rồi chạy lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint c
                  WHERE c.conname = 'auto_campaign_run_events_run_step_id_fkey'
                    AND c.conrelid = 'public.auto_campaign_run_events'::regclass
                    AND c.confrelid = 'public.auto_run_steps'::regclass AND c.confdeltype = 'n') THEN
    RAISE EXCEPTION 'Khoá ngoại auto_campaign_run_events_run_step_id_fkey không còn như lúc viết';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_index x JOIN pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = x.indkey[0]
              WHERE x.indrelid = 'public.auto_campaign_run_events'::regclass AND a.attname = 'run_step_id') THEN
    RAISE EXCEPTION 'Đã có chỉ mục khác bắt đầu bằng run_step_id';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_stat_progress_create_index p WHERE p.relid = 'public.auto_campaign_run_events'::regclass) THEN
    RAISE EXCEPTION 'Đang có lệnh dựng chỉ mục khác trên auto_campaign_run_events';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-v714-p1-index') THEN
    RAISE EXCEPTION 'Đã có job aka-v714-p1-index';
  END IF;
  -- Role postgres chưa có statement_timeout riêng (03/12: chỉ có search_path), nên bước 2 RESET là về đúng như cũ.
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c
              WHERE s.setrole = 'postgres'::regrole AND c LIKE 'statement\_timeout=%') THEN
    RAISE EXCEPTION 'Role postgres đã có statement_timeout riêng, không tự đặt / gỡ';
  END IF;
END $p1cron_pre$;

ALTER ROLE postgres SET statement_timeout = 0;

SELECT cron.schedule('aka-v714-p1-index', '1 seconds',
         'CREATE INDEX CONCURRENTLY idx_campaign_run_events_run_step ON public.auto_campaign_run_events (run_step_id)') AS jobid,
       pg_current_wal_insert_lsn()::text AS wal_lsn_start,
       to_char(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS.MS') AS vn_at;
