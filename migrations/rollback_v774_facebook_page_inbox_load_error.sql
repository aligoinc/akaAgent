-- Gỡ migration_v774_facebook_page_inbox_load_error: trả khối 2885, danh mục bước 20 và dòng facebook.error_signs về bản V773; tắt FB60 và dòng chính sách nguồn v774 (không
-- xoá: auto_engine_outcomes có thể đã giữ mã); bỏ FB60 khỏi engine.error_watch.knownCodes; xoá element mới. Chỉ chạy khi khối đang đúng bản V774
-- (đã ai sửa sau V774 thì dừng, không ghi đè). Sinh bằng scripts/build-v774-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2885 AND md5(code) = 'd8aae106be2ab1f2cddf924567fd773f') THEN
    RAISE EXCEPTION 'Gỡ V774: khối 2885 khác bản V774 (md5 d8aae106be2ab1f2cddf924567fd773f)';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '819aaddca8f24b6b4e7aab08f927f4ac' THEN
    RAISE EXCEPTION 'Gỡ V774: dòng facebook.error_signs khác bản V774';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = replace(code, $v774$      throw new Error('Page không gửi được tin cho người này nữa')
    }
    const loadErrorNotice = await dom('exists', { selector: threadLoadErrorNoticeXpath }).catch(() => null)
    if (loadErrorNotice && loadErrorNotice.ok === true) {
      throw new Error('Facebook báo lỗi khi mở cuộc trò chuyện với người này')
    }
    throw new Error('Không tìm thấy ô để nhập tin nhắn')
$v774$, $v774$      throw new Error('Page không gửi được tin cho người này nữa')
    }
    throw new Error('Không tìm thấy ô để nhập tin nhắn')
$v774$), updated_at = now()
 WHERE id = 2885;
UPDATE public.auto_blocks SET code = replace(code, $v774$const identityRequiredNoticeXpath = await helpers.element('FbPageInboxIdentityRequiredNotice')
const threadLoadErrorNoticeXpath = await helpers.element('FbPageInboxThreadLoadErrorNotice')
$v774$, $v774$const identityRequiredNoticeXpath = await helpers.element('FbPageInboxIdentityRequiredNotice')
$v774$), updated_at = now()
 WHERE id = 2885;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = 'ebbb9b3f2a3882515859022f1d3b9281', updated_at = now()
 WHERE id = 20 AND block_id = 2885 AND reviewed_code_md5 = 'd8aae106be2ab1f2cddf924567fd773f';
UPDATE public.auto_system_settings SET value = '[{"code":"err_fb_page_inbox_customer_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy khách hàng trong inbox page"]},{"code":"err_fb_page_inbox_wrong_conversation","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy đúng khách hàng trong inbox page"]},{"code":"err_fb_upload_form_changed","source":"message","actions":[],"phases":["before_send"],"replaces":[],"texts":["Cần đúng 1 input file trong form đăng bài, tìm thấy 0","Input trong form không nhận ảnh/video"]},{"code":"err_fb_group_cannot_post_unavailable","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Bạn hiện không xem được nội dung này","This content isn''t available right now"]},{"code":"err_fb_group_cannot_post_not_member","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Tham gia nhóm","Join group"]},{"code":"err_fb_comment_box_not_found","source":"message","actions":["fb_comment"],"phases":[],"replaces":[],"texts":["waitForSelector timeout"]},{"code":"err_fb_page_inbox_identity_required","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Facebook yêu cầu xác nhận danh tính trước khi Page gửi tin"]},{"code":"err_fb_page_inbox_cannot_reply_blocked_by_user","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Page không gửi được tin cho người này nữa"]},{"code":"err_fb_page_inbox_message_box_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Không tìm thấy ô để nhập tin nhắn"]},{"code":"err_fb_group_post_request_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook báo gặp sự cố khi đăng bài"]},{"code":"err_fb_group_post_upload_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh hoặc video lên"]},{"code":"err_fb_account_access_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook đang giới hạn quyền truy cập của tài khoản"]},{"code":"err_fb_messenger_recipient_cannot_access_chat","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Người này chưa đăng nhập Messenger nên chưa nhận được tin"]},{"code":"err_fb_messenger_unavailable_target_not_messageable","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Facebook chỉ cho nhắn tin khi đã kết bạn với người này"]},{"code":"err_fb_ai_filter_unavailable","source":"message","actions":[],"phases":[],"replaces":[],"texts":["AI lọc bài tạm thời không dùng được"]},{"code":"err_fb_group_member_post_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này"]},{"code":"err_fb_messenger_old_chat_not_opened","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Không mở được đoạn chat cũ để gửi tin cho người này"]},{"code":"err_fb_group_post_upload_failed_while_posting","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm"]},{"code":"err_fb_post_not_confirmed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Chưa xác nhận được bài đã đăng"]},{"code":"err_fb_feature_blocked","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook đang tạm chặn tính năng này của tài khoản"]},{"code":"err_fb_group_composer_dialog_not_opened","source":"message","actions":["fb_post_group"],"phases":["before_send"],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Facebook không mở khung viết bài, chưa đăng bài, sẽ thử lại sau"]}]', updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = '819aaddca8f24b6b4e7aab08f927f4ac';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = 'v774' AND is_active;
UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code = 'err_fb_page_inbox_conversation_load_failed';
UPDATE public.auto_system_settings
   SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb->'knownCodes') - 'err_fb_page_inbox_conversation_load_failed')::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? 'err_fb_page_inbox_conversation_load_failed';
DELETE FROM public.auto_elements WHERE name = 'FbPageInboxThreadLoadErrorNotice';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2885 AND md5(code) = 'ebbb9b3f2a3882515859022f1d3b9281')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2885 AND reviewed_code_md5 IS DISTINCT FROM 'ebbb9b3f2a3882515859022f1d3b9281')
     OR (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM 'ef02da449f25993892db25ee4086319f'
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v774' AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_page_inbox_conversation_load_failed' AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? 'err_fb_page_inbox_conversation_load_failed')
     OR EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'FbPageInboxThreadLoadErrorNotice') THEN
    RAISE EXCEPTION 'Gỡ V774: dữ liệu chưa về bản V773';
  END IF;
END $post$;

COMMIT;
