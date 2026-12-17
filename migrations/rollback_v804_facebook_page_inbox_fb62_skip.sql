-- rollback_v804_facebook_page_inbox_fb62_skip: trả dòng chính sách FB62 × fb_message_page_inbox_customer (nguồn v797) về bản V797 (khách về hàng đợi 30 phút, không ghi
-- dòng lịch sử, cộng chuỗi, 4 khách liền thì tạm dừng chiến dịch). Chỉ chạy khi dòng đang đúng bản V804. Sinh bằng scripts/build-v804-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = 'err_fb_page_inbox_search_not_responding' AND action_code = 'fb_message_page_inbox_customer' AND source = 'v797' AND is_active AND NOT is_delete AND detail_mode = 'write' AND detail_status_id = 21 AND target_effect = 'complete' AND requeue_after_minutes IS NULL AND target_streak_effect = 'ignore' AND streak_threshold IS NULL AND campaign_effect = 'none' AND pace_mode = 'full' AND description = '[anh chốt 15/12 + 17/12] FB62 hộp thư Page: ô tìm kiếm không hiện gì kể cả sau khi tải lại hộp thư (máy lỗi, hoặc tên khách quá ngắn / chữ đặc biệt mà Facebook không tìm ra); V804: bỏ qua khách như FB61: đóng data, ghi thất bại, không tính lượt, không cộng chuỗi, chạy tiếp.') THEN
    RAISE EXCEPTION 'Gỡ V804: dòng chính sách FB62 khác bản V804';
  END IF;
END $pre$;

UPDATE public.auto_outcome_policies SET detail_mode = 'suppress', detail_status_id = NULL, target_effect = 'requeue_after', requeue_after_minutes = 30, target_streak_effect = 'increment', streak_threshold = 4, campaign_effect = 'pause', pace_mode = 'none', description = '[anh chốt 15/12] FB62 hộp thư Page: ô tìm kiếm không hiện gì kể cả sau khi tải lại hộp thư; khách về hàng đợi 30 phút, không tính lượt, cộng chuỗi, 4 khách liền thì tạm dừng chiến dịch.', revision = revision + 1, updated_at = now()
 WHERE error_code = 'err_fb_page_inbox_search_not_responding' AND action_code = 'fb_message_page_inbox_customer' AND source = 'v797' AND is_active AND NOT is_delete AND detail_mode = 'write' AND detail_status_id = 21 AND target_effect = 'complete' AND requeue_after_minutes IS NULL AND target_streak_effect = 'ignore' AND streak_threshold IS NULL AND campaign_effect = 'none' AND pace_mode = 'full' AND description = '[anh chốt 15/12 + 17/12] FB62 hộp thư Page: ô tìm kiếm không hiện gì kể cả sau khi tải lại hộp thư (máy lỗi, hoặc tên khách quá ngắn / chữ đặc biệt mà Facebook không tìm ra); V804: bỏ qua khách như FB61: đóng data, ghi thất bại, không tính lượt, không cộng chuỗi, chạy tiếp.';

DO $post$
DECLARE v_p jsonb;
BEGIN
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_search_not_responding', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'before_send');
  IF NOT (v_p->>'target_effect' IS NOT DISTINCT FROM 'requeue_after'
      AND v_p->>'requeue_after_minutes' IS NOT DISTINCT FROM '30'
      AND v_p->>'target_streak_effect' IS NOT DISTINCT FROM 'increment'
      AND v_p->>'streak_threshold' IS NOT DISTINCT FROM '4'
      AND v_p->>'campaign_effect' IS NOT DISTINCT FROM 'pause'
      AND v_p->>'detail_mode' IS NOT DISTINCT FROM 'suppress'
      AND v_p->>'quota_effect' IS NOT DISTINCT FROM 'no_count'
      AND v_p->>'run_effect' IS NOT DISTINCT FROM 'continue'
      AND v_p->>'pace_mode' IS NOT DISTINCT FROM 'none'
      AND v_p->>'log_template' IS NOT DISTINCT FROM 'Hộp thư Page trên máy không tìm được khách') THEN
    RAISE EXCEPTION 'Gỡ V804: chính sách gộp FB62 ra %', v_p;
  END IF;
END $post$;

DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v804_facebook_page_inbox_fb62_skip';

COMMIT;
