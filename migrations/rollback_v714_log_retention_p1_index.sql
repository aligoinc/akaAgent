-- Gỡ V714 p1: bỏ chỉ mục auto_campaign_run_events (run_step_id). Dùng cả khi lệnh dựng bị ngắt để lại chỉ mục INVALID.
-- Gỡ p2 TRƯỚC (rollback_v714_log_retention_p2_procedure.sql) nếu đã apply: thủ tục dọn dùng chỉ mục này (thiếu chỉ mục thì nó tự
-- bỏ qua bước dọn auto_run_steps / auto_runs, không quét bảng sự kiện, nhưng gỡ theo thứ tự cho rõ).
-- CHẠY BẰNG psql (DROP INDEX CONCURRENTLY không chạy trong giao dịch):
--   psql "<chuỗi kết nối akachat>" -v ON_ERROR_STOP=1 -f migrations/rollback_v714_log_retention_p1_index.sql
-- Không khoá đọc / ghi. Xoá dòng sổ: DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v714_log_retention_p1_index';

SET statement_timeout = 0;
SET lock_timeout = '10min';

DROP INDEX CONCURRENTLY IF EXISTS public.idx_campaign_run_events_run_step;

DO $v714_p1_rollback_post$
BEGIN
  IF to_regclass('public.idx_campaign_run_events_run_step') IS NOT NULL THEN
    RAISE EXCEPTION 'Gỡ V714 p1: còn public.idx_campaign_run_events_run_step';
  END IF;
END $v714_p1_rollback_post$;

RESET lock_timeout;
RESET statement_timeout;
