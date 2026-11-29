-- Gỡ migration_v683_engine_facebook_group_member_post_limited: trả block 2871, danh mục bước 4 và dòng facebook.error_signs về bản trước V683 (bản V673); tắt mã FB54 và dòng
-- chính sách nguồn v683 (không xoá: auto_engine_outcomes có thể đã giữ mã); xoá element GroupMemberPostLimitNotice sau khi block không còn đọc. Chỉ chạy
-- khi block và dòng dấu hiệu đang đúng bản V683 (đã ai sửa sau V683 thì dừng, không ghi đè). Sinh bằng scripts/build-v683-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND md5(code) = '2b1b231c9a1d978c427590168c102415') THEN
    RAISE EXCEPTION 'Gỡ V683: block 2871 khác bản V683 (md5 2b1b231c9a1d978c427590168c102415)';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '0d3968a27dd9f47b87fb75731a4f950f' THEN
    RAISE EXCEPTION 'Gỡ V683: dòng facebook.error_signs khác bản V683';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = replace(code, $v683$  } else if (await hasVisibleElement(requestFailedNotice)) {
    // V683: trang nhóm (ngoài hộp) có băng "Quản trị viên đã giới hạn để bạn…" thì báo đúng lý do (FB54); không có băng thì như V597 (FB48).
    message = await hasVisibleElement(memberPostLimitNotice)
      ? 'Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này'
      : 'Facebook báo gặp sự cố khi đăng bài';
  } else {
$v683$, $v683$  } else if (await hasVisibleElement(requestFailedNotice)) {
    message = 'Facebook báo gặp sự cố khi đăng bài';
  } else {
$v683$), updated_at = now()
 WHERE id = 2871;
UPDATE public.auto_blocks SET code = replace(code, $v683$const frequencyLimitNotice = await helpers.element('GroupPostFrequencyLimitNotice');
const memberPostLimitNotice = await helpers.element('GroupMemberPostLimitNotice');
$v683$, $v683$const frequencyLimitNotice = await helpers.element('GroupPostFrequencyLimitNotice');
$v683$), updated_at = now()
 WHERE id = 2871;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '2ce23f2d9453593e9527065ba5a9b4c5', updated_at = now()
 WHERE id = 4 AND block_id = 2871 AND reviewed_code_md5 = '2b1b231c9a1d978c427590168c102415';
UPDATE public.auto_system_settings SET value = '[{"code":"err_fb_page_inbox_customer_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy khách hàng trong inbox page"]},{"code":"err_fb_page_inbox_wrong_conversation","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy đúng khách hàng trong inbox page"]},{"code":"err_fb_upload_form_changed","source":"message","actions":[],"phases":["before_send"],"replaces":[],"texts":["Cần đúng 1 input file trong form đăng bài, tìm thấy 0","Input trong form không nhận ảnh/video"]},{"code":"err_fb_group_cannot_post_unavailable","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Bạn hiện không xem được nội dung này","This content isn''t available right now"]},{"code":"err_fb_group_cannot_post_not_member","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Tham gia nhóm","Join group"]},{"code":"err_fb_comment_box_not_found","source":"message","actions":["fb_comment"],"phases":[],"replaces":[],"texts":["waitForSelector timeout"]},{"code":"err_fb_page_inbox_identity_required","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Facebook yêu cầu xác nhận danh tính trước khi Page gửi tin"]},{"code":"err_fb_page_inbox_cannot_reply_blocked_by_user","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Page không gửi được tin cho người này nữa"]},{"code":"err_fb_page_inbox_message_box_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Không tìm thấy ô để nhập tin nhắn"]},{"code":"err_fb_group_post_request_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook báo gặp sự cố khi đăng bài"]},{"code":"err_fb_group_post_upload_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh hoặc video lên"]},{"code":"err_fb_account_access_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook đang giới hạn quyền truy cập của tài khoản"]},{"code":"err_fb_messenger_recipient_cannot_access_chat","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Người này chưa đăng nhập Messenger nên chưa nhận được tin"]},{"code":"err_fb_messenger_unavailable_target_not_messageable","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Facebook chỉ cho nhắn tin khi đã kết bạn với người này"]},{"code":"err_fb_ai_filter_unavailable","source":"message","actions":[],"phases":[],"replaces":[],"texts":["AI lọc bài tạm thời không dùng được"]}]', updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = '0d3968a27dd9f47b87fb75731a4f950f';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = 'v683' AND is_active;
UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code = 'err_fb_group_member_post_limited';
DELETE FROM public.auto_elements WHERE name = 'GroupMemberPostLimitNotice';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND md5(code) = '2ce23f2d9453593e9527065ba5a9b4c5')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2871 AND reviewed_code_md5 IS DISTINCT FROM '2ce23f2d9453593e9527065ba5a9b4c5')
     OR (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '3c9abdeca0782d4caf0f159637074d91'
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v683' AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_group_member_post_limited' AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'GroupMemberPostLimitNotice') THEN
    RAISE EXCEPTION 'Gỡ V683: dữ liệu chưa về bản trước V683';
  END IF;
END $post$;

COMMIT;
