-- migration_v703_engine_facebook_group_post_posting_wait: đăng nhóm, hộp Tạo bài viết chưa đóng (câu 11890 của hộp thư lỗi, anh chốt 01/12/2026;
-- docs/ENGINE_V2_FACEBOOK_GROUP_POST_POSTING_WAIT_V703.md). Sinh bằng scripts/build-v703-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v703-live-20261201.json), không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST).
--   * Bản "[engine]" của block chờ form đăng nhóm đóng (2871; bộ cũ 2624 không đổi): hết hạn 60 / 180 giây mà còn vòng quay "Đang đăng" (không
--     chữ đỏ nào) thì chờ tiếp tới 300 giây tính từ cú bấm Đăng; hết giờ vẫn "Đang đăng" hoặc Facebook ghi "Network request timed out" → câu FB30; Facebook
--     ghi "Bạn tạm thời bị chặn thực hiện thao tác này" → câu FB05. Trường hợp khác như cũ.
--   * Element mới GroupPostTemporarilyBlockedNotice, GroupPostNetworkTimeoutNotice.
--   * Hai dấu hiệu "message" ở facebook.error_signs đổi hai câu đó ra FB30 / FB05 (dòng lịch sử đăng nhóm không mã).
--   * Hai dòng chính sách cho fb_post_group: FB30 như FB42, FB05 như FB50. Không thêm mã, không đổi câu của mã.
-- Gỡ: rollback_v703_engine_facebook_group_post_posting_wait.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v703_%') THEN
      RAISE EXCEPTION 'V703: sổ migration đã có migration_v703_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND name = '[engine] fb_verify_group_post_form_closed' AND md5(code) = '1a6f21c17e0b8dad59e1bf221798a951') THEN
    RAISE EXCEPTION 'V703: block 2871 khác bản đã đọc (md5 1a6f21c17e0b8dad59e1bf221798a951), đọc lại và sinh lại';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = 2871;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V703: block 2871 có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = 4 AND block_id = 2871 AND commit_level = 1
                   AND send_ops = '[]'::jsonb AND reviewed_code_md5 = '1a6f21c17e0b8dad59e1bf221798a951') THEN
    RAISE EXCEPTION 'V703: dòng danh mục bước 4 khác bản đã đọc';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM 'a2a3221d43391e079faaadf6933071d4' THEN
    RAISE EXCEPTION 'V703: dòng facebook.error_signs đã đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_elements WHERE name IN ('GroupPostTemporarilyBlockedNotice', 'GroupPostNetworkTimeoutNotice')) THEN
    RAISE EXCEPTION 'V703: đã có element mới';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_elements WHERE name IN ('GroupPostSubmitButtonAfterClick', 'GroupPostRequestFailedNotice', 'GroupPostUploadFailedNotice', 'GroupPostPostingNotice', 'GroupPostFrequencyLimitNotice', 'GroupPostAccountAccessLimitedNotice', 'GroupMemberPostLimitNotice');
  IF v_n <> 7 THEN RAISE EXCEPTION 'V703: thiếu element block 2871 đang dùng (có %)', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_error e JOIN (VALUES
    ('err_fb_post_not_confirmed', 'FB30', 'unknown_delivery', 'Chưa xác nhận được bài đã đăng'),
    ('err_fb_feature_blocked', 'FB05', 'account_restricted', 'Facebook đang tạm chặn tính năng này của tài khoản'),
    ('err_engine_fb_action_failed', 'FB42', 'target_permanent', 'Thao tác trên Facebook không thành công'),
    ('err_fb_account_access_limited', 'FB50', 'account_restricted', 'Facebook đang giới hạn quyền truy cập của tài khoản')
  ) x(code, pub, cls, title) ON e.error_code = x.code AND e.public_code = x.pub AND e.error_class = x.cls AND e.customer_title = x.title
   WHERE e.is_active AND NOT e.is_delete;
  IF v_n <> 4 THEN RAISE EXCEPTION 'V703: mã FB30 / FB05 / FB42 / FB50 khác bản đã đọc (khớp %)', v_n; END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v703'
                OR (action_code = 'fb_post_group' AND error_code IN ('err_fb_post_not_confirmed', 'err_fb_feature_blocked'))) THEN
    RAISE EXCEPTION 'V703: đã có chính sách nguồn v703 hoặc của FB30 / FB05 ở đăng nhóm';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed' AND status_value = 'thất bại') THEN
    RAISE EXCEPTION 'V703: trạng thái 21 không phải "thất bại"';
  END IF;
END $pre$;

INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin, staff_id, organization_id) VALUES
  ('GroupPostTemporarilyBlockedNotice', '//*[@role=''dialog'' or self::form]//text()[contains(., ''tạm thời bị chặn thực hiện thao tác này'')][not(ancestor::*[@contenteditable=''true''])]/..', 'V703: chữ đỏ "Bạn tạm thời bị chặn thực hiện thao tác này" trong hộp Tạo bài viết; block 2871 báo FB05. Thêm bản tiếng Anh bằng | khi có mẫu.', 'facebook', true, NULL, NULL),
  ('GroupPostNetworkTimeoutNotice', '//*[@role=''dialog'' or self::form]//text()[contains(., ''Network request timed out'')][not(ancestor::*[@contenteditable=''true''])]/..', 'V703: chữ đỏ "Network request timed out" trong hộp Tạo bài viết (bài có thể đã lên hoặc chưa); block 2871 báo FB30.', 'facebook', true, NULL, NULL);

UPDATE public.auto_blocks SET code = replace(code, $v703$const postingNotice = await helpers.element('GroupPostPostingNotice');
$v703$, $v703$const postingNotice = await helpers.element('GroupPostPostingNotice');
const temporarilyBlockedNotice = await helpers.element('GroupPostTemporarilyBlockedNotice');
const networkTimeoutNotice = await helpers.element('GroupPostNetworkTimeoutNotice');
$v703$), updated_at = now()
 WHERE id = 2871 AND strpos(code, $v703$const postingNotice = await helpers.element('GroupPostPostingNotice');
const temporarilyBlockedNotice = await helpers.element('GroupPostTemporarilyBlockedNotice');
const networkTimeoutNotice = await helpers.element('GroupPostNetworkTimeoutNotice');
$v703$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v703$let frequencyLimitSeen = 0;
$v703$, $v703$let frequencyLimitSeen = 0;
const postingMaxMs = 300000;
let postingWaited = false;
let postingGoneRounds = 0;
let stillPosting = false;
let reason = '';
$v703$), updated_at = now()
 WHERE id = 2871 AND strpos(code, $v703$let frequencyLimitSeen = 0;
const postingMaxMs = 300000;
let postingWaited = false;
let postingGoneRounds = 0;
let stillPosting = false;
let reason = '';
$v703$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v703$while (true) {
$v703$, $v703$async function hasAnyNotice() {
  for (const notice of [uploadFailedNotice, frequencyLimitError, accountAccessLimitedNotice, temporarilyBlockedNotice, requestFailedNotice, networkTimeoutNotice]) {
    if (await hasVisibleElement(notice)) return true;
  }
  return false;
}

while (true) {
$v703$), updated_at = now()
 WHERE id = 2871 AND strpos(code, $v703$async function hasAnyNotice() {
  for (const notice of [uploadFailedNotice, frequencyLimitError, accountAccessLimitedNotice, temporarilyBlockedNotice, requestFailedNotice, networkTimeoutNotice]) {
    if (await hasVisibleElement(notice)) return true;
  }
  return false;
}

while (true) {
$v703$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v703$  const remainingMs = publishTimeoutMs - (Date.now() - publishStarted);
  if (remainingMs <= 0) break;
  await helpers.sleep(Math.min(500, remainingMs), signal);
$v703$, $v703$  const waitedMs = Date.now() - publishStarted;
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
$v703$), updated_at = now()
 WHERE id = 2871 AND strpos(code, $v703$  const waitedMs = Date.now() - publishStarted;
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
$v703$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v703$  } else if (await hasVisibleElement(requestFailedNotice)) {
$v703$, $v703$  } else if (await hasVisibleElement(temporarilyBlockedNotice)) {
    message = 'Facebook đang tạm chặn tính năng này của tài khoản';
    reason = 'temporarily_blocked';
  } else if (await hasVisibleElement(requestFailedNotice)) {
$v703$), updated_at = now()
 WHERE id = 2871 AND strpos(code, $v703$  } else if (await hasVisibleElement(temporarilyBlockedNotice)) {
    message = 'Facebook đang tạm chặn tính năng này của tài khoản';
    reason = 'temporarily_blocked';
  } else if (await hasVisibleElement(requestFailedNotice)) {
$v703$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v703$  } else {
    message = 'Form đăng bài chưa đóng sau ' + (publishTimeoutMs / 1000) + ' giây';
  }
$v703$, $v703$  } else if (await hasVisibleElement(networkTimeoutNotice)) {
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
$v703$), updated_at = now()
 WHERE id = 2871 AND strpos(code, $v703$  } else if (await hasVisibleElement(networkTimeoutNotice)) {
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
$v703$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v703$  publishTimeoutMs,
  message
$v703$, $v703$  publishTimeoutMs,
  waitMs: Date.now() - publishStarted,
  postingWaited,
  ...(reason ? { reason } : {}),
  message
$v703$), updated_at = now()
 WHERE id = 2871 AND strpos(code, $v703$  publishTimeoutMs,
  waitMs: Date.now() - publishStarted,
  postingWaited,
  ...(reason ? { reason } : {}),
  message
$v703$) = 0;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '9345a22bb8817271980987dbc9225aaf', updated_at = now()
 WHERE id = 4 AND block_id = 2871 AND reviewed_code_md5 = '1a6f21c17e0b8dad59e1bf221798a951';

UPDATE public.auto_system_settings SET value = '[{"code":"err_fb_page_inbox_customer_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy khách hàng trong inbox page"]},{"code":"err_fb_page_inbox_wrong_conversation","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy đúng khách hàng trong inbox page"]},{"code":"err_fb_upload_form_changed","source":"message","actions":[],"phases":["before_send"],"replaces":[],"texts":["Cần đúng 1 input file trong form đăng bài, tìm thấy 0","Input trong form không nhận ảnh/video"]},{"code":"err_fb_group_cannot_post_unavailable","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Bạn hiện không xem được nội dung này","This content isn''t available right now"]},{"code":"err_fb_group_cannot_post_not_member","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Tham gia nhóm","Join group"]},{"code":"err_fb_comment_box_not_found","source":"message","actions":["fb_comment"],"phases":[],"replaces":[],"texts":["waitForSelector timeout"]},{"code":"err_fb_page_inbox_identity_required","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Facebook yêu cầu xác nhận danh tính trước khi Page gửi tin"]},{"code":"err_fb_page_inbox_cannot_reply_blocked_by_user","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Page không gửi được tin cho người này nữa"]},{"code":"err_fb_page_inbox_message_box_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Không tìm thấy ô để nhập tin nhắn"]},{"code":"err_fb_group_post_request_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook báo gặp sự cố khi đăng bài"]},{"code":"err_fb_group_post_upload_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh hoặc video lên"]},{"code":"err_fb_account_access_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook đang giới hạn quyền truy cập của tài khoản"]},{"code":"err_fb_messenger_recipient_cannot_access_chat","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Người này chưa đăng nhập Messenger nên chưa nhận được tin"]},{"code":"err_fb_messenger_unavailable_target_not_messageable","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Facebook chỉ cho nhắn tin khi đã kết bạn với người này"]},{"code":"err_fb_ai_filter_unavailable","source":"message","actions":[],"phases":[],"replaces":[],"texts":["AI lọc bài tạm thời không dùng được"]},{"code":"err_fb_group_member_post_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này"]},{"code":"err_fb_messenger_old_chat_not_opened","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Không mở được đoạn chat cũ để gửi tin cho người này"]},{"code":"err_fb_group_post_upload_failed_while_posting","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm"]},{"code":"err_fb_post_not_confirmed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Chưa xác nhận được bài đã đăng"]},{"code":"err_fb_feature_blocked","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook đang tạm chặn tính năng này của tài khoản"]}]', updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = 'a2a3221d43391e079faaadf6933071d4';

INSERT INTO public.auto_outcome_policies (error_code, action_code, campaign_action_id, detail_status_id, detail_mode, log_template, campaign_note_template, quota_effect, target_streak_effect, streak_threshold, target_effect, remaining_steps, lock_action_codes, lock_mode, run_effect, pace_mode, campaign_effect, account_effect, login_effect, description, source) VALUES
  ('err_fb_post_not_confirmed', 'fb_post_group', NULL, 21, 'inherit', '{message}', NULL, 'count', 'increment', NULL, 'complete', 'continue', ARRAY[]::text[], 'fixed_minutes', 'continue', 'full', 'none', 'none', 'none', '[anh chốt 01/12, câu 11890] FB30 đăng nhóm: hết 5 phút Facebook vẫn "Đang đăng", hoặc Facebook ghi "Network request timed out"; xử lý như FB42 (ghi thất bại, tính lượt, data đóng, cộng chuỗi).', 'v703'),
  ('err_fb_feature_blocked', 'fb_post_group', NULL, 21, 'write', '{message}', 'Facebook đang tạm chặn tính năng này của tài khoản (FB05).', 'no_count', 'ignore', NULL, 'requeue', 'skip', ARRAY[]::text[], 'fixed_minutes', 'end_unit', 'none', 'pause', 'none', 'none', '[anh chốt 01/12, câu 11890] FB05 đăng nhóm: Facebook ghi "Bạn tạm thời bị chặn thực hiện thao tác này"; xử lý như FB50 (tạm dừng chiến dịch ngay, data về hàng đợi, không tính lượt, không cộng chuỗi).', 'v703');

DO $post$
DECLARE v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND md5(code) = '9345a22bb8817271980987dbc9225aaf') THEN
    RAISE EXCEPTION 'V703 postflight: code block 2871 không ra đúng bản mong đợi (md5 9345a22bb8817271980987dbc9225aaf)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2624 AND md5(code) = 'e433ac1a58ac08535c53010fdc5e9ba7') THEN
    RAISE EXCEPTION 'V703 postflight: block bộ cũ 2624 bị đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2871 AND reviewed_code_md5 IS DISTINCT FROM '9345a22bb8817271980987dbc9225aaf') THEN
    RAISE EXCEPTION 'V703 postflight: danh mục bước của block 2871 chưa ghi md5 mới';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '232a73c1ec0ae61329c945fe7f297ba0' THEN
    RAISE EXCEPTION 'V703 postflight: dòng facebook.error_signs';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_elements WHERE (name, xpath) IN (('GroupPostTemporarilyBlockedNotice', '//*[@role=''dialog'' or self::form]//text()[contains(., ''tạm thời bị chặn thực hiện thao tác này'')][not(ancestor::*[@contenteditable=''true''])]/..'), ('GroupPostNetworkTimeoutNotice', '//*[@role=''dialog'' or self::form]//text()[contains(., ''Network request timed out'')][not(ancestor::*[@contenteditable=''true''])]/..'));
  IF v_n <> 2 THEN RAISE EXCEPTION 'V703 postflight: % element mới', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = 'v703' AND is_active AND NOT is_delete;
  IF v_n <> 2 THEN RAISE EXCEPTION 'V703 postflight: % dòng chính sách mới', v_n; END IF;

  IF ((public.aka_agent_engine_resolve_policy('err_fb_post_not_confirmed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions') - 'error_class' - 'campaign_note_template') IS DISTINCT FROM ((public.aka_agent_engine_resolve_policy('err_engine_fb_action_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions') - 'error_class' - 'campaign_note_template')
     OR (public.aka_agent_engine_resolve_policy('err_fb_post_not_confirmed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions')->>'error_class' IS DISTINCT FROM 'unknown_delivery'
     OR NOT starts_with(coalesce((public.aka_agent_engine_resolve_policy('err_fb_post_not_confirmed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions')->>'campaign_note_template', ''), 'Chưa xác nhận được bài đã đăng') THEN
    RAISE EXCEPTION 'V703 postflight: chính sách FB30 (%) ra % (FB42: %)', 'before_send', public.aka_agent_engine_resolve_policy('err_fb_post_not_confirmed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions', public.aka_agent_engine_resolve_policy('err_engine_fb_action_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions';
  END IF;
  IF ((public.aka_agent_engine_resolve_policy('err_fb_post_not_confirmed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions') - 'error_class' - 'campaign_note_template') IS DISTINCT FROM ((public.aka_agent_engine_resolve_policy('err_engine_fb_action_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions') - 'error_class' - 'campaign_note_template')
     OR (public.aka_agent_engine_resolve_policy('err_fb_post_not_confirmed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions')->>'error_class' IS DISTINCT FROM 'unknown_delivery'
     OR NOT starts_with(coalesce((public.aka_agent_engine_resolve_policy('err_fb_post_not_confirmed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions')->>'campaign_note_template', ''), 'Chưa xác nhận được bài đã đăng') THEN
    RAISE EXCEPTION 'V703 postflight: chính sách FB30 (%) ra % (FB42: %)', 'in_flight', public.aka_agent_engine_resolve_policy('err_fb_post_not_confirmed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions', public.aka_agent_engine_resolve_policy('err_engine_fb_action_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions';
  END IF;
  IF ((public.aka_agent_engine_resolve_policy('err_fb_post_not_confirmed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions') - 'error_class' - 'campaign_note_template') IS DISTINCT FROM ((public.aka_agent_engine_resolve_policy('err_engine_fb_action_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions') - 'error_class' - 'campaign_note_template')
     OR (public.aka_agent_engine_resolve_policy('err_fb_post_not_confirmed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions')->>'error_class' IS DISTINCT FROM 'unknown_delivery'
     OR NOT starts_with(coalesce((public.aka_agent_engine_resolve_policy('err_fb_post_not_confirmed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions')->>'campaign_note_template', ''), 'Chưa xác nhận được bài đã đăng') THEN
    RAISE EXCEPTION 'V703 postflight: chính sách FB30 (%) ra % (FB42: %)', 'after_send', public.aka_agent_engine_resolve_policy('err_fb_post_not_confirmed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions', public.aka_agent_engine_resolve_policy('err_engine_fb_action_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions';
  END IF;
  IF ((public.aka_agent_engine_resolve_policy('err_fb_feature_blocked', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions') - 'error_class' - 'campaign_note_template') IS DISTINCT FROM ((public.aka_agent_engine_resolve_policy('err_fb_account_access_limited', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions') - 'error_class' - 'campaign_note_template')
     OR (public.aka_agent_engine_resolve_policy('err_fb_feature_blocked', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions')->>'error_class' IS DISTINCT FROM 'account_restricted'
     OR NOT starts_with(coalesce((public.aka_agent_engine_resolve_policy('err_fb_feature_blocked', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions')->>'campaign_note_template', ''), 'Facebook đang tạm chặn tính năng này của tài khoản (FB05).') THEN
    RAISE EXCEPTION 'V703 postflight: chính sách FB05 (%) ra % (FB50: %)', 'before_send', public.aka_agent_engine_resolve_policy('err_fb_feature_blocked', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions', public.aka_agent_engine_resolve_policy('err_fb_account_access_limited', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions';
  END IF;
  IF ((public.aka_agent_engine_resolve_policy('err_fb_feature_blocked', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions') - 'error_class' - 'campaign_note_template') IS DISTINCT FROM ((public.aka_agent_engine_resolve_policy('err_fb_account_access_limited', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions') - 'error_class' - 'campaign_note_template')
     OR (public.aka_agent_engine_resolve_policy('err_fb_feature_blocked', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions')->>'error_class' IS DISTINCT FROM 'account_restricted'
     OR NOT starts_with(coalesce((public.aka_agent_engine_resolve_policy('err_fb_feature_blocked', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions')->>'campaign_note_template', ''), 'Facebook đang tạm chặn tính năng này của tài khoản (FB05).') THEN
    RAISE EXCEPTION 'V703 postflight: chính sách FB05 (%) ra % (FB50: %)', 'in_flight', public.aka_agent_engine_resolve_policy('err_fb_feature_blocked', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions', public.aka_agent_engine_resolve_policy('err_fb_account_access_limited', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions';
  END IF;
  IF ((public.aka_agent_engine_resolve_policy('err_fb_feature_blocked', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions') - 'error_class' - 'campaign_note_template') IS DISTINCT FROM ((public.aka_agent_engine_resolve_policy('err_fb_account_access_limited', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions') - 'error_class' - 'campaign_note_template')
     OR (public.aka_agent_engine_resolve_policy('err_fb_feature_blocked', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions')->>'error_class' IS DISTINCT FROM 'account_restricted'
     OR NOT starts_with(coalesce((public.aka_agent_engine_resolve_policy('err_fb_feature_blocked', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions')->>'campaign_note_template', ''), 'Facebook đang tạm chặn tính năng này của tài khoản (FB05).') THEN
    RAISE EXCEPTION 'V703 postflight: chính sách FB05 (%) ra % (FB50: %)', 'after_send', public.aka_agent_engine_resolve_policy('err_fb_feature_blocked', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions', public.aka_agent_engine_resolve_policy('err_fb_account_access_limited', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions';
  END IF;

  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'after_send', '{"kind":"block","code":"err_fb_post_not_confirmed","errorCode":"err_fb_post_not_confirmed","message":"Đăng bài thất bại vào Nhóm A: Chưa xác nhận được bài đã đăng"}'::jsonb) c;
  IF v_text IS DISTINCT FROM 'err_fb_post_not_confirmed' THEN RAISE EXCEPTION 'V703 postflight: tín hiệu % ra %', 'err_fb_post_not_confirmed', v_text; END IF;
  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'after_send', '{"kind":"block","code":"err_fb_feature_blocked","errorCode":"err_fb_feature_blocked","message":"Đăng bài thất bại vào Nhóm A: Facebook đang tạm chặn tính năng này của tài khoản"}'::jsonb) c;
  IF v_text IS DISTINCT FROM 'err_fb_feature_blocked' THEN RAISE EXCEPTION 'V703 postflight: tín hiệu % ra %', 'err_fb_feature_blocked', v_text; END IF;
END $post$;

COMMIT;
