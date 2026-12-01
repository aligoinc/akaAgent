-- Gỡ migration_v703_engine_facebook_group_post_posting_wait: trả block 2871, danh mục bước 4 và dòng facebook.error_signs về bản trước V703 (bản V685); tắt hai dòng chính sách nguồn
-- v703 (không xoá); xoá hai element sau khi block không còn đọc. Chỉ chạy khi block và dòng dấu hiệu đang đúng bản V703 (đã ai sửa sau V703 thì
-- dừng, không ghi đè). Sinh bằng scripts/build-v703-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND md5(code) = '9345a22bb8817271980987dbc9225aaf') THEN
    RAISE EXCEPTION 'Gỡ V703: block 2871 khác bản V703 (md5 9345a22bb8817271980987dbc9225aaf)';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '232a73c1ec0ae61329c945fe7f297ba0' THEN
    RAISE EXCEPTION 'Gỡ V703: dòng facebook.error_signs khác bản V703';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = replace(code, $v703$  publishTimeoutMs,
  waitMs: Date.now() - publishStarted,
  postingWaited,
  ...(reason ? { reason } : {}),
  message
$v703$, $v703$  publishTimeoutMs,
  message
$v703$), updated_at = now()
 WHERE id = 2871;
UPDATE public.auto_blocks SET code = replace(code, $v703$  } else if (await hasVisibleElement(networkTimeoutNotice)) {
    // Facebook ghi hết giờ chờ mạng: bài có thể đã lên hoặc chưa.
    message = 'Chưa xác nhận được bài đã đăng';
    reason = 'network_timeout';
  } else if (stillPosting) {
    message = 'Chưa xác nhận được bài đã đăng';
    reason = 'still_posting';
  } else {
    message = 'Form đăng bài chưa đóng sau '
      + (postingWaited ? Math.round((Date.now() - publishStarted) / 1000) : publishTimeoutMs / 1000) + ' giây';
  }
$v703$, $v703$  } else {
    message = 'Form đăng bài chưa đóng sau ' + (publishTimeoutMs / 1000) + ' giây';
  }
$v703$), updated_at = now()
 WHERE id = 2871;
UPDATE public.auto_blocks SET code = replace(code, $v703$  } else if (await hasVisibleElement(temporarilyBlockedNotice)) {
    message = 'Facebook đang tạm chặn tính năng này của tài khoản';
    reason = 'temporarily_blocked';
  } else if (await hasVisibleElement(requestFailedNotice)) {
$v703$, $v703$  } else if (await hasVisibleElement(requestFailedNotice)) {
$v703$), updated_at = now()
 WHERE id = 2871;
UPDATE public.auto_blocks SET code = replace(code, $v703$  const waitedMs = Date.now() - publishStarted;
  const remainingMs = publishTimeoutMs - waitedMs;
  if (remainingMs <= 0) {
    // Hết hạn mà vòng quay "Đang đăng" còn hiện là Facebook vẫn đang xử lý bài (kiểm trên nhóm thật: phần lớn bài sau đó đã lên): chờ tiếp tới
    // postingMaxMs tính từ cú bấm Đăng. Đã có chữ đỏ thì không chờ thêm. Vòng quay mất 2 vòng liền mà hộp chưa đóng thì báo như cũ (một vòng có
    // thể là lúc hộp đang đóng).
    stillPosting = await hasVisibleElement(postingNotice) && !await hasAnyNotice();
    postingGoneRounds = stillPosting ? 0 : postingGoneRounds + 1;
    if (waitedMs >= postingMaxMs || postingGoneRounds >= (postingWaited ? 2 : 1)) break;
    postingWaited = true;
  }
  await helpers.sleep(remainingMs > 0 ? Math.min(500, remainingMs) : 500, signal);
$v703$, $v703$  const remainingMs = publishTimeoutMs - (Date.now() - publishStarted);
  if (remainingMs <= 0) break;
  await helpers.sleep(Math.min(500, remainingMs), signal);
$v703$), updated_at = now()
 WHERE id = 2871;
UPDATE public.auto_blocks SET code = replace(code, $v703$async function hasAnyNotice() {
  for (const notice of [uploadFailedNotice, frequencyLimitError, accountAccessLimitedNotice, temporarilyBlockedNotice, requestFailedNotice, networkTimeoutNotice]) {
    if (await hasVisibleElement(notice)) return true;
  }
  return false;
}

while (true) {
$v703$, $v703$while (true) {
$v703$), updated_at = now()
 WHERE id = 2871;
UPDATE public.auto_blocks SET code = replace(code, $v703$let frequencyLimitSeen = 0;
const postingMaxMs = 300000;
let postingWaited = false;
let postingGoneRounds = 0;
let stillPosting = false;
let reason = '';
$v703$, $v703$let frequencyLimitSeen = 0;
$v703$), updated_at = now()
 WHERE id = 2871;
UPDATE public.auto_blocks SET code = replace(code, $v703$const postingNotice = await helpers.element('GroupPostPostingNotice');
const temporarilyBlockedNotice = await helpers.element('GroupPostTemporarilyBlockedNotice');
const networkTimeoutNotice = await helpers.element('GroupPostNetworkTimeoutNotice');
$v703$, $v703$const postingNotice = await helpers.element('GroupPostPostingNotice');
$v703$), updated_at = now()
 WHERE id = 2871;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '1a6f21c17e0b8dad59e1bf221798a951', updated_at = now()
 WHERE id = 4 AND block_id = 2871 AND reviewed_code_md5 = '9345a22bb8817271980987dbc9225aaf';
UPDATE public.auto_system_settings SET value = '[{"code":"err_fb_page_inbox_customer_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy khách hàng trong inbox page"]},{"code":"err_fb_page_inbox_wrong_conversation","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy đúng khách hàng trong inbox page"]},{"code":"err_fb_upload_form_changed","source":"message","actions":[],"phases":["before_send"],"replaces":[],"texts":["Cần đúng 1 input file trong form đăng bài, tìm thấy 0","Input trong form không nhận ảnh/video"]},{"code":"err_fb_group_cannot_post_unavailable","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Bạn hiện không xem được nội dung này","This content isn''t available right now"]},{"code":"err_fb_group_cannot_post_not_member","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Tham gia nhóm","Join group"]},{"code":"err_fb_comment_box_not_found","source":"message","actions":["fb_comment"],"phases":[],"replaces":[],"texts":["waitForSelector timeout"]},{"code":"err_fb_page_inbox_identity_required","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Facebook yêu cầu xác nhận danh tính trước khi Page gửi tin"]},{"code":"err_fb_page_inbox_cannot_reply_blocked_by_user","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Page không gửi được tin cho người này nữa"]},{"code":"err_fb_page_inbox_message_box_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Không tìm thấy ô để nhập tin nhắn"]},{"code":"err_fb_group_post_request_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook báo gặp sự cố khi đăng bài"]},{"code":"err_fb_group_post_upload_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh hoặc video lên"]},{"code":"err_fb_account_access_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook đang giới hạn quyền truy cập của tài khoản"]},{"code":"err_fb_messenger_recipient_cannot_access_chat","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Người này chưa đăng nhập Messenger nên chưa nhận được tin"]},{"code":"err_fb_messenger_unavailable_target_not_messageable","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Facebook chỉ cho nhắn tin khi đã kết bạn với người này"]},{"code":"err_fb_ai_filter_unavailable","source":"message","actions":[],"phases":[],"replaces":[],"texts":["AI lọc bài tạm thời không dùng được"]},{"code":"err_fb_group_member_post_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này"]},{"code":"err_fb_messenger_old_chat_not_opened","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Không mở được đoạn chat cũ để gửi tin cho người này"]},{"code":"err_fb_group_post_upload_failed_while_posting","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm"]}]', updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = '232a73c1ec0ae61329c945fe7f297ba0';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = 'v703' AND is_active;
DELETE FROM public.auto_elements WHERE name IN ('GroupPostTemporarilyBlockedNotice', 'GroupPostNetworkTimeoutNotice');

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND md5(code) = '1a6f21c17e0b8dad59e1bf221798a951')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2871 AND reviewed_code_md5 IS DISTINCT FROM '1a6f21c17e0b8dad59e1bf221798a951')
     OR (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM 'a2a3221d43391e079faaadf6933071d4'
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v703' AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_elements WHERE name IN ('GroupPostTemporarilyBlockedNotice', 'GroupPostNetworkTimeoutNotice')) THEN
    RAISE EXCEPTION 'Gỡ V703: dữ liệu chưa về bản trước V703';
  END IF;
END $post$;

COMMIT;
