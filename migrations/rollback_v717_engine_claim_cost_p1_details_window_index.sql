-- Gỡ V717 p1: bỏ chỉ mục auto_campaign_details (account_id, action_code, created_at). Dùng cả khi lệnh dựng bị ngắt để lại chỉ mục INVALID.
-- Sau khi gỡ, câu đếm hạn mức theo khung giờ của claim quay về đi idx_campaign_details_rate_limit như trước V717 (kết quả không đổi).
-- CHẠY BẰNG psql (DROP INDEX CONCURRENTLY không chạy trong giao dịch):
--   psql "<chuỗi kết nối akachat>" -v ON_ERROR_STOP=1 -f migrations/rollback_v717_engine_claim_cost_p1_details_window_index.sql
-- Không khoá đọc / ghi. Xoá dòng sổ: DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v717_engine_claim_cost_p1_details_window_index';

SET statement_timeout = 0;
SET lock_timeout = '10min';

DROP INDEX CONCURRENTLY IF EXISTS public.idx_campaign_details_account_action_created_v717;

DO $v717_p1_rollback_post$
BEGIN
  IF to_regclass('public.idx_campaign_details_account_action_created_v717') IS NOT NULL THEN
    RAISE EXCEPTION 'Gỡ V717 p1: còn public.idx_campaign_details_account_action_created_v717';
  END IF;
END $v717_p1_rollback_post$;

RESET lock_timeout;
RESET statement_timeout;
