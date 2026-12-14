-- V793 (TikTok TT14: comment bị TikTok ẩn). Sinh bằng scripts/build-v793-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v793\_%') THEN RAISE EXCEPTION 'V793 đã có trong sổ'; END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_tiktok_comment_box_not_found' AND public_code = 'TT07') THEN
    RAISE EXCEPTION 'V793: chưa có dữ liệu TikTok của V758';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_tiktok_comment_hidden' OR public_code = 'TT14')
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = 'err_tiktok_comment_hidden') THEN
    RAISE EXCEPTION 'V793: mã TT14 đã có';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'auto_outcome_policies' AND column_name = 'campaign_hold_minutes') THEN
    RAISE EXCEPTION 'V793: chưa có cột campaign_hold_minutes (V762)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail') THEN
    RAISE EXCEPTION 'V793: thiếu trạng thái campaign_detail_failed';
  END IF;
END $pre$;

INSERT INTO public.auto_error (error_type, error_name, error_desc, error_code, noti_running_process, noti_campaign, public_code, customer_title, customer_help,
  detail_status, counts_toward_limit, counts_toward_bad_target, error_class) VALUES
  ('engine', 'Comment TikTok bị ẩn', 'V793: TikTok trả comment.status 2 lúc đăng: comment đã lên nhưng chỉ tài khoản đăng thấy (người khác không thấy).', 'err_tiktok_comment_hidden', 'Comment bị TikTok ẩn', 'Comment bị TikTok ẩn', 'TT14', 'Comment bị TikTok ẩn', NULL, 'thất bại', false, false, 'account_restricted');

INSERT INTO public.auto_outcome_policies (error_code, detail_status_id, detail_mode, log_template, campaign_note_template, quota_effect, target_streak_effect,
  streak_threshold, target_effect, remaining_steps, lock_action_codes, lock_mode, lock_minutes, run_effect, pace_mode, campaign_effect, campaign_hold_minutes,
  account_effect, login_effect, description, source) VALUES
  ('err_tiktok_comment_hidden', (SELECT id FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1),
   'write', 'Comment bị TikTok ẩn', 'Comment bị TikTok ẩn (TT14).', 'count', 'increment', 3,
   'complete', 'skip', '{}'::text[], 'fixed_minutes', NULL, 'continue', 'full',
   'hold', 360, 'none', 'none', '[V793] TT14 comment bị TikTok ẩn: thất bại, tính lượt, data hoàn thành, cộng chuỗi; 3 data liền thì tài khoản nghỉ Comment TikTok 360 phút rồi tự chạy tiếp, không dừng chiến dịch (anh chốt 14/12/2026).', 'v793');

DO $post$
BEGIN
  IF (SELECT count(*) FROM public.auto_error WHERE error_code = 'err_tiktok_comment_hidden' AND public_code = 'TT14' AND is_active) <> 1
     OR (SELECT count(*) FROM public.auto_outcome_policies WHERE error_code = 'err_tiktok_comment_hidden' AND source = 'v793' AND is_active
           AND detail_status_id IS NOT NULL AND campaign_effect = 'hold' AND campaign_hold_minutes = 360 AND streak_threshold = 3) <> 1 THEN
    RAISE EXCEPTION 'V793: hậu kiểm không khớp';
  END IF;
END $post$;
COMMIT;
