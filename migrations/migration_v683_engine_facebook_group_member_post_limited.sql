-- migration_v683_engine_facebook_group_member_post_limited: đăng nhóm bị Facebook từ chối (chữ đỏ FB48 trong hộp Tạo bài viết) mà trang nhóm có băng "Quản trị viên đã giới hạn để bạn…"
-- thì báo mã mới FB54 "Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này". Anh chốt 29/11/2026 (câu 11742 của hộp thư lỗi;
-- docs/ENGINE_V2_FACEBOOK_GROUP_MEMBER_POST_LIMITED_V683.md). Sinh bằng scripts/build-v683-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v683-live-20261129.json), không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST).
--   * Element mới GroupMemberPostLimitNotice: băng trên trang nhóm (role=main, ngoài hộp thoại / bài viết / ô soạn).
--   * Bản "[engine]" của block chờ form đăng nhóm đóng (2871; bộ cũ 2624 không đổi): hết giờ, thấy chữ đỏ FB48 và có băng thì trả câu
--     FB54; không có băng thì vẫn câu FB48.
--   * Một dấu hiệu "message" ở facebook.error_signs đổi câu đó ra mã mới (dòng lịch sử đăng nhóm không mã).
--   * FB54: ghi thất bại, data đóng như FB48, không tính lượt, không cộng chuỗi; chiến dịch chạy tiếp, tài khoản không khoá.
-- Gỡ: rollback_v683_engine_facebook_group_member_post_limited.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v683_%') THEN
      RAISE EXCEPTION 'V683: sổ migration đã có migration_v683_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND name = '[engine] fb_verify_group_post_form_closed' AND md5(code) = '2ce23f2d9453593e9527065ba5a9b4c5') THEN
    RAISE EXCEPTION 'V683: block 2871 khác bản đã đọc (md5 2ce23f2d9453593e9527065ba5a9b4c5), đọc lại và sinh lại';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = 2871;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V683: block 2871 có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = 4 AND block_id = 2871 AND commit_level = 1
                   AND send_ops = '[]'::jsonb AND reviewed_code_md5 = '2ce23f2d9453593e9527065ba5a9b4c5') THEN
    RAISE EXCEPTION 'V683: dòng danh mục bước 4 khác bản đã đọc';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '3c9abdeca0782d4caf0f159637074d91' THEN
    RAISE EXCEPTION 'V683: dòng facebook.error_signs đã đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'GroupMemberPostLimitNotice') THEN
    RAISE EXCEPTION 'V683: đã có element GroupMemberPostLimitNotice';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'GroupPostRequestFailedNotice')
     OR NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'GroupPostSubmitButtonAfterClick') THEN
    RAISE EXCEPTION 'V683: thiếu element block 2871 đang dùng';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_group_post_request_failed' AND public_code = 'FB48' AND is_active AND NOT is_delete
                   AND error_class = 'target_permanent') THEN
    RAISE EXCEPTION 'V683: mã FB48 khác bản đã đọc';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_group_member_post_limited' OR public_code = 'FB54') THEN
    RAISE EXCEPTION 'V683: đã có mã FB54';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v683' OR error_code = 'err_fb_group_member_post_limited') THEN
    RAISE EXCEPTION 'V683: đã có chính sách nguồn v683 hoặc của mã mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed' AND status_value = 'thất bại') THEN
    RAISE EXCEPTION 'V683: trạng thái 21 không phải "thất bại"';
  END IF;
END $pre$;

INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin, staff_id, organization_id) VALUES
  ('GroupMemberPostLimitNotice', '//*[@role=''main'']//text()[contains(., ''Quản trị viên đã giới hạn để bạn'')][not(ancestor::*[@role=''dialog'' or @role=''article'' or @contenteditable=''true''])]/..', 'V683: băng "Hoạt động của bạn bị giới hạn — Quản trị viên đã giới hạn để bạn…" trên trang nhóm (ngoài hộp Tạo bài viết); block 2871 dò khi đã thấy chữ đỏ FB48 để báo FB54. Thêm bản tiếng Anh bằng | khi có mẫu.', 'facebook', true, NULL, NULL);

UPDATE public.auto_blocks SET code = replace(code, $v683$const frequencyLimitNotice = await helpers.element('GroupPostFrequencyLimitNotice');
$v683$, $v683$const frequencyLimitNotice = await helpers.element('GroupPostFrequencyLimitNotice');
const memberPostLimitNotice = await helpers.element('GroupMemberPostLimitNotice');
$v683$), updated_at = now()
 WHERE id = 2871 AND strpos(code, $v683$const frequencyLimitNotice = await helpers.element('GroupPostFrequencyLimitNotice');
const memberPostLimitNotice = await helpers.element('GroupMemberPostLimitNotice');
$v683$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v683$  } else if (await hasVisibleElement(requestFailedNotice)) {
    message = 'Facebook báo gặp sự cố khi đăng bài';
  } else {
$v683$, $v683$  } else if (await hasVisibleElement(requestFailedNotice)) {
    // V683: trang nhóm (ngoài hộp) có băng "Quản trị viên đã giới hạn để bạn…" thì báo đúng lý do (FB54); không có băng thì như V597 (FB48).
    message = await hasVisibleElement(memberPostLimitNotice)
      ? 'Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này'
      : 'Facebook báo gặp sự cố khi đăng bài';
  } else {
$v683$), updated_at = now()
 WHERE id = 2871 AND strpos(code, $v683$  } else if (await hasVisibleElement(requestFailedNotice)) {
    // V683: trang nhóm (ngoài hộp) có băng "Quản trị viên đã giới hạn để bạn…" thì báo đúng lý do (FB54); không có băng thì như V597 (FB48).
    message = await hasVisibleElement(memberPostLimitNotice)
      ? 'Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này'
      : 'Facebook báo gặp sự cố khi đăng bài';
  } else {
$v683$) = 0;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '2b1b231c9a1d978c427590168c102415', updated_at = now()
 WHERE id = 4 AND block_id = 2871 AND reviewed_code_md5 = '2ce23f2d9453593e9527065ba5a9b4c5';

UPDATE public.auto_system_settings SET value = '[{"code":"err_fb_page_inbox_customer_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy khách hàng trong inbox page"]},{"code":"err_fb_page_inbox_wrong_conversation","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy đúng khách hàng trong inbox page"]},{"code":"err_fb_upload_form_changed","source":"message","actions":[],"phases":["before_send"],"replaces":[],"texts":["Cần đúng 1 input file trong form đăng bài, tìm thấy 0","Input trong form không nhận ảnh/video"]},{"code":"err_fb_group_cannot_post_unavailable","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Bạn hiện không xem được nội dung này","This content isn''t available right now"]},{"code":"err_fb_group_cannot_post_not_member","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Tham gia nhóm","Join group"]},{"code":"err_fb_comment_box_not_found","source":"message","actions":["fb_comment"],"phases":[],"replaces":[],"texts":["waitForSelector timeout"]},{"code":"err_fb_page_inbox_identity_required","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Facebook yêu cầu xác nhận danh tính trước khi Page gửi tin"]},{"code":"err_fb_page_inbox_cannot_reply_blocked_by_user","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Page không gửi được tin cho người này nữa"]},{"code":"err_fb_page_inbox_message_box_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Không tìm thấy ô để nhập tin nhắn"]},{"code":"err_fb_group_post_request_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook báo gặp sự cố khi đăng bài"]},{"code":"err_fb_group_post_upload_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh hoặc video lên"]},{"code":"err_fb_account_access_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook đang giới hạn quyền truy cập của tài khoản"]},{"code":"err_fb_messenger_recipient_cannot_access_chat","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Người này chưa đăng nhập Messenger nên chưa nhận được tin"]},{"code":"err_fb_messenger_unavailable_target_not_messageable","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Facebook chỉ cho nhắn tin khi đã kết bạn với người này"]},{"code":"err_fb_ai_filter_unavailable","source":"message","actions":[],"phases":[],"replaces":[],"texts":["AI lọc bài tạm thời không dùng được"]},{"code":"err_fb_group_member_post_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này"]}]', updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = '3c9abdeca0782d4caf0f159637074d91';

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES
  ('engine v2', 'err_fb_group_member_post_limited', 'Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này', 'V683 (engine v2): Đăng nhóm: hộp Tạo bài viết chưa đóng, Facebook ghi "Chúng tôi gặp sự cố khi hoàn tất yêu cầu của bạn" và trang nhóm có băng "Quản trị viên đã giới hạn để bạn…".', NULL, NULL, '{}', false, false, 'fixed_minutes',
   '{}', '{}', true, false, 'FB54', 'target_permanent', 'Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này', NULL);

INSERT INTO public.auto_outcome_policies (error_code, action_code, campaign_action_id, detail_status_id, detail_mode, log_template, campaign_note_template, quota_effect, target_streak_effect, streak_threshold, target_effect, remaining_steps, lock_action_codes, lock_mode, run_effect, pace_mode, campaign_effect, account_effect, login_effect, description, source) VALUES
  ('err_fb_group_member_post_limited', 'fb_post_group', NULL, 21, 'inherit', '{message}', NULL, 'no_count', 'ignore', NULL, 'complete', 'continue', ARRAY[]::text[], 'fixed_minutes', 'continue', 'full', 'none', 'none', 'none', '[anh chốt 29/11, câu 11742] FB54 đăng nhóm: Facebook từ chối bài và trang nhóm ghi quản trị viên đã giới hạn tài khoản; ghi thất bại, data đóng như FB48, không tính lượt, không cộng chuỗi.', 'v683');

DO $post$
DECLARE v_p jsonb; v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND md5(code) = '2b1b231c9a1d978c427590168c102415') THEN
    RAISE EXCEPTION 'V683 postflight: code block 2871 không ra đúng bản mong đợi (md5 2b1b231c9a1d978c427590168c102415)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2624 AND md5(code) = 'e433ac1a58ac08535c53010fdc5e9ba7') THEN
    RAISE EXCEPTION 'V683 postflight: block bộ cũ 2624 bị đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2871 AND reviewed_code_md5 IS DISTINCT FROM '2b1b231c9a1d978c427590168c102415') THEN
    RAISE EXCEPTION 'V683 postflight: danh mục bước của block 2871 chưa ghi md5 mới';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '0d3968a27dd9f47b87fb75731a4f950f' THEN
    RAISE EXCEPTION 'V683 postflight: dòng facebook.error_signs';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_elements WHERE name = 'GroupMemberPostLimitNotice' AND xpath = '//*[@role=''main'']//text()[contains(., ''Quản trị viên đã giới hạn để bạn'')][not(ancestor::*[@role=''dialog'' or @role=''article'' or @contenteditable=''true''])]/..';
  IF v_n <> 1 THEN RAISE EXCEPTION 'V683 postflight: % element mới', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = 'v683' AND is_active AND NOT is_delete;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V683 postflight: % dòng chính sách mới', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_error WHERE is_active AND NOT is_delete AND error_code = 'err_fb_group_member_post_limited' AND public_code = 'FB54'
    AND error_class = 'target_permanent' AND customer_title = 'Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này' AND customer_help IS NULL;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V683 postflight: % mã mới đúng câu', v_n; END IF;

  v_p := public.aka_agent_engine_resolve_policy('err_fb_group_member_post_limited', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions';
  IF (v_p - 'quota_effect' - 'target_streak_effect') IS DISTINCT FROM ((public.aka_agent_engine_resolve_policy('err_fb_group_post_request_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions') - 'quota_effect' - 'target_streak_effect')
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' THEN
    RAISE EXCEPTION 'V683 postflight: chính sách FB54 (%) ra % (FB48: %)', 'before_send', v_p, public.aka_agent_engine_resolve_policy('err_fb_group_post_request_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions';
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_group_member_post_limited', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions';
  IF (v_p - 'quota_effect' - 'target_streak_effect') IS DISTINCT FROM ((public.aka_agent_engine_resolve_policy('err_fb_group_post_request_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions') - 'quota_effect' - 'target_streak_effect')
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' THEN
    RAISE EXCEPTION 'V683 postflight: chính sách FB54 (%) ra % (FB48: %)', 'in_flight', v_p, public.aka_agent_engine_resolve_policy('err_fb_group_post_request_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions';
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_group_member_post_limited', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions';
  IF (v_p - 'quota_effect' - 'target_streak_effect') IS DISTINCT FROM ((public.aka_agent_engine_resolve_policy('err_fb_group_post_request_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions') - 'quota_effect' - 'target_streak_effect')
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' THEN
    RAISE EXCEPTION 'V683 postflight: chính sách FB54 (%) ra % (FB48: %)', 'after_send', v_p, public.aka_agent_engine_resolve_policy('err_fb_group_post_request_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions';
  END IF;

  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'after_send', '{"kind":"block","code":"err_fb_group_member_post_limited","errorCode":"err_fb_group_member_post_limited","message":"Đăng bài thất bại vào Nhóm A: Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này"}'::jsonb) c;
  IF v_text IS DISTINCT FROM 'err_fb_group_member_post_limited' THEN RAISE EXCEPTION 'V683 postflight: tín hiệu % ra %', 'err_fb_group_member_post_limited', v_text; END IF;
  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'after_send', '{"kind":"block","code":"err_fb_group_post_request_failed","errorCode":"err_fb_group_post_request_failed","message":"Đăng bài thất bại vào Nhóm A: Facebook báo gặp sự cố khi đăng bài"}'::jsonb) c;
  IF v_text IS DISTINCT FROM 'err_fb_group_post_request_failed' THEN RAISE EXCEPTION 'V683 postflight: tín hiệu % ra %', 'err_fb_group_post_request_failed', v_text; END IF;
END $post$;

COMMIT;
