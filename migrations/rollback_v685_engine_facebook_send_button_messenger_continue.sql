-- Gỡ migration_v685_engine_facebook_send_button_messenger_continue: trả block 2847 / 2855 / 2871, dòng danh mục bước, hai element đã sửa và dòng facebook.error_signs về bản
-- trước V685; tắt hai mã FB55 / FB56 và các dòng chính sách nguồn v685 (không xoá: auto_engine_outcomes có thể đã giữ mã); xoá element
-- mới. Chỉ chạy khi block và dòng dấu hiệu đang đúng bản V685 (đã ai sửa sau V685 thì dừng). Sinh bằng scripts/build-v685-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2847 AND md5(code) = '0394ac6695215fee0b03f55fec958a9f') THEN
    RAISE EXCEPTION 'Gỡ V685: block 2847 khác bản V685 (md5 0394ac6695215fee0b03f55fec958a9f)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2855 AND md5(code) = 'decc659ed0597810fa91f00e47e0d2de') THEN
    RAISE EXCEPTION 'Gỡ V685: block 2855 khác bản V685 (md5 decc659ed0597810fa91f00e47e0d2de)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND md5(code) = '1a6f21c17e0b8dad59e1bf221798a951') THEN
    RAISE EXCEPTION 'Gỡ V685: block 2871 khác bản V685 (md5 1a6f21c17e0b8dad59e1bf221798a951)';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM 'a2a3221d43391e079faaadf6933071d4' THEN
    RAISE EXCEPTION 'Gỡ V685: dòng facebook.error_signs khác bản V685';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = replace(code, $v685$return { posted: true, postClicks, anonymousSwitchOff }
$v685$, $v685$return { posted: true, postClicks }
$v685$), updated_at = now()
 WHERE id = 2847;
UPDATE public.auto_blocks SET code = replace(code, $v685$      return { ok: true, posted: true, submitClosed: true, publishTimeoutMs, postClicks, anonymousSwitchOff }
$v685$, $v685$      return { ok: true, posted: true, submitClosed: true, publishTimeoutMs, postClicks }
$v685$), updated_at = now()
 WHERE id = 2847;
UPDATE public.auto_blocks SET code = replace(code, $v685$await page.waitForSelector(btn, { timeout: nextClicked ? 45000 : 10000 })
// V685 (anh chốt 29/11/2026, ảnh + DOM yêu cầu 34 ngày 25/11): hộp Tạo bài viết mở ra với công tắc "Đăng ẩn danh" đã bật thì nút Đăng là "Gửi"
// (6 DOM: công tắc tắt → "Đăng", bật → "Gửi"). Ca này chiến dịch 61991 không bật đăng ẩn danh và tài khoản chưa từng chạy chiến dịch ẩn danh,
// nên không rõ vì sao công tắc bật sẵn (30 ngày tới 29/11: 5 lượt, 1 tài khoản, 1 chiến dịch). Chiến dịch không bật đăng ẩn danh thì tắt công tắc
// trước khi bấm; không tắt được thì vẫn bấm "Gửi" (anh chốt: nút Gửi và nút Đăng là một). Chiến dịch bật ẩn danh thì block
// fb_enable_group_anonymous_post đã bật công tắc, ở đây không đụng.
let anonymousSwitchOff = null
if (vars.groupPostAnonymous !== true) {
  const anonymousSwitch = await helpers.element('fb_group_post_anonymous_switch')
  const anonymousSwitchOn = async () => await page.evaluate(`
    const result = document.evaluate(__args[0], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < result.snapshotLength; i++) {
      if (result.snapshotItem(i).getAttribute('aria-checked') === 'true') return true;
    }
    return false;
  `, anonymousSwitch)
  if (await anonymousSwitchOn()) {
    await page.click(anonymousSwitch)
    const switchOffStartedAt = Date.now()
    while (await anonymousSwitchOn() && Date.now() - switchOffStartedAt < 5000) await helpers.sleep(250, signal)
    anonymousSwitchOff = !(await anonymousSwitchOn())
    helpers.log(anonymousSwitchOff ? 'Đã tắt chế độ đăng ẩn danh mà nhóm tự bật' : 'Không tắt được chế độ đăng ẩn danh, vẫn bấm Gửi')
  }
}
$v685$, $v685$await page.waitForSelector(btn, { timeout: nextClicked ? 45000 : 10000 })
$v685$), updated_at = now()
 WHERE id = 2847;
UPDATE public.auto_blocks SET code = replace(code, $v685$  return { ok: false, error: e.message, continueClicks: vars.facebookMessengerContinueClicks || 0 }
$v685$, $v685$  return { ok: false, error: e.message }
$v685$), updated_at = now()
 WHERE id = 2855;
UPDATE public.auto_blocks SET code = replace(code, $v685$  return { ok: true, content: text, rewrittenContent: shouldRewriteContentEachRun, continueClicks: vars.facebookMessengerContinueClicks || 0 }
$v685$, $v685$  return { ok: true, content: text, rewrittenContent: shouldRewriteContentEachRun }
$v685$), updated_at = now()
 WHERE id = 2855;
UPDATE public.auto_blocks SET code = replace(code, $v685$  // V685 (anh chốt 29/11/2026, ảnh + DOM yêu cầu 17 / 18): đoạn chat cũ trước mã hoá đầu cuối không có ô nhập tin, chỗ đó là câu "Những tin nhắn
  // này được gửi trước khi đoạn chat được bảo mật…" và nút "Tiếp tục". Bản trước chỉ tìm nút 2 giây rồi bấm một lần; DOM lúc lỗi vẫn còn nút
  // (XPath cũ khớp nút), nên không biết nút hiện muộn hơn 2 giây hay đã bấm mà Facebook không đổi. Trong lúc chờ ô nhập tin (20 giây): thấy nút
  // "Tiếp tục" thì bấm, tối đa 3 lần, cách nhau ít nhất 4 giây. Đã bấm mà nút vẫn còn thì báo FB55 (bỏ qua người này): 30 ngày tới 29/11 lỗi
  // này xen giữa các tin gửi được của cùng tài khoản (tài khoản 6968: 714 tin gửi được, 51 lần lỗi, không lần nào quá 2 data liền), tức theo
  // từng đoạn chat, không theo tài khoản. Chưa có ảnh / DOM nào của trường hợp Facebook đòi mã PIN khi mở đoạn chat nên chưa nhận diện
  // (hộp "Nhập mã PIN để khôi phục lịch sử chat" trong khung Messenger ở thanh đầu trang có cả trên trang nhóm của tài khoản vẫn hoạt động).
  const box = await helpers.element('fb_messenger_textbox')
  const continueButton = await helpers.element('FbMessengerContinueButton')
  const continueVisible = async () => await page.evaluate(`
    const result = document.evaluate(__args[0], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < result.snapshotLength; i++) {
      const el = result.snapshotItem(i);
      if (!el || el.nodeType !== 1) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return true;
    }
    return false;
  `, continueButton)
  vars.facebookMessengerContinueClicks = 0
  let textboxReady = false
  let lastContinueClickAt = 0
  const chatOpenStartedAt = Date.now()
  while (true) {
    if (await page.$(box)) {
      textboxReady = true
      break
    }
    if (vars.facebookMessengerContinueClicks < 3 && Date.now() - lastContinueClickAt >= 4000 && await continueVisible()) {
      await page.click(continueButton)
      vars.facebookMessengerContinueClicks++
      lastContinueClickAt = Date.now()
    }
    if (Date.now() - chatOpenStartedAt >= 20000) break
    await helpers.sleep(500, signal)
  }
  if (!textboxReady && vars.facebookMessengerContinueClicks > 0 && await continueVisible()) {
    throw new Error('Không mở được đoạn chat cũ để gửi tin cho người này')
  }
  try {
    if (!textboxReady) await page.waitForSelector(box, { timeout: 1000 })
  } catch (textboxError) {
$v685$, $v685$  // Đóng dialog E2EE "Tiếp tục" nếu hiện
  try {
    const cont = '//*[@role="button" and .="Tiếp tục"]'
    const found = await page.waitForSelector(cont, { timeout: 2000 })
    if (found) {
      await page.click(cont)
      await helpers.sleep(2000, signal)
    }
  } catch (e) { /* không có -> bỏ qua */ }

  const box = await helpers.element('fb_messenger_textbox')
  try {
    await page.waitForSelector(box, { timeout: 15000 })
  } catch (textboxError) {
$v685$), updated_at = now()
 WHERE id = 2855;
UPDATE public.auto_blocks SET code = replace(code, $v685$    // V685: còn vòng quay "Đang đăng" là Facebook đã nhận bài, bài có thể đã lên nhóm (ảnh + DOM yêu cầu 27 / 31): câu riêng (FB56) để data
    // không về hàng đợi đăng lại. Không còn vòng quay thì như V597 (FB49).
    message = await hasVisibleElement(postingNotice)
      ? 'Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm'
      : 'Facebook không tải được ảnh hoặc video lên';
$v685$, $v685$    message = 'Facebook không tải được ảnh hoặc video lên';
$v685$), updated_at = now()
 WHERE id = 2871;
UPDATE public.auto_blocks SET code = replace(code, $v685$const memberPostLimitNotice = await helpers.element('GroupMemberPostLimitNotice');
const postingNotice = await helpers.element('GroupPostPostingNotice');
$v685$, $v685$const memberPostLimitNotice = await helpers.element('GroupMemberPostLimitNotice');
$v685$), updated_at = now()
 WHERE id = 2871;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '0d5615795ce6239de2634c4c287971de', updated_at = now()
 WHERE id IN (2, 3) AND block_id = 2847 AND reviewed_code_md5 = '0394ac6695215fee0b03f55fec958a9f';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '9585b3ce37cbda917225069012c8f62c', updated_at = now()
 WHERE id IN (15, 16) AND block_id = 2855 AND reviewed_code_md5 = 'decc659ed0597810fa91f00e47e0d2de';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '2b1b231c9a1d978c427590168c102415', updated_at = now()
 WHERE id IN (4) AND block_id = 2871 AND reviewed_code_md5 = '1a6f21c17e0b8dad59e1bf221798a951';
UPDATE public.auto_elements SET xpath = '//*[@role=''dialog'']//*[(@aria-label=''Đăng'' or @aria-label=''Post'') and @role=''button''] | //*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')]' WHERE name = 'fb_post_button' AND xpath = '//*[@role=''dialog'']//*[(@aria-label=''Đăng'' or @aria-label=''Post'') and @role=''button''] | //*[@role=''dialog''][.//input[@role=''switch'']]//*[@aria-label=''Gửi'' and @role=''button''] | //*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')]';
UPDATE public.auto_elements SET xpath = '//*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')]' WHERE name = 'GroupPostSubmitButtonAfterClick' AND xpath = '//*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')] | //*[not(@aria-hidden)]/form[.//input[@role=''switch'']]//*[@role=''button'' and .=''Gửi'']';
UPDATE public.auto_system_settings SET value = '[{"code":"err_fb_page_inbox_customer_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy khách hàng trong inbox page"]},{"code":"err_fb_page_inbox_wrong_conversation","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy đúng khách hàng trong inbox page"]},{"code":"err_fb_upload_form_changed","source":"message","actions":[],"phases":["before_send"],"replaces":[],"texts":["Cần đúng 1 input file trong form đăng bài, tìm thấy 0","Input trong form không nhận ảnh/video"]},{"code":"err_fb_group_cannot_post_unavailable","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Bạn hiện không xem được nội dung này","This content isn''t available right now"]},{"code":"err_fb_group_cannot_post_not_member","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Tham gia nhóm","Join group"]},{"code":"err_fb_comment_box_not_found","source":"message","actions":["fb_comment"],"phases":[],"replaces":[],"texts":["waitForSelector timeout"]},{"code":"err_fb_page_inbox_identity_required","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Facebook yêu cầu xác nhận danh tính trước khi Page gửi tin"]},{"code":"err_fb_page_inbox_cannot_reply_blocked_by_user","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Page không gửi được tin cho người này nữa"]},{"code":"err_fb_page_inbox_message_box_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Không tìm thấy ô để nhập tin nhắn"]},{"code":"err_fb_group_post_request_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook báo gặp sự cố khi đăng bài"]},{"code":"err_fb_group_post_upload_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh hoặc video lên"]},{"code":"err_fb_account_access_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook đang giới hạn quyền truy cập của tài khoản"]},{"code":"err_fb_messenger_recipient_cannot_access_chat","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Người này chưa đăng nhập Messenger nên chưa nhận được tin"]},{"code":"err_fb_messenger_unavailable_target_not_messageable","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Facebook chỉ cho nhắn tin khi đã kết bạn với người này"]},{"code":"err_fb_ai_filter_unavailable","source":"message","actions":[],"phases":[],"replaces":[],"texts":["AI lọc bài tạm thời không dùng được"]},{"code":"err_fb_group_member_post_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này"]}]', updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = 'a2a3221d43391e079faaadf6933071d4';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = 'v685' AND is_active;
UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code IN ('err_fb_messenger_old_chat_not_opened', 'err_fb_group_post_upload_failed_while_posting');
DELETE FROM public.auto_elements WHERE name IN ('GroupPostPostingNotice', 'FbMessengerContinueButton');

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2847 AND md5(code) = '0d5615795ce6239de2634c4c287971de')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2855 AND md5(code) = '9585b3ce37cbda917225069012c8f62c')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND md5(code) = '2b1b231c9a1d978c427590168c102415')
     OR (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '0d3968a27dd9f47b87fb75731a4f950f'
     OR NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'fb_post_button' AND xpath = '//*[@role=''dialog'']//*[(@aria-label=''Đăng'' or @aria-label=''Post'') and @role=''button''] | //*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')]')
     OR NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'GroupPostSubmitButtonAfterClick' AND xpath = '//*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')]') THEN
    RAISE EXCEPTION 'Gỡ V685: dữ liệu chưa về bản trước V685';
  END IF;
END $post$;

COMMIT;
