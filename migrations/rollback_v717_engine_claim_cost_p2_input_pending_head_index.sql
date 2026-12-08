-- Gỡ V717 p2: bỏ chỉ mục từng phần auto_campaign_input_data (campaign_id, (id + 0)) của data "chờ xử lý". Dùng cả khi lệnh dựng bị ngắt để
-- lại chỉ mục INVALID. Sau khi gỡ, câu chọn data đầu hàng đợi của claim quay về đọc hết data chờ rồi sắp như trước V717 (kết quả không đổi).
-- CHẠY BẰNG psql (DROP INDEX CONCURRENTLY không chạy trong giao dịch):
--   psql "<chuỗi kết nối akachat>" -v ON_ERROR_STOP=1 -f migrations/rollback_v717_engine_claim_cost_p2_input_pending_head_index.sql
-- Không khoá đọc / ghi. Xoá dòng sổ: DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v717_engine_claim_cost_p2_input_pending_head_index';

SET statement_timeout = 0;
SET lock_timeout = '10min';

DROP INDEX CONCURRENTLY IF EXISTS public.idx_campaign_input_data_pending_head_v717;

DO $v717_p2_rollback_post$
BEGIN
  IF to_regclass('public.idx_campaign_input_data_pending_head_v717') IS NOT NULL THEN
    RAISE EXCEPTION 'Gỡ V717 p2: còn public.idx_campaign_input_data_pending_head_v717';
  END IF;
END $v717_p2_rollback_post$;

RESET lock_timeout;
RESET statement_timeout;
