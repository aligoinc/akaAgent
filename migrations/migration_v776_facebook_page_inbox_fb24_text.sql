-- migration_v776_facebook_page_inbox_fb24_text: hộp thư Page, FB24 ghi rõ vì sao chưa gửi và trạng thái "Thất bại"; ca Page có nhiều cuộc trò chuyện trùng tên khách ra mã riêng FB61.
-- Anh chốt 12/12/2026 qua hộp chọn (docs/ENGINE_V2_FACEBOOK_PAGE_INBOX_FB24_TEXT_V776.md). Sinh bằng scripts/build-v776-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v776-live-20261212.json, khối dựng từ scripts/build-v775-sql.cjs), không sửa tay. Chỉ dữ liệu, không DDL
-- (không nạp lại schema PostgREST).
--   * Bản "[engine]" của khối gửi tin hộp thư Page (2885; bộ cũ 2679 không đổi): Page có từ 2 cuộc trò chuyện đúng y tên khách thì dừng ngay sau
--     bước chọn dòng, không gửi, trả mã FB61 thẳng (actionResult).
--   * Mã mới FB61 "Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người", chính sách hộp thư Page chép từ FB26: đóng data, ghi thất bại, không tính lượt, không cộng chuỗi, chạy tiếp.
--   * FB24: câu "Không mở được đúng cuộc trò chuyện của khách này trên Page nên chưa gửi"; dòng chính sách riêng cho hộp thư Page ghi "Thất bại" thay "Không tồn tại", hiệu ứng như trước.
--   * Thêm FB61 vào engine.error_watch.knownCodes như FB24 / FB26 (bộ kiểm lỗi không mở ca "mã chưa có kết luận").
-- Gỡ: rollback_v776_facebook_page_inbox_fb24_text.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v776_%') THEN
      RAISE EXCEPTION 'V776: sổ migration đã có migration_v776_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2885 AND name = '[engine] fb_send_page_inbox_message' AND md5(code) = 'cba7b3598aae099d2dabecb79f74c91a') THEN
    RAISE EXCEPTION 'V776: khối 2885 khác bản V775 đã đọc (md5 cba7b3598aae099d2dabecb79f74c91a), đọc lại và sinh lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_copies WHERE engine_block_id = 2885 AND source_block_id = 2679) THEN
    RAISE EXCEPTION 'V776: thiếu sổ chép khối 2885';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = 2885;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V776: khối 2885 có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = 20 AND block_id = 2885 AND commit_level = 1
                   AND send_ops = '[]'::jsonb AND reviewed_code_md5 = 'cba7b3598aae099d2dabecb79f74c91a') THEN
    RAISE EXCEPTION 'V776: dòng danh mục bước 20 khác bản đã đọc';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_page_inbox_duplicate_name' OR public_code = 'FB61') THEN
    RAISE EXCEPTION 'V776: đã có mã FB61';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_page_inbox_wrong_conversation' AND public_code = 'FB24'
                   AND is_active AND NOT is_delete AND customer_title = 'Chưa xác minh được người nhận trên Page' AND noti_campaign = 'Chưa xác minh được đúng hội thoại khách trên Page'
                   AND noti_running_process = 'Chưa xác minh được đúng hội thoại khách trên Page') THEN
    RAISE EXCEPTION 'V776: mã FB24 khác bản đã đọc';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v776') THEN
    RAISE EXCEPTION 'V776: đã có dòng chính sách nguồn v776';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = 'err_fb_page_inbox_wrong_conversation' AND action_code IS NOT NULL AND is_active) THEN
    RAISE EXCEPTION 'V776: đã có dòng chính sách FB24 theo thao tác';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = 'err_fb_page_inbox_wrong_conversation' AND action_code IS NULL AND is_active
                   AND source = 'v559_fb_draft'
                   AND detail_mode = 'inherit' AND remaining_steps = 'continue' AND run_effect = 'continue' AND pace_mode = 'full'
                   AND campaign_effect = 'none' AND account_effect = 'none' AND login_effect = 'none') THEN
    RAISE EXCEPTION 'V776: dòng chính sách chung FB24 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = 'err_fb_page_inbox_cannot_reply_blocked_by_user' AND action_code = 'fb_message_page_inbox_customer'
                   AND source = 'v591' AND is_active AND NOT is_delete AND detail_status_id = 21 AND quota_effect = 'no_count'
                   AND target_streak_effect = 'ignore' AND target_effect = 'complete' AND campaign_effect = 'none' AND run_effect = 'continue') THEN
    RAISE EXCEPTION 'V776: dòng chính sách FB26 hộp thư Page khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed' AND status_value = 'thất bại') THEN
    RAISE EXCEPTION 'V776: trạng thái 21 không phải "thất bại"';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND jsonb_typeof(value::jsonb->'knownCodes') = 'array') THEN
    RAISE EXCEPTION 'V776: dòng engine.error_watch không có knownCodes';
  END IF;
END $pre$;

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', 'err_fb_page_inbox_duplicate_name', 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người', 'V776 (engine v2): Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người', NULL, NULL, '{}', false, false, 'fixed_minutes',
  '{}', '{}', true, false, 'FB61', 'target_permanent', 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người', NULL);

UPDATE public.auto_error SET customer_title = 'Không mở được đúng cuộc trò chuyện của khách này trên Page nên chưa gửi', noti_campaign = 'Không mở được đúng cuộc trò chuyện của khách này trên Page nên chưa gửi', noti_running_process = 'Không mở được đúng cuộc trò chuyện của khách này trên Page nên chưa gửi',
  updated_at = now()
 WHERE error_code = 'err_fb_page_inbox_wrong_conversation' AND customer_title = 'Chưa xác minh được người nhận trên Page';

INSERT INTO public.auto_outcome_policies (error_code, action_code, campaign_action_id, detail_status_id, detail_mode, log_template, campaign_note_template, quota_effect, target_streak_effect, streak_threshold, target_effect, remaining_steps, lock_action_codes, lock_mode, run_effect, pace_mode, campaign_effect, account_effect, login_effect, description, source) VALUES
  ('err_fb_page_inbox_duplicate_name', 'fb_message_page_inbox_customer', NULL, 21, 'write', 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người', 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người (FB61).', 'no_count', 'ignore', NULL, 'complete', 'skip', ARRAY[]::text[], 'fixed_minutes', 'continue', 'full', 'none', 'none', 'none', '[anh chốt 12/12] FB61 hộp thư Page: có từ 2 cuộc trò chuyện đúng y tên khách, không biết ai là khách nên không gửi; như FB26: đóng data, ghi thất bại, không tính lượt, không cộng chuỗi, chạy tiếp.', 'v776'),
  ('err_fb_page_inbox_wrong_conversation', 'fb_message_page_inbox_customer', NULL, 21, 'write', 'Không mở được đúng cuộc trò chuyện của khách này trên Page nên chưa gửi', 'Không mở được đúng cuộc trò chuyện của khách này trên Page nên chưa gửi (FB24).', 'no_count', 'ignore', NULL, 'complete', 'continue', ARRAY[]::text[], 'fixed_minutes', 'continue', 'full', 'none', 'none', 'none', '[anh chốt 12/12] FB24 hộp thư Page: câu mới, ghi thất bại thay không tồn tại (khách vẫn có trên Page); đóng data, không tính lượt, không cộng chuỗi, chạy tiếp như trước.', 'v776');

UPDATE public.auto_blocks SET code = replace(code, $v776$  rowPick.waitMs = Date.now() - pickStarted
  if (picked) {
$v776$, $v776$  rowPick.waitMs = Date.now() - pickStarted
  // Page có từ 2 cuộc trò chuyện đúng y tên khách: không biết người nào là khách nên không bấm, không đọc tên khung chat (khung có thể đang là
  // khách trước cùng tên), không gửi. Trả mã thẳng, không qua dấu hiệu lỗi. Chưa nhập hay gửi gì.
  if (!picked && rowPick.matches >= 2) {
    const duplicateMessage = 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người'
    return {
      error: duplicateMessage, reason: 'duplicate_name', customerName, customerPsid, ...searchExtra,
      actionResult: {
        actionCode: 'fb_message_page_inbox_customer', statusCode: 'campaign_detail_failed', errorCode: 'err_fb_page_inbox_duplicate_name',
        inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: duplicateMessage,
        data: { source: 'fb_send_page_inbox_message', reason: 'duplicate_name', rowPick }
      }
    }
  }
  if (picked) {
$v776$), updated_at = now()
 WHERE id = 2885 AND strpos(code, $v776$  rowPick.waitMs = Date.now() - pickStarted
  // Page có từ 2 cuộc trò chuyện đúng y tên khách: không biết người nào là khách nên không bấm, không đọc tên khung chat (khung có thể đang là
  // khách trước cùng tên), không gửi. Trả mã thẳng, không qua dấu hiệu lỗi. Chưa nhập hay gửi gì.
  if (!picked && rowPick.matches >= 2) {
    const duplicateMessage = 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người'
    return {
      error: duplicateMessage, reason: 'duplicate_name', customerName, customerPsid, ...searchExtra,
      actionResult: {
        actionCode: 'fb_message_page_inbox_customer', statusCode: 'campaign_detail_failed', errorCode: 'err_fb_page_inbox_duplicate_name',
        inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: duplicateMessage,
        data: { source: 'fb_send_page_inbox_message', reason: 'duplicate_name', rowPick }
      }
    }
  }
  if (picked) {
$v776$) = 0;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = 'e43d2545c61d468f104ba5a1c5cb3a53', updated_at = now()
 WHERE id = 20 AND block_id = 2885 AND reviewed_code_md5 = 'cba7b3598aae099d2dabecb79f74c91a';

UPDATE public.auto_system_settings
   SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb->'knownCodes') || jsonb_build_array('err_fb_page_inbox_duplicate_name'::text))::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND NOT ((value::jsonb->'knownCodes') ? 'err_fb_page_inbox_duplicate_name');

DO $post$
DECLARE v_p jsonb; v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2885 AND md5(code) = 'e43d2545c61d468f104ba5a1c5cb3a53') THEN
    RAISE EXCEPTION 'V776 postflight: code khối 2885 không ra đúng bản mong đợi (md5 e43d2545c61d468f104ba5a1c5cb3a53)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2885 AND reviewed_code_md5 IS DISTINCT FROM 'e43d2545c61d468f104ba5a1c5cb3a53') THEN
    RAISE EXCEPTION 'V776 postflight: danh mục bước của khối 2885 chưa ghi md5 mới';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '819aaddca8f24b6b4e7aab08f927f4ac' THEN
    RAISE EXCEPTION 'V776 postflight: dòng facebook.error_signs đã đổi';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = 'v776' AND is_active AND NOT is_delete;
  IF v_n <> 2 THEN RAISE EXCEPTION 'V776 postflight: % dòng chính sách mới', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_page_inbox_duplicate_name' AND public_code = 'FB61' AND is_active
                   AND customer_title = 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người' AND customer_help IS NULL AND error_class = 'target_permanent') THEN
    RAISE EXCEPTION 'V776 postflight: mã FB61';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_page_inbox_wrong_conversation' AND customer_title = 'Không mở được đúng cuộc trò chuyện của khách này trên Page nên chưa gửi' AND noti_campaign = 'Không mở được đúng cuộc trò chuyện của khách này trên Page nên chưa gửi'
                   AND noti_running_process = 'Không mở được đúng cuộc trò chuyện của khách này trên Page nên chưa gửi') THEN
    RAISE EXCEPTION 'V776 postflight: câu mã FB24';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? 'err_fb_page_inbox_duplicate_name') THEN
    RAISE EXCEPTION 'V776 postflight: knownCodes chưa có FB61';
  END IF;

  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_duplicate_name', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'before_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL
     OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
     OR v_p->>'detail_mode' IS DISTINCT FROM 'write'
     OR v_p->>'log_template' IS DISTINCT FROM 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người' THEN
    RAISE EXCEPTION 'V776 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_duplicate_name', 'before_send', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_duplicate_name', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'in_flight');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL
     OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
     OR v_p->>'detail_mode' IS DISTINCT FROM 'write'
     OR v_p->>'log_template' IS DISTINCT FROM 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người' THEN
    RAISE EXCEPTION 'V776 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_duplicate_name', 'in_flight', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_duplicate_name', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'after_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL
     OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
     OR v_p->>'detail_mode' IS DISTINCT FROM 'write'
     OR v_p->>'log_template' IS DISTINCT FROM 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người' THEN
    RAISE EXCEPTION 'V776 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_duplicate_name', 'after_send', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_wrong_conversation', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'before_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL
     OR v_p->>'remaining_steps' IS DISTINCT FROM 'continue'
     OR v_p->>'detail_mode' IS DISTINCT FROM 'write'
     OR v_p->>'log_template' IS DISTINCT FROM 'Không mở được đúng cuộc trò chuyện của khách này trên Page nên chưa gửi' THEN
    RAISE EXCEPTION 'V776 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_wrong_conversation', 'before_send', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_wrong_conversation', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'in_flight');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL
     OR v_p->>'remaining_steps' IS DISTINCT FROM 'continue'
     OR v_p->>'detail_mode' IS DISTINCT FROM 'write'
     OR v_p->>'log_template' IS DISTINCT FROM 'Không mở được đúng cuộc trò chuyện của khách này trên Page nên chưa gửi' THEN
    RAISE EXCEPTION 'V776 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_wrong_conversation', 'in_flight', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_wrong_conversation', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'after_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL
     OR v_p->>'remaining_steps' IS DISTINCT FROM 'continue'
     OR v_p->>'detail_mode' IS DISTINCT FROM 'write'
     OR v_p->>'log_template' IS DISTINCT FROM 'Không mở được đúng cuộc trò chuyện của khách này trên Page nên chưa gửi' THEN
    RAISE EXCEPTION 'V776 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_wrong_conversation', 'after_send', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_cannot_reply_blocked_by_user', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'before_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL
     OR v_p->>'log_template' IS DISTINCT FROM 'Page không gửi được tin cho người này nữa' THEN
    RAISE EXCEPTION 'V776 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_cannot_reply_blocked_by_user', 'before_send', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_cannot_reply_blocked_by_user', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'in_flight');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL
     OR v_p->>'log_template' IS DISTINCT FROM 'Page không gửi được tin cho người này nữa' THEN
    RAISE EXCEPTION 'V776 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_cannot_reply_blocked_by_user', 'in_flight', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_cannot_reply_blocked_by_user', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'after_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL
     OR v_p->>'log_template' IS DISTINCT FROM 'Page không gửi được tin cho người này nữa' THEN
    RAISE EXCEPTION 'V776 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_cannot_reply_blocked_by_user', 'after_send', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_conversation_load_failed', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'before_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL
     OR v_p->>'log_template' IS DISTINCT FROM 'Facebook báo lỗi khi mở cuộc trò chuyện với người này' THEN
    RAISE EXCEPTION 'V776 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_conversation_load_failed', 'before_send', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_conversation_load_failed', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'in_flight');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL
     OR v_p->>'log_template' IS DISTINCT FROM 'Facebook báo lỗi khi mở cuộc trò chuyện với người này' THEN
    RAISE EXCEPTION 'V776 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_conversation_load_failed', 'in_flight', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_conversation_load_failed', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'after_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL
     OR v_p->>'log_template' IS DISTINCT FROM 'Facebook báo lỗi khi mở cuộc trò chuyện với người này' THEN
    RAISE EXCEPTION 'V776 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_conversation_load_failed', 'after_send', v_p;
  END IF;

  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_message_page_inbox_customer', 'before_send',
    '{"kind":"block","code":"err_fb_page_inbox_duplicate_name","errorCode":"err_fb_page_inbox_duplicate_name","message":"Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người"}'::jsonb) c;
  IF v_text IS DISTINCT FROM 'err_fb_page_inbox_duplicate_name' THEN RAISE EXCEPTION 'V776 postflight: tín hiệu % ra %', 'err_fb_page_inbox_duplicate_name', v_text; END IF;
  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_message_page_inbox_customer', 'before_send',
    '{"kind":"block","code":"err_fb_page_inbox_wrong_conversation","errorCode":"err_fb_page_inbox_wrong_conversation","message":"Không tìm thấy khách inbox page A: Không tìm thấy đúng khách hàng trong inbox page"}'::jsonb) c;
  IF v_text IS DISTINCT FROM 'err_fb_page_inbox_wrong_conversation' THEN RAISE EXCEPTION 'V776 postflight: tín hiệu % ra %', 'err_fb_page_inbox_wrong_conversation', v_text; END IF;
END $post$;

COMMIT;
