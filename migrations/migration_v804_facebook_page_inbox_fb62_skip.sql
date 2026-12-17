-- migration_v804_facebook_page_inbox_fb62_skip: FB62 hộp thư Page "Hộp thư Page trên máy không tìm được khách" bỏ qua khách (đóng data, ghi thất bại) thay vì đưa lại hàng đợi 30 phút,
-- và không dừng chiến dịch khi nhiều khách liền FB62. Anh chốt 17/12/2026 qua hộp chọn sau khi kiểm 16/12: khách tên 1–2 ký tự hoặc tên chữ kiểu
-- đặc biệt mà Facebook không tìm ra cũng ra FB62, quay vòng mãi rồi làm dừng sai chiến dịch (77857, 77861).
-- Sinh bằng scripts/build-v804-sql.cjs, không sửa tay. Chỉ dữ liệu: một dòng auto_outcome_policies (nguồn v797), không đổi khối 2885, mã, câu,
-- không thay hàm (không nạp lại schema PostgREST). Giống chính sách FB61 / FB26 của hộp thư Page.
-- Gỡ: rollback_v804_facebook_page_inbox_fb62_skip.sql (gỡ V804 trước rồi mới gỡ V798 / V797).
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_p jsonb;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v804\_%') THEN
      RAISE EXCEPTION 'V804: sổ migration đã có V804, không chạy lại';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v797_facebook_page_inbox_search_reload')
       OR NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v798_facebook_page_inbox_fb62_help') THEN
      RAISE EXCEPTION 'V804: chưa có V797 / V798';
    END IF;
  END IF;
  IF (SELECT count(*) FROM public.auto_outcome_policies WHERE error_code = 'err_fb_page_inbox_search_not_responding' AND action_code = 'fb_message_page_inbox_customer' AND source = 'v797' AND is_active AND NOT is_delete) <> 1 THEN
    RAISE EXCEPTION 'V804: cần đúng một dòng chính sách FB62 × fb_message_page_inbox_customer nguồn v797 đang bật';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = 'err_fb_page_inbox_search_not_responding' AND action_code = 'fb_message_page_inbox_customer' AND source = 'v797' AND is_active AND NOT is_delete AND detail_mode = 'suppress' AND detail_status_id IS NULL AND target_effect = 'requeue_after' AND requeue_after_minutes = 30 AND target_streak_effect = 'increment' AND streak_threshold = 4 AND campaign_effect = 'pause' AND pace_mode = 'none' AND description = '[anh chốt 15/12] FB62 hộp thư Page: ô tìm kiếm không hiện gì kể cả sau khi tải lại hộp thư; khách về hàng đợi 30 phút, không tính lượt, cộng chuỗi, 4 khách liền thì tạm dừng chiến dịch.') THEN
    RAISE EXCEPTION 'V804: dòng chính sách FB62 khác bản V797 (đã ai sửa sau V797)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = 'err_fb_page_inbox_search_not_responding' AND is_active AND NOT is_delete
               AND source IS DISTINCT FROM 'v797') THEN
    RAISE EXCEPTION 'V804: có dòng chính sách FB62 khác ngoài dòng v797';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed') THEN
    RAISE EXCEPTION 'V804: auto_status 21 không phải "Thất bại"';
  END IF;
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
    RAISE EXCEPTION 'V804: chính sách gộp FB62 ra %', v_p;
  END IF;
END $pre$;

CREATE TEMP TABLE v804_snap ON COMMIT DROP AS SELECT (SELECT md5(string_agg((to_jsonb(p) - 'updated_at')::text, '|' ORDER BY p.id)) FROM public.auto_outcome_policies p
      WHERE NOT (p.error_code = 'err_fb_page_inbox_search_not_responding' AND p.action_code = 'fb_message_page_inbox_customer' AND p.source = 'v797')) AS others, (SELECT count(*)::text FROM public.aka_agent_engine_policy_lint) AS lint;

UPDATE public.auto_outcome_policies SET detail_mode = 'write', detail_status_id = 21, target_effect = 'complete', requeue_after_minutes = NULL, target_streak_effect = 'ignore', streak_threshold = NULL, campaign_effect = 'none', pace_mode = 'full', description = '[anh chốt 15/12 + 17/12] FB62 hộp thư Page: ô tìm kiếm không hiện gì kể cả sau khi tải lại hộp thư (máy lỗi, hoặc tên khách quá ngắn / chữ đặc biệt mà Facebook không tìm ra); V804: bỏ qua khách như FB61: đóng data, ghi thất bại, không tính lượt, không cộng chuỗi, chạy tiếp.', revision = revision + 1, updated_at = now()
 WHERE error_code = 'err_fb_page_inbox_search_not_responding' AND action_code = 'fb_message_page_inbox_customer' AND source = 'v797' AND is_active AND NOT is_delete AND detail_mode = 'suppress' AND detail_status_id IS NULL AND target_effect = 'requeue_after' AND requeue_after_minutes = 30 AND target_streak_effect = 'increment' AND streak_threshold = 4 AND campaign_effect = 'pause' AND pace_mode = 'none' AND description = '[anh chốt 15/12] FB62 hộp thư Page: ô tìm kiếm không hiện gì kể cả sau khi tải lại hộp thư; khách về hàng đợi 30 phút, không tính lượt, cộng chuỗi, 4 khách liền thì tạm dừng chiến dịch.';

DO $post$
DECLARE v_p jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = 'err_fb_page_inbox_search_not_responding' AND action_code = 'fb_message_page_inbox_customer' AND source = 'v797' AND is_active AND NOT is_delete AND detail_mode = 'write' AND detail_status_id = 21 AND target_effect = 'complete' AND requeue_after_minutes IS NULL AND target_streak_effect = 'ignore' AND streak_threshold IS NULL AND campaign_effect = 'none' AND pace_mode = 'full' AND description = '[anh chốt 15/12 + 17/12] FB62 hộp thư Page: ô tìm kiếm không hiện gì kể cả sau khi tải lại hộp thư (máy lỗi, hoặc tên khách quá ngắn / chữ đặc biệt mà Facebook không tìm ra); V804: bỏ qua khách như FB61: đóng data, ghi thất bại, không tính lượt, không cộng chuỗi, chạy tiếp.') THEN
    RAISE EXCEPTION 'V804 postflight: dòng chính sách FB62 chưa đổi';
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_search_not_responding', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'before_send');
  IF NOT (v_p->>'target_effect' IS NOT DISTINCT FROM 'complete'
      AND NOT (v_p ? 'requeue_after_minutes')
      AND v_p->>'target_streak_effect' IS NOT DISTINCT FROM 'ignore'
      AND NOT (v_p ? 'streak_threshold')
      AND v_p->>'campaign_effect' IS NOT DISTINCT FROM 'none'
      AND v_p->>'detail_mode' IS NOT DISTINCT FROM 'write'
      AND v_p->>'detail_status_id' IS NOT DISTINCT FROM '21'
      AND v_p->>'quota_effect' IS NOT DISTINCT FROM 'no_count'
      AND v_p->>'run_effect' IS NOT DISTINCT FROM 'continue'
      AND v_p->>'remaining_steps' IS NOT DISTINCT FROM 'skip'
      AND v_p->>'pace_mode' IS NOT DISTINCT FROM 'full'
      AND v_p->>'log_template' IS NOT DISTINCT FROM 'Hộp thư Page trên máy không tìm được khách'
      AND v_p->>'account_effect' IS NOT DISTINCT FROM 'none'
      AND v_p->>'login_effect' IS NOT DISTINCT FROM 'none') THEN
    RAISE EXCEPTION 'V804 postflight: chính sách gộp FB62 ra %', v_p;
  END IF;
  IF EXISTS (SELECT 1 FROM v804_snap s WHERE s.others IS DISTINCT FROM (SELECT md5(string_agg((to_jsonb(p) - 'updated_at')::text, '|' ORDER BY p.id)) FROM public.auto_outcome_policies p
      WHERE NOT (p.error_code = 'err_fb_page_inbox_search_not_responding' AND p.action_code = 'fb_message_page_inbox_customer' AND p.source = 'v797')) OR s.lint IS DISTINCT FROM (SELECT count(*)::text FROM public.aka_agent_engine_policy_lint)) THEN
    RAISE EXCEPTION 'V804 postflight: dòng chính sách khác hoặc danh sách lint bị đổi';
  END IF;
END $post$;

COMMIT;
