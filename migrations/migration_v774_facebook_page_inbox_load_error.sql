-- migration_v774_facebook_page_inbox_load_error: hộp thư Page không thấy ô nhập tin mà khung hội thoại hiện "Đã xảy ra lỗi khi tải trải nghiệm của bạn" thì ra FB60 thay FB46.
-- Anh chốt 12/12/2026 (docs/ENGINE_V2_FACEBOOK_PAGE_INBOX_LOAD_ERROR_V774.md). Sinh bằng scripts/build-v774-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v774-live-20261212.json, khối dựng từ scripts/build-v773-sql.cjs), không sửa tay. Chỉ dữ liệu, không DDL
-- (không nạp lại schema PostgREST).
--   * Element mới FbPageInboxThreadLoadErrorNotice ở auto_elements (sửa XPath ở màn Element khi Facebook đổi chữ).
--   * Bản "[engine]" của khối gửi tin hộp thư Page (2885; bộ cũ 2679 không đổi): không thấy ô nhập tin thì dò thêm chữ đó, thấy thì báo câu riêng.
--   * Dấu hiệu "message" ở facebook.error_signs đổi câu đó ra FB60 (thay err_undefined như FB46).
--   * Mã mới FB60 "Facebook báo lỗi khi mở cuộc trò chuyện với người này", chính sách hộp thư Page chép từ FB26: đóng data, ghi thất bại, không tính lượt, không cộng chuỗi, chạy tiếp.
--   * Thêm FB60 vào engine.error_watch.knownCodes như FB26 (bộ kiểm lỗi không mở ca "mã chưa có kết luận").
-- Không thấy chữ đó thì vẫn FB46 như V575. Gỡ: rollback_v774_facebook_page_inbox_load_error.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v774_%') THEN
      RAISE EXCEPTION 'V774: sổ migration đã có migration_v774_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2885 AND name = '[engine] fb_send_page_inbox_message' AND md5(code) = 'ebbb9b3f2a3882515859022f1d3b9281') THEN
    RAISE EXCEPTION 'V774: khối 2885 khác bản V773 đã đọc (md5 ebbb9b3f2a3882515859022f1d3b9281), đọc lại và sinh lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_copies WHERE engine_block_id = 2885 AND source_block_id = 2679) THEN
    RAISE EXCEPTION 'V774: thiếu sổ chép khối 2885';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = 2885;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V774: khối 2885 có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = 20 AND block_id = 2885 AND commit_level = 1
                   AND send_ops = '[]'::jsonb AND reviewed_code_md5 = 'ebbb9b3f2a3882515859022f1d3b9281') THEN
    RAISE EXCEPTION 'V774: dòng danh mục bước 20 khác bản đã đọc';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM 'ef02da449f25993892db25ee4086319f' THEN
    RAISE EXCEPTION 'V774: dòng facebook.error_signs đã đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'FbPageInboxThreadLoadErrorNotice') THEN
    RAISE EXCEPTION 'V774: đã có element FbPageInboxThreadLoadErrorNotice';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_page_inbox_conversation_load_failed' OR public_code = 'FB60') THEN
    RAISE EXCEPTION 'V774: đã có mã FB60';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_page_inbox_message_box_not_found' AND public_code = 'FB46' AND is_active AND NOT is_delete) THEN
    RAISE EXCEPTION 'V774: thiếu mã FB46';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v774') THEN
    RAISE EXCEPTION 'V774: đã có dòng chính sách nguồn v774';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = 'err_fb_page_inbox_cannot_reply_blocked_by_user' AND action_code = 'fb_message_page_inbox_customer'
                   AND source = 'v591' AND is_active AND NOT is_delete AND detail_status_id = 21 AND quota_effect = 'no_count'
                   AND target_streak_effect = 'ignore' AND target_effect = 'complete' AND campaign_effect = 'none' AND run_effect = 'continue') THEN
    RAISE EXCEPTION 'V774: dòng chính sách FB26 hộp thư Page khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed' AND status_value = 'thất bại') THEN
    RAISE EXCEPTION 'V774: trạng thái 21 không phải "thất bại"';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND jsonb_typeof(value::jsonb->'knownCodes') = 'array') THEN
    RAISE EXCEPTION 'V774: dòng engine.error_watch không có knownCodes';
  END IF;
END $pre$;

INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin, staff_id, organization_id) VALUES
  ('FbPageInboxThreadLoadErrorNotice', '//*[@data-pagelet=''BizInboxDetailSectionWrapper'']//*[@role=''heading'' and normalize-space(.)=''Đã xảy ra lỗi.'']/following-sibling::*[starts-with(normalize-space(.), ''Đã xảy ra lỗi khi tải trải nghiệm của bạn'')]', 'V774: chữ Facebook ghi ở khung hội thoại hộp thư Page khi không mở được cuộc trò chuyện (FB60). Thêm bản tiếng Anh bằng | khi có mẫu.', 'facebook', true, NULL, NULL);

UPDATE public.auto_blocks SET code = replace(code, $v774$const identityRequiredNoticeXpath = await helpers.element('FbPageInboxIdentityRequiredNotice')
$v774$, $v774$const identityRequiredNoticeXpath = await helpers.element('FbPageInboxIdentityRequiredNotice')
const threadLoadErrorNoticeXpath = await helpers.element('FbPageInboxThreadLoadErrorNotice')
$v774$), updated_at = now()
 WHERE id = 2885 AND strpos(code, $v774$const identityRequiredNoticeXpath = await helpers.element('FbPageInboxIdentityRequiredNotice')
const threadLoadErrorNoticeXpath = await helpers.element('FbPageInboxThreadLoadErrorNotice')
$v774$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v774$      throw new Error('Page không gửi được tin cho người này nữa')
    }
    throw new Error('Không tìm thấy ô để nhập tin nhắn')
$v774$, $v774$      throw new Error('Page không gửi được tin cho người này nữa')
    }
    const loadErrorNotice = await dom('exists', { selector: threadLoadErrorNoticeXpath }).catch(() => null)
    if (loadErrorNotice && loadErrorNotice.ok === true) {
      throw new Error('Facebook báo lỗi khi mở cuộc trò chuyện với người này')
    }
    throw new Error('Không tìm thấy ô để nhập tin nhắn')
$v774$), updated_at = now()
 WHERE id = 2885 AND strpos(code, $v774$      throw new Error('Page không gửi được tin cho người này nữa')
    }
    const loadErrorNotice = await dom('exists', { selector: threadLoadErrorNoticeXpath }).catch(() => null)
    if (loadErrorNotice && loadErrorNotice.ok === true) {
      throw new Error('Facebook báo lỗi khi mở cuộc trò chuyện với người này')
    }
    throw new Error('Không tìm thấy ô để nhập tin nhắn')
$v774$) = 0;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = 'd8aae106be2ab1f2cddf924567fd773f', updated_at = now()
 WHERE id = 20 AND block_id = 2885 AND reviewed_code_md5 = 'ebbb9b3f2a3882515859022f1d3b9281';

UPDATE public.auto_system_settings SET value = '[{"code":"err_fb_page_inbox_customer_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy khách hàng trong inbox page"]},{"code":"err_fb_page_inbox_wrong_conversation","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy đúng khách hàng trong inbox page"]},{"code":"err_fb_upload_form_changed","source":"message","actions":[],"phases":["before_send"],"replaces":[],"texts":["Cần đúng 1 input file trong form đăng bài, tìm thấy 0","Input trong form không nhận ảnh/video"]},{"code":"err_fb_group_cannot_post_unavailable","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Bạn hiện không xem được nội dung này","This content isn''t available right now"]},{"code":"err_fb_group_cannot_post_not_member","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Tham gia nhóm","Join group"]},{"code":"err_fb_comment_box_not_found","source":"message","actions":["fb_comment"],"phases":[],"replaces":[],"texts":["waitForSelector timeout"]},{"code":"err_fb_page_inbox_identity_required","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Facebook yêu cầu xác nhận danh tính trước khi Page gửi tin"]},{"code":"err_fb_page_inbox_cannot_reply_blocked_by_user","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Page không gửi được tin cho người này nữa"]},{"code":"err_fb_page_inbox_conversation_load_failed","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Facebook báo lỗi khi mở cuộc trò chuyện với người này"]},{"code":"err_fb_page_inbox_message_box_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Không tìm thấy ô để nhập tin nhắn"]},{"code":"err_fb_group_post_request_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook báo gặp sự cố khi đăng bài"]},{"code":"err_fb_group_post_upload_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh hoặc video lên"]},{"code":"err_fb_account_access_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook đang giới hạn quyền truy cập của tài khoản"]},{"code":"err_fb_messenger_recipient_cannot_access_chat","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Người này chưa đăng nhập Messenger nên chưa nhận được tin"]},{"code":"err_fb_messenger_unavailable_target_not_messageable","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Facebook chỉ cho nhắn tin khi đã kết bạn với người này"]},{"code":"err_fb_ai_filter_unavailable","source":"message","actions":[],"phases":[],"replaces":[],"texts":["AI lọc bài tạm thời không dùng được"]},{"code":"err_fb_group_member_post_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này"]},{"code":"err_fb_messenger_old_chat_not_opened","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Không mở được đoạn chat cũ để gửi tin cho người này"]},{"code":"err_fb_group_post_upload_failed_while_posting","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm"]},{"code":"err_fb_post_not_confirmed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Chưa xác nhận được bài đã đăng"]},{"code":"err_fb_feature_blocked","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook đang tạm chặn tính năng này của tài khoản"]},{"code":"err_fb_group_composer_dialog_not_opened","source":"message","actions":["fb_post_group"],"phases":["before_send"],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Facebook không mở khung viết bài, chưa đăng bài, sẽ thử lại sau"]}]', updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = 'ef02da449f25993892db25ee4086319f';

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', 'err_fb_page_inbox_conversation_load_failed', 'Facebook báo lỗi khi mở cuộc trò chuyện với người này', 'V774 (engine v2): Facebook báo lỗi khi mở cuộc trò chuyện với người này', NULL, NULL, '{}', false, false, 'fixed_minutes',
  '{}', '{}', true, false, 'FB60', 'target_permanent', 'Facebook báo lỗi khi mở cuộc trò chuyện với người này', NULL);

INSERT INTO public.auto_outcome_policies (error_code, action_code, campaign_action_id, detail_status_id, detail_mode, log_template, campaign_note_template, quota_effect, target_streak_effect, streak_threshold, target_effect, remaining_steps, lock_action_codes, lock_mode, run_effect, pace_mode, campaign_effect, account_effect, login_effect, description, source) VALUES
  ('err_fb_page_inbox_conversation_load_failed', 'fb_message_page_inbox_customer', NULL, 21, 'write', 'Facebook báo lỗi khi mở cuộc trò chuyện với người này', 'Facebook báo lỗi khi mở cuộc trò chuyện với người này (FB60).', 'no_count', 'ignore', NULL, 'complete', 'skip', ARRAY[]::text[], 'fixed_minutes', 'continue', 'full', 'none', 'none', 'none', '[anh chốt 12/12] FB60 hộp thư Page: khung hội thoại hiện "Đã xảy ra lỗi khi tải trải nghiệm của bạn" thay ô nhập tin; như FB26: đóng data, ghi thất bại, không tính lượt, không cộng chuỗi, chạy tiếp.', 'v774');

UPDATE public.auto_system_settings
   SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb->'knownCodes') || jsonb_build_array('err_fb_page_inbox_conversation_load_failed'::text))::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND NOT ((value::jsonb->'knownCodes') ? 'err_fb_page_inbox_conversation_load_failed');

DO $post$
DECLARE v_p jsonb; v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2885 AND md5(code) = 'd8aae106be2ab1f2cddf924567fd773f') THEN
    RAISE EXCEPTION 'V774 postflight: code khối 2885 không ra đúng bản mong đợi (md5 d8aae106be2ab1f2cddf924567fd773f)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2885 AND reviewed_code_md5 IS DISTINCT FROM 'd8aae106be2ab1f2cddf924567fd773f') THEN
    RAISE EXCEPTION 'V774 postflight: danh mục bước của khối 2885 chưa ghi md5 mới';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '819aaddca8f24b6b4e7aab08f927f4ac' THEN
    RAISE EXCEPTION 'V774 postflight: dòng facebook.error_signs';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'FbPageInboxThreadLoadErrorNotice' AND xpath = '//*[@data-pagelet=''BizInboxDetailSectionWrapper'']//*[@role=''heading'' and normalize-space(.)=''Đã xảy ra lỗi.'']/following-sibling::*[starts-with(normalize-space(.), ''Đã xảy ra lỗi khi tải trải nghiệm của bạn'')]') THEN
    RAISE EXCEPTION 'V774 postflight: element mới';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = 'v774' AND is_active AND NOT is_delete;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V774 postflight: % dòng chính sách mới', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_page_inbox_conversation_load_failed' AND public_code = 'FB60' AND is_active
                   AND customer_title = 'Facebook báo lỗi khi mở cuộc trò chuyện với người này' AND customer_help IS NULL AND error_class = 'target_permanent') THEN
    RAISE EXCEPTION 'V774 postflight: mã FB60';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? 'err_fb_page_inbox_conversation_load_failed') THEN
    RAISE EXCEPTION 'V774 postflight: knownCodes chưa có FB60';
  END IF;

  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_conversation_load_failed', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'before_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
     OR v_p->>'log_template' IS DISTINCT FROM 'Facebook báo lỗi khi mở cuộc trò chuyện với người này'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL THEN
    RAISE EXCEPTION 'V774 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_conversation_load_failed', 'before_send', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_conversation_load_failed', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'in_flight');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
     OR v_p->>'log_template' IS DISTINCT FROM 'Facebook báo lỗi khi mở cuộc trò chuyện với người này'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL THEN
    RAISE EXCEPTION 'V774 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_conversation_load_failed', 'in_flight', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_conversation_load_failed', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'after_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
     OR v_p->>'log_template' IS DISTINCT FROM 'Facebook báo lỗi khi mở cuộc trò chuyện với người này'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL THEN
    RAISE EXCEPTION 'V774 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_conversation_load_failed', 'after_send', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_cannot_reply_blocked_by_user', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'before_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'log_template' IS DISTINCT FROM 'Page không gửi được tin cho người này nữa'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL THEN
    RAISE EXCEPTION 'V774 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_cannot_reply_blocked_by_user', 'before_send', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_cannot_reply_blocked_by_user', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'in_flight');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'log_template' IS DISTINCT FROM 'Page không gửi được tin cho người này nữa'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL THEN
    RAISE EXCEPTION 'V774 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_cannot_reply_blocked_by_user', 'in_flight', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_cannot_reply_blocked_by_user', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'after_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'log_template' IS DISTINCT FROM 'Page không gửi được tin cho người này nữa'
     OR v_p->>'streak_threshold' IS DISTINCT FROM NULL THEN
    RAISE EXCEPTION 'V774 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_cannot_reply_blocked_by_user', 'after_send', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_message_box_not_found', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'before_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'increment'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'pause'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '22'
     OR v_p->>'streak_threshold' IS DISTINCT FROM '8' THEN
    RAISE EXCEPTION 'V774 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_message_box_not_found', 'before_send', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_message_box_not_found', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'in_flight');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'increment'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'pause'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '22'
     OR v_p->>'streak_threshold' IS DISTINCT FROM '8' THEN
    RAISE EXCEPTION 'V774 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_message_box_not_found', 'in_flight', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_message_box_not_found', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'after_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'increment'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'pause'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_status_id' IS DISTINCT FROM '22'
     OR v_p->>'streak_threshold' IS DISTINCT FROM '8' THEN
    RAISE EXCEPTION 'V774 postflight: chính sách % (%) ra %', 'err_fb_page_inbox_message_box_not_found', 'after_send', v_p;
  END IF;

  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_message_page_inbox_customer', 'in_flight',
    '{"kind":"block","code":"err_fb_page_inbox_conversation_load_failed","errorCode":"err_fb_page_inbox_conversation_load_failed","message":"Lỗi nhắn tin khách inbox page đến A: Facebook báo lỗi khi mở cuộc trò chuyện với người này"}'::jsonb) c;
  IF v_text IS DISTINCT FROM 'err_fb_page_inbox_conversation_load_failed' THEN RAISE EXCEPTION 'V774 postflight: tín hiệu % ra %', 'err_fb_page_inbox_conversation_load_failed', v_text; END IF;
  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_message_page_inbox_customer', 'in_flight',
    '{"kind":"block","code":"err_fb_page_inbox_cannot_reply_blocked_by_user","errorCode":"err_fb_page_inbox_cannot_reply_blocked_by_user","message":"Lỗi nhắn tin khách inbox page đến A: Page không gửi được tin cho người này nữa"}'::jsonb) c;
  IF v_text IS DISTINCT FROM 'err_fb_page_inbox_cannot_reply_blocked_by_user' THEN RAISE EXCEPTION 'V774 postflight: tín hiệu % ra %', 'err_fb_page_inbox_cannot_reply_blocked_by_user', v_text; END IF;
  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_message_page_inbox_customer', 'in_flight',
    '{"kind":"block","code":"err_fb_page_inbox_message_box_not_found","errorCode":"err_fb_page_inbox_message_box_not_found","message":"Lỗi nhắn tin khách inbox page đến A: Không tìm thấy ô để nhập tin nhắn"}'::jsonb) c;
  IF v_text IS DISTINCT FROM 'err_fb_page_inbox_message_box_not_found' THEN RAISE EXCEPTION 'V774 postflight: tín hiệu % ra %', 'err_fb_page_inbox_message_box_not_found', v_text; END IF;
END $post$;

COMMIT;
