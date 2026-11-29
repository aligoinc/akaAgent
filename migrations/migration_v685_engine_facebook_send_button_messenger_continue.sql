-- migration_v685_engine_facebook_send_button_messenger_continue: ba lỗi Facebook anh chốt 29/11/2026 sau khi xem ảnh + DOM (docs/ENGINE_V2_FACEBOOK_ERROR_REVIEW_20261129.md mục 8). Sinh bằng
-- scripts/build-v685-sql.cjs (nguồn kiểm scripts/fixtures/engine-v2-facebook/v685-live-20261129.json), không sửa tay. Chỉ dữ liệu, không DDL
-- (không nạp lại schema PostgREST). Phải apply V684 trước. Bộ cũ block 30 / 38 / 2624 không đổi.
--   * Đăng nhóm, nút "Gửi" (yêu cầu 34): element fb_post_button / GroupPostSubmitButtonAfterClick nhận thêm nút "Gửi" trong hộp có công tắc ẩn danh;
--     block 2847 tắt công tắc ẩn danh khi chiến dịch không bật ẩn danh (không tắt được thì vẫn bấm "Gửi").
--   * Nhắn tin, nút "Tiếp tục" (yêu cầu 17 / 18): block 2855 bấm "Tiếp tục" trong lúc chờ ô nhập tin; FB55 "Không mở được đoạn chat cũ để gửi tin cho người này" (bỏ qua người
--     này, không cộng chuỗi); FB56 "Facebook yêu cầu nhập mã PIN của Messenger" (tạm dừng chiến dịch).
--   * Đăng nhóm "Không thể tải file" (yêu cầu 27–31): FB49 giữ nguyên; còn vòng quay "Đang đăng" thì FB57 "Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm" (data đóng, không đăng lại,
--     tính lượt, cộng chuỗi như FB49).
-- Gỡ: rollback_v685_engine_facebook_send_button_messenger_continue.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v685_%') THEN
      RAISE EXCEPTION 'V685: sổ migration đã có migration_v685_%%, không chạy lại';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v684_engine_facebook_post_click_paste_verify') THEN
      RAISE EXCEPTION 'V685: chưa apply V684, apply V684 trước';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2847 AND name = '[engine] fb_click_post_button' AND md5(code) = '0d5615795ce6239de2634c4c287971de') THEN
    RAISE EXCEPTION 'V685: block 2847 khác bản đã đọc (md5 0d5615795ce6239de2634c4c287971de), đọc lại và sinh lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 30 AND md5(code) = '4389c339487296b488aa010edb3ddcef') THEN
    RAISE EXCEPTION 'V685: block bộ cũ 30 khác bản đã đọc';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = 2847;
  IF v_n <> 2 THEN RAISE EXCEPTION 'V685: block 2847 có % dòng danh mục bước, cần 2', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE id IN (2, 3) AND block_id = 2847 AND reviewed_code_md5 = '0d5615795ce6239de2634c4c287971de';
  IF v_n <> 2 THEN RAISE EXCEPTION 'V685: dòng danh mục bước 2 / 3 khác bản đã đọc'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2855 AND name = '[engine] fb_send_message' AND md5(code) = '9585b3ce37cbda917225069012c8f62c') THEN
    RAISE EXCEPTION 'V685: block 2855 khác bản đã đọc (md5 9585b3ce37cbda917225069012c8f62c), đọc lại và sinh lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 38 AND md5(code) = 'fb11e928304d044f50f3a11a93821463') THEN
    RAISE EXCEPTION 'V685: block bộ cũ 38 khác bản đã đọc';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = 2855;
  IF v_n <> 2 THEN RAISE EXCEPTION 'V685: block 2855 có % dòng danh mục bước, cần 2', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE id IN (15, 16) AND block_id = 2855 AND reviewed_code_md5 = '9585b3ce37cbda917225069012c8f62c';
  IF v_n <> 2 THEN RAISE EXCEPTION 'V685: dòng danh mục bước 15 / 16 khác bản đã đọc'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND name = '[engine] fb_verify_group_post_form_closed' AND md5(code) = '2b1b231c9a1d978c427590168c102415') THEN
    RAISE EXCEPTION 'V685: block 2871 khác bản đã đọc (md5 2b1b231c9a1d978c427590168c102415), đọc lại và sinh lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2624 AND md5(code) = 'e433ac1a58ac08535c53010fdc5e9ba7') THEN
    RAISE EXCEPTION 'V685: block bộ cũ 2624 khác bản đã đọc';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = 2871;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V685: block 2871 có % dòng danh mục bước, cần 1', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE id IN (4) AND block_id = 2871 AND reviewed_code_md5 = '2b1b231c9a1d978c427590168c102415';
  IF v_n <> 1 THEN RAISE EXCEPTION 'V685: dòng danh mục bước 4 khác bản đã đọc'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'fb_post_button' AND xpath = '//*[@role=''dialog'']//*[(@aria-label=''Đăng'' or @aria-label=''Post'') and @role=''button''] | //*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')]') THEN
    RAISE EXCEPTION 'V685: XPath element fb_post_button khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'GroupPostSubmitButtonAfterClick' AND xpath = '//*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')]') THEN
    RAISE EXCEPTION 'V685: XPath element GroupPostSubmitButtonAfterClick khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'fb_group_post_anonymous_switch')
     OR NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'GroupMemberPostLimitNotice')
     OR NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'fb_messenger_textbox') THEN
    RAISE EXCEPTION 'V685: thiếu element block đang dùng';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_elements WHERE name IN ('GroupPostPostingNotice', 'FbMessengerContinueButton', 'FbMessengerPinDialog', 'FbMessengerPinDialogClose')) THEN RAISE EXCEPTION 'V685: đã có element mới'; END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '0d3968a27dd9f47b87fb75731a4f950f' THEN
    RAISE EXCEPTION 'V685: dòng facebook.error_signs đã đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code IN ('err_fb_messenger_old_chat_not_opened', 'err_fb_messenger_pin_required', 'err_fb_group_post_upload_failed_while_posting') OR public_code IN ('FB55', 'FB56', 'FB57')) THEN
    RAISE EXCEPTION 'V685: đã có mã FB55 / FB56 / FB57';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v685' OR error_code IN ('err_fb_messenger_old_chat_not_opened', 'err_fb_messenger_pin_required', 'err_fb_group_post_upload_failed_while_posting')) THEN
    RAISE EXCEPTION 'V685: đã có chính sách nguồn v685 hoặc của mã mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed' AND status_value = 'thất bại') THEN
    RAISE EXCEPTION 'V685: trạng thái 21 không phải "thất bại"';
  END IF;
END $pre$;

INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin, staff_id, organization_id) VALUES
  ('GroupPostPostingNotice', '//*[@role=''dialog'' or self::form]//*[@role=''alert''][normalize-space(.)=''Đang đăng'' or normalize-space(.)=''Posting'']', 'V685: vòng quay "Đang đăng" trong hộp Tạo bài viết (DOM yêu cầu 27 / 31: <div role="alert">). Còn hiện lúc hết giờ là Facebook đã nhận bài.', 'facebook', true, NULL, NULL),
  ('FbMessengerContinueButton', '//*[@role=''button'' and (@aria-label=''Tiếp tục'' or @aria-label=''Continue'' or normalize-space(.)=''Tiếp tục'')][not(ancestor::*[@role=''dialog''])]', 'V685: nút "Tiếp tục" ở đoạn chat cũ trước mã hoá đầu cuối (DOM yêu cầu 17: <div aria-label="Tiếp tục" role="button">).', 'facebook', true, NULL, NULL),
  ('FbMessengerPinDialog', '//*[@role=''dialog''][.//text()[contains(., ''mã PIN'') or contains(., ''PIN code'')]]', 'V685: hộp nổi của Messenger đòi mã PIN (chưa có ảnh; khung "Thiếu lịch sử chat" ở cột trái nằm trong role=navigation, không khớp).', 'facebook', true, NULL, NULL),
  ('FbMessengerPinDialogClose', '//*[@role=''dialog''][.//text()[contains(., ''mã PIN'') or contains(., ''PIN code'')]]//*[@role=''button'' and (@aria-label=''Đóng'' or @aria-label=''Close'')] | //*[@role=''button'' and @aria-label=''Không khôi phục tin nhắn'']', 'V685: nút đóng hộp đòi mã PIN và nút "Không khôi phục tin nhắn".', 'facebook', true, NULL, NULL);
UPDATE public.auto_elements SET xpath = '//*[@role=''dialog'']//*[(@aria-label=''Đăng'' or @aria-label=''Post'') and @role=''button''] | //*[@role=''dialog''][.//input[@role=''switch'']]//*[@aria-label=''Gửi'' and @role=''button''] | //*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')]' WHERE name = 'fb_post_button' AND xpath = '//*[@role=''dialog'']//*[(@aria-label=''Đăng'' or @aria-label=''Post'') and @role=''button''] | //*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')]';
UPDATE public.auto_elements SET xpath = '//*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')] | //*[not(@aria-hidden)]/form[.//input[@role=''switch'']]//*[@role=''button'' and .=''Gửi'']' WHERE name = 'GroupPostSubmitButtonAfterClick' AND xpath = '//*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')]';

UPDATE public.auto_blocks SET code = replace(code, $v685$await page.waitForSelector(btn, { timeout: nextClicked ? 45000 : 10000 })
$v685$, $v685$await page.waitForSelector(btn, { timeout: nextClicked ? 45000 : 10000 })
// V685 (anh chốt 29/11/2026, ảnh + DOM yêu cầu 34 ngày 25/11): Facebook nhớ lựa chọn "Đăng ẩn danh" của lần trước, nên có nhóm mở hộp Tạo bài
// viết với công tắc đã bật và nút Đăng là "Gửi". Chiến dịch không bật đăng ẩn danh thì tắt công tắc trước khi bấm; không tắt được thì vẫn bấm
// "Gửi" (anh chốt: nút Gửi và nút Đăng là một). Chiến dịch bật ẩn danh thì block fb_enable_group_anonymous_post đã bật công tắc, ở đây không đụng.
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
$v685$), updated_at = now()
 WHERE id = 2847 AND strpos(code, $v685$await page.waitForSelector(btn, { timeout: nextClicked ? 45000 : 10000 })
// V685 (anh chốt 29/11/2026, ảnh + DOM yêu cầu 34 ngày 25/11): Facebook nhớ lựa chọn "Đăng ẩn danh" của lần trước, nên có nhóm mở hộp Tạo bài
// viết với công tắc đã bật và nút Đăng là "Gửi". Chiến dịch không bật đăng ẩn danh thì tắt công tắc trước khi bấm; không tắt được thì vẫn bấm
// "Gửi" (anh chốt: nút Gửi và nút Đăng là một). Chiến dịch bật ẩn danh thì block fb_enable_group_anonymous_post đã bật công tắc, ở đây không đụng.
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
$v685$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v685$      return { ok: true, posted: true, submitClosed: true, publishTimeoutMs, postClicks }
$v685$, $v685$      return { ok: true, posted: true, submitClosed: true, publishTimeoutMs, postClicks, anonymousSwitchOff }
$v685$), updated_at = now()
 WHERE id = 2847 AND strpos(code, $v685$      return { ok: true, posted: true, submitClosed: true, publishTimeoutMs, postClicks, anonymousSwitchOff }
$v685$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v685$return { posted: true, postClicks }
$v685$, $v685$return { posted: true, postClicks, anonymousSwitchOff }
$v685$), updated_at = now()
 WHERE id = 2847 AND strpos(code, $v685$return { posted: true, postClicks, anonymousSwitchOff }
$v685$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v685$  // Đóng dialog E2EE "Tiếp tục" nếu hiện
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
$v685$, $v685$  // V685 (anh chốt 29/11/2026, ảnh + DOM yêu cầu 17 / 18): đoạn chat cũ trước mã hoá đầu cuối không có ô nhập tin, chỗ đó là câu "Những tin nhắn
  // này được gửi trước khi đoạn chat được bảo mật…" và nút "Tiếp tục". Bản trước chỉ tìm nút 2 giây rồi bấm một lần, ảnh lúc lỗi vẫn còn nút.
  // Trong lúc chờ ô nhập tin (20 giây): thấy nút "Tiếp tục" thì bấm, tối đa 3 lần, cách nhau ít nhất 4 giây. Facebook hiện hộp đòi mã PIN thì
  // thử đóng hai lần; vẫn còn hộp mà không có ô nhập tin thì báo FB56 (tạm dừng chiến dịch). Đã bấm mà nút vẫn còn thì báo FB55 (bỏ qua người
  // này). Khung "Thiếu lịch sử chat – Nhập mã PIN" ở cột trái không phải hộp đòi mã: tài khoản có khung đó vẫn gửi tin được.
  const box = await helpers.element('fb_messenger_textbox')
  const continueButton = await helpers.element('FbMessengerContinueButton')
  const pinDialog = await helpers.element('FbMessengerPinDialog')
  const pinDialogClose = await helpers.element('FbMessengerPinDialogClose')
  const messengerVisible = async selector => await page.evaluate(`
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
  `, selector)
  vars.facebookMessengerContinueClicks = 0
  let textboxReady = false
  let pinCloseTries = 0
  let lastContinueClickAt = 0
  const chatOpenStartedAt = Date.now()
  while (true) {
    if (await page.$(box)) {
      textboxReady = true
      break
    }
    if (await messengerVisible(pinDialog)) {
      if (pinCloseTries < 2 && await messengerVisible(pinDialogClose)) {
        pinCloseTries++
        await page.click(pinDialogClose)
        await helpers.sleep(1500, signal)
        continue
      }
    } else if (vars.facebookMessengerContinueClicks < 3 && Date.now() - lastContinueClickAt >= 4000 && await messengerVisible(continueButton)) {
      await page.click(continueButton)
      vars.facebookMessengerContinueClicks++
      lastContinueClickAt = Date.now()
    }
    if (Date.now() - chatOpenStartedAt >= 20000) break
    await helpers.sleep(500, signal)
  }
  if (!textboxReady) {
    if (await messengerVisible(pinDialog)) throw new Error('Facebook yêu cầu nhập mã PIN của Messenger')
    if (vars.facebookMessengerContinueClicks > 0 && await messengerVisible(continueButton)) {
      throw new Error('Không mở được đoạn chat cũ để gửi tin cho người này')
    }
  }
  try {
    if (!textboxReady) await page.waitForSelector(box, { timeout: 1000 })
  } catch (textboxError) {
$v685$), updated_at = now()
 WHERE id = 2855 AND strpos(code, $v685$  // V685 (anh chốt 29/11/2026, ảnh + DOM yêu cầu 17 / 18): đoạn chat cũ trước mã hoá đầu cuối không có ô nhập tin, chỗ đó là câu "Những tin nhắn
  // này được gửi trước khi đoạn chat được bảo mật…" và nút "Tiếp tục". Bản trước chỉ tìm nút 2 giây rồi bấm một lần, ảnh lúc lỗi vẫn còn nút.
  // Trong lúc chờ ô nhập tin (20 giây): thấy nút "Tiếp tục" thì bấm, tối đa 3 lần, cách nhau ít nhất 4 giây. Facebook hiện hộp đòi mã PIN thì
  // thử đóng hai lần; vẫn còn hộp mà không có ô nhập tin thì báo FB56 (tạm dừng chiến dịch). Đã bấm mà nút vẫn còn thì báo FB55 (bỏ qua người
  // này). Khung "Thiếu lịch sử chat – Nhập mã PIN" ở cột trái không phải hộp đòi mã: tài khoản có khung đó vẫn gửi tin được.
  const box = await helpers.element('fb_messenger_textbox')
  const continueButton = await helpers.element('FbMessengerContinueButton')
  const pinDialog = await helpers.element('FbMessengerPinDialog')
  const pinDialogClose = await helpers.element('FbMessengerPinDialogClose')
  const messengerVisible = async selector => await page.evaluate(`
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
  `, selector)
  vars.facebookMessengerContinueClicks = 0
  let textboxReady = false
  let pinCloseTries = 0
  let lastContinueClickAt = 0
  const chatOpenStartedAt = Date.now()
  while (true) {
    if (await page.$(box)) {
      textboxReady = true
      break
    }
    if (await messengerVisible(pinDialog)) {
      if (pinCloseTries < 2 && await messengerVisible(pinDialogClose)) {
        pinCloseTries++
        await page.click(pinDialogClose)
        await helpers.sleep(1500, signal)
        continue
      }
    } else if (vars.facebookMessengerContinueClicks < 3 && Date.now() - lastContinueClickAt >= 4000 && await messengerVisible(continueButton)) {
      await page.click(continueButton)
      vars.facebookMessengerContinueClicks++
      lastContinueClickAt = Date.now()
    }
    if (Date.now() - chatOpenStartedAt >= 20000) break
    await helpers.sleep(500, signal)
  }
  if (!textboxReady) {
    if (await messengerVisible(pinDialog)) throw new Error('Facebook yêu cầu nhập mã PIN của Messenger')
    if (vars.facebookMessengerContinueClicks > 0 && await messengerVisible(continueButton)) {
      throw new Error('Không mở được đoạn chat cũ để gửi tin cho người này')
    }
  }
  try {
    if (!textboxReady) await page.waitForSelector(box, { timeout: 1000 })
  } catch (textboxError) {
$v685$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v685$  return { ok: true, content: text, rewrittenContent: shouldRewriteContentEachRun }
$v685$, $v685$  return { ok: true, content: text, rewrittenContent: shouldRewriteContentEachRun, continueClicks: vars.facebookMessengerContinueClicks || 0 }
$v685$), updated_at = now()
 WHERE id = 2855 AND strpos(code, $v685$  return { ok: true, content: text, rewrittenContent: shouldRewriteContentEachRun, continueClicks: vars.facebookMessengerContinueClicks || 0 }
$v685$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v685$  return { ok: false, error: e.message }
$v685$, $v685$  return { ok: false, error: e.message, continueClicks: vars.facebookMessengerContinueClicks || 0 }
$v685$), updated_at = now()
 WHERE id = 2855 AND strpos(code, $v685$  return { ok: false, error: e.message, continueClicks: vars.facebookMessengerContinueClicks || 0 }
$v685$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v685$const memberPostLimitNotice = await helpers.element('GroupMemberPostLimitNotice');
$v685$, $v685$const memberPostLimitNotice = await helpers.element('GroupMemberPostLimitNotice');
const postingNotice = await helpers.element('GroupPostPostingNotice');
$v685$), updated_at = now()
 WHERE id = 2871 AND strpos(code, $v685$const memberPostLimitNotice = await helpers.element('GroupMemberPostLimitNotice');
const postingNotice = await helpers.element('GroupPostPostingNotice');
$v685$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v685$    message = 'Facebook không tải được ảnh hoặc video lên';
$v685$, $v685$    // V685: còn vòng quay "Đang đăng" là Facebook đã nhận bài, bài có thể đã lên nhóm (ảnh + DOM yêu cầu 27 / 31): câu riêng (FB57) để data
    // không về hàng đợi đăng lại. Không còn vòng quay thì như V597 (FB49).
    message = await hasVisibleElement(postingNotice)
      ? 'Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm'
      : 'Facebook không tải được ảnh hoặc video lên';
$v685$), updated_at = now()
 WHERE id = 2871 AND strpos(code, $v685$    // V685: còn vòng quay "Đang đăng" là Facebook đã nhận bài, bài có thể đã lên nhóm (ảnh + DOM yêu cầu 27 / 31): câu riêng (FB57) để data
    // không về hàng đợi đăng lại. Không còn vòng quay thì như V597 (FB49).
    message = await hasVisibleElement(postingNotice)
      ? 'Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm'
      : 'Facebook không tải được ảnh hoặc video lên';
$v685$) = 0;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = 'c3d830ecaa3fbb67beb4a53b23abdf78', updated_at = now()
 WHERE id IN (2, 3) AND block_id = 2847 AND reviewed_code_md5 = '0d5615795ce6239de2634c4c287971de';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '6eb7ede5ec67ef1b175c52f1266f107a', updated_at = now()
 WHERE id IN (15, 16) AND block_id = 2855 AND reviewed_code_md5 = '9585b3ce37cbda917225069012c8f62c';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '7275d1cc55eb30d7d6a9e8b2a2df32a4', updated_at = now()
 WHERE id IN (4) AND block_id = 2871 AND reviewed_code_md5 = '2b1b231c9a1d978c427590168c102415';

UPDATE public.auto_system_settings SET value = '[{"code":"err_fb_page_inbox_customer_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy khách hàng trong inbox page"]},{"code":"err_fb_page_inbox_wrong_conversation","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy đúng khách hàng trong inbox page"]},{"code":"err_fb_upload_form_changed","source":"message","actions":[],"phases":["before_send"],"replaces":[],"texts":["Cần đúng 1 input file trong form đăng bài, tìm thấy 0","Input trong form không nhận ảnh/video"]},{"code":"err_fb_group_cannot_post_unavailable","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Bạn hiện không xem được nội dung này","This content isn''t available right now"]},{"code":"err_fb_group_cannot_post_not_member","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Tham gia nhóm","Join group"]},{"code":"err_fb_comment_box_not_found","source":"message","actions":["fb_comment"],"phases":[],"replaces":[],"texts":["waitForSelector timeout"]},{"code":"err_fb_page_inbox_identity_required","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Facebook yêu cầu xác nhận danh tính trước khi Page gửi tin"]},{"code":"err_fb_page_inbox_cannot_reply_blocked_by_user","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Page không gửi được tin cho người này nữa"]},{"code":"err_fb_page_inbox_message_box_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Không tìm thấy ô để nhập tin nhắn"]},{"code":"err_fb_group_post_request_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook báo gặp sự cố khi đăng bài"]},{"code":"err_fb_group_post_upload_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh hoặc video lên"]},{"code":"err_fb_account_access_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook đang giới hạn quyền truy cập của tài khoản"]},{"code":"err_fb_messenger_recipient_cannot_access_chat","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Người này chưa đăng nhập Messenger nên chưa nhận được tin"]},{"code":"err_fb_messenger_unavailable_target_not_messageable","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Facebook chỉ cho nhắn tin khi đã kết bạn với người này"]},{"code":"err_fb_ai_filter_unavailable","source":"message","actions":[],"phases":[],"replaces":[],"texts":["AI lọc bài tạm thời không dùng được"]},{"code":"err_fb_group_member_post_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này"]},{"code":"err_fb_messenger_old_chat_not_opened","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Không mở được đoạn chat cũ để gửi tin cho người này"]},{"code":"err_fb_messenger_pin_required","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Facebook yêu cầu nhập mã PIN của Messenger"]},{"code":"err_fb_group_post_upload_failed_while_posting","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm"]}]', updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = '0d3968a27dd9f47b87fb75731a4f950f';

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES
  ('engine v2', 'err_fb_messenger_old_chat_not_opened', 'Không mở được đoạn chat cũ để gửi tin cho người này', 'V685 (engine v2): Nhắn tin: đoạn chat cũ trước mã hoá đầu cuối, đã bấm "Tiếp tục" mà không có ô nhập tin.', NULL, NULL, '{}', false, false, 'fixed_minutes',
   '{}', '{}', true, false, 'FB55', 'target_permanent', 'Không mở được đoạn chat cũ để gửi tin cho người này', NULL),
  ('engine v2', 'err_fb_messenger_pin_required', 'Facebook yêu cầu nhập mã PIN của Messenger', 'V685 (engine v2): Nhắn tin: Facebook hiện hộp đòi mã PIN của Messenger, không đóng được, không có ô nhập tin.', NULL, NULL, '{}', false, false, 'fixed_minutes',
   '{}', '{}', true, false, 'FB56', 'account_restricted', 'Facebook yêu cầu nhập mã PIN của Messenger', 'Mở tab Trình duyệt của tài khoản, nhập mã PIN của Messenger rồi bấm Tiếp tục chiến dịch.'),
  ('engine v2', 'err_fb_group_post_upload_failed_while_posting', 'Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm', 'V685 (engine v2): Đăng nhóm: hộp Tạo bài viết chưa đóng, Facebook ghi "Không thể tải file của bạn lên" và còn vòng quay "Đang đăng".', NULL, NULL, '{}', false, false, 'fixed_minutes',
   '{}', '{}', true, false, 'FB57', 'transient', 'Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm', NULL);

INSERT INTO public.auto_outcome_policies (error_code, action_code, campaign_action_id, detail_status_id, detail_mode, log_template, campaign_note_template, quota_effect, target_streak_effect, streak_threshold, target_effect, remaining_steps, lock_action_codes, lock_mode, run_effect, pace_mode, campaign_effect, account_effect, login_effect, description, source) VALUES
  ('err_fb_messenger_old_chat_not_opened', 'fb_message_friend', NULL, 21, 'write', 'Không mở được đoạn chat cũ để gửi tin cho người này', 'Không mở được đoạn chat cũ để gửi tin cho người này (FB55).', 'no_count', 'ignore', NULL, 'complete', 'continue', ARRAY[]::text[], 'fixed_minutes', 'continue', 'full', 'none', 'none', 'none', '[anh chốt 29/11] FB55 nhắn tin: đoạn chat cũ, bấm "Tiếp tục" mà không mở được ô nhập tin; như FB19 (data đóng, thất bại, không tính lượt, không cộng chuỗi, chạy tiếp).', 'v685'),
  ('err_fb_messenger_old_chat_not_opened', 'fb_message_stranger', NULL, 21, 'write', 'Không mở được đoạn chat cũ để gửi tin cho người này', 'Không mở được đoạn chat cũ để gửi tin cho người này (FB55).', 'no_count', 'ignore', NULL, 'complete', 'continue', ARRAY[]::text[], 'fixed_minutes', 'continue', 'full', 'none', 'none', 'none', '[anh chốt 29/11] FB55 nhắn tin: đoạn chat cũ, bấm "Tiếp tục" mà không mở được ô nhập tin; như FB19 (data đóng, thất bại, không tính lượt, không cộng chuỗi, chạy tiếp).', 'v685'),
  ('err_fb_messenger_pin_required', 'fb_message_friend', NULL, 21, 'write', 'Facebook yêu cầu nhập mã PIN của Messenger', 'Facebook yêu cầu nhập mã PIN của Messenger (FB56). Mở tab Trình duyệt của tài khoản, nhập mã PIN của Messenger rồi bấm Tiếp tục chiến dịch.', 'no_count', 'ignore', NULL, 'requeue', 'skip', ARRAY[]::text[], 'fixed_minutes', 'end_unit', 'none', 'pause', 'none', 'none', '[anh chốt 29/11] FB56 nhắn tin: Facebook đòi mã PIN của Messenger; tạm dừng chiến dịch ngay, data về hàng đợi, không tính lượt, không cộng chuỗi.', 'v685'),
  ('err_fb_messenger_pin_required', 'fb_message_stranger', NULL, 21, 'write', 'Facebook yêu cầu nhập mã PIN của Messenger', 'Facebook yêu cầu nhập mã PIN của Messenger (FB56). Mở tab Trình duyệt của tài khoản, nhập mã PIN của Messenger rồi bấm Tiếp tục chiến dịch.', 'no_count', 'ignore', NULL, 'requeue', 'skip', ARRAY[]::text[], 'fixed_minutes', 'end_unit', 'none', 'pause', 'none', 'none', '[anh chốt 29/11] FB56 nhắn tin: Facebook đòi mã PIN của Messenger; tạm dừng chiến dịch ngay, data về hàng đợi, không tính lượt, không cộng chuỗi.', 'v685'),
  ('err_fb_group_post_upload_failed_while_posting', 'fb_post_group', NULL, 21, 'write', '{message}', NULL, 'count', 'increment', NULL, 'complete', 'skip', ARRAY[]::text[], 'fixed_minutes', 'continue', 'full', 'none', 'none', 'none', '[anh chốt 29/11] FB57 đăng nhóm: không tải được tệp lên khi đang "Đang đăng"; như FB49 (cộng chuỗi, 4 data liền thì tạm dừng) nhưng data đóng, không đăng lại (tránh đăng trùng), tính lượt.', 'v685');

DO $post$
DECLARE v_p jsonb; v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2847 AND md5(code) = 'c3d830ecaa3fbb67beb4a53b23abdf78') THEN
    RAISE EXCEPTION 'V685 postflight: code block 2847 không ra đúng bản mong đợi (md5 c3d830ecaa3fbb67beb4a53b23abdf78)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 30 AND md5(code) = '4389c339487296b488aa010edb3ddcef') THEN
    RAISE EXCEPTION 'V685 postflight: block bộ cũ 30 bị đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2847 AND reviewed_code_md5 IS DISTINCT FROM 'c3d830ecaa3fbb67beb4a53b23abdf78') THEN
    RAISE EXCEPTION 'V685 postflight: danh mục bước của block 2847 chưa ghi md5 mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2855 AND md5(code) = '6eb7ede5ec67ef1b175c52f1266f107a') THEN
    RAISE EXCEPTION 'V685 postflight: code block 2855 không ra đúng bản mong đợi (md5 6eb7ede5ec67ef1b175c52f1266f107a)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 38 AND md5(code) = 'fb11e928304d044f50f3a11a93821463') THEN
    RAISE EXCEPTION 'V685 postflight: block bộ cũ 38 bị đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2855 AND reviewed_code_md5 IS DISTINCT FROM '6eb7ede5ec67ef1b175c52f1266f107a') THEN
    RAISE EXCEPTION 'V685 postflight: danh mục bước của block 2855 chưa ghi md5 mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND md5(code) = '7275d1cc55eb30d7d6a9e8b2a2df32a4') THEN
    RAISE EXCEPTION 'V685 postflight: code block 2871 không ra đúng bản mong đợi (md5 7275d1cc55eb30d7d6a9e8b2a2df32a4)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2624 AND md5(code) = 'e433ac1a58ac08535c53010fdc5e9ba7') THEN
    RAISE EXCEPTION 'V685 postflight: block bộ cũ 2624 bị đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2871 AND reviewed_code_md5 IS DISTINCT FROM '7275d1cc55eb30d7d6a9e8b2a2df32a4') THEN
    RAISE EXCEPTION 'V685 postflight: danh mục bước của block 2871 chưa ghi md5 mới';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_elements WHERE (name, xpath) IN (('GroupPostPostingNotice', '//*[@role=''dialog'' or self::form]//*[@role=''alert''][normalize-space(.)=''Đang đăng'' or normalize-space(.)=''Posting'']'),
    ('FbMessengerContinueButton', '//*[@role=''button'' and (@aria-label=''Tiếp tục'' or @aria-label=''Continue'' or normalize-space(.)=''Tiếp tục'')][not(ancestor::*[@role=''dialog''])]'),
    ('FbMessengerPinDialog', '//*[@role=''dialog''][.//text()[contains(., ''mã PIN'') or contains(., ''PIN code'')]]'),
    ('FbMessengerPinDialogClose', '//*[@role=''dialog''][.//text()[contains(., ''mã PIN'') or contains(., ''PIN code'')]]//*[@role=''button'' and (@aria-label=''Đóng'' or @aria-label=''Close'')] | //*[@role=''button'' and @aria-label=''Không khôi phục tin nhắn'']'),
    ('fb_post_button', '//*[@role=''dialog'']//*[(@aria-label=''Đăng'' or @aria-label=''Post'') and @role=''button''] | //*[@role=''dialog''][.//input[@role=''switch'']]//*[@aria-label=''Gửi'' and @role=''button''] | //*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')]'),
    ('GroupPostSubmitButtonAfterClick', '//*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')] | //*[not(@aria-hidden)]/form[.//input[@role=''switch'']]//*[@role=''button'' and .=''Gửi'']'));
  IF v_n <> 6 THEN RAISE EXCEPTION 'V685 postflight: % element đúng', v_n; END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM 'e592fe675fe72cd96823b3370ee67d29' THEN
    RAISE EXCEPTION 'V685 postflight: dòng facebook.error_signs';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = 'v685' AND is_active AND NOT is_delete;
  IF v_n <> 5 THEN RAISE EXCEPTION 'V685 postflight: % dòng chính sách mới', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_error WHERE is_active AND NOT is_delete AND (error_code, public_code, error_class, customer_title) IN (
    ('err_fb_messenger_old_chat_not_opened', 'FB55', 'target_permanent', 'Không mở được đoạn chat cũ để gửi tin cho người này'),
    ('err_fb_messenger_pin_required', 'FB56', 'account_restricted', 'Facebook yêu cầu nhập mã PIN của Messenger'),
    ('err_fb_group_post_upload_failed_while_posting', 'FB57', 'transient', 'Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm'));
  IF v_n <> 3 THEN RAISE EXCEPTION 'V685 postflight: % mã mới đúng câu', v_n; END IF;
  IF to_regprocedure('public.aka_agent_engine_resolve_policy(text,bigint,text,text,text,text)') IS NOT NULL THEN

    v_p := public.aka_agent_engine_resolve_policy('err_fb_messenger_old_chat_not_opened', NULL, 'fb_message_friend', 'facebook_message_friend', 'desktop', 'before_send') - 'policy_ids' - 'revisions';
    IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
       OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
       OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
       OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
       OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
       OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
       OR v_p->>'remaining_steps' IS DISTINCT FROM 'continue'
       OR v_p->>'log_template' IS DISTINCT FROM 'Không mở được đoạn chat cũ để gửi tin cho người này'
       OR v_p->>'campaign_note_template' IS DISTINCT FROM 'Không mở được đoạn chat cũ để gửi tin cho người này (FB55).' THEN
      RAISE EXCEPTION 'V685 postflight: chính sách % / % (%) ra %', 'err_fb_messenger_old_chat_not_opened', 'fb_message_friend', 'before_send', v_p;
    END IF;
    v_p := public.aka_agent_engine_resolve_policy('err_fb_messenger_old_chat_not_opened', NULL, 'fb_message_friend', 'facebook_message_friend', 'desktop', 'in_flight') - 'policy_ids' - 'revisions';
    IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
       OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
       OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
       OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
       OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
       OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
       OR v_p->>'remaining_steps' IS DISTINCT FROM 'continue'
       OR v_p->>'log_template' IS DISTINCT FROM 'Không mở được đoạn chat cũ để gửi tin cho người này'
       OR v_p->>'campaign_note_template' IS DISTINCT FROM 'Không mở được đoạn chat cũ để gửi tin cho người này (FB55).' THEN
      RAISE EXCEPTION 'V685 postflight: chính sách % / % (%) ra %', 'err_fb_messenger_old_chat_not_opened', 'fb_message_friend', 'in_flight', v_p;
    END IF;
    v_p := public.aka_agent_engine_resolve_policy('err_fb_messenger_old_chat_not_opened', NULL, 'fb_message_friend', 'facebook_message_friend', 'desktop', 'after_send') - 'policy_ids' - 'revisions';
    IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
       OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
       OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
       OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
       OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
       OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
       OR v_p->>'remaining_steps' IS DISTINCT FROM 'continue'
       OR v_p->>'log_template' IS DISTINCT FROM 'Không mở được đoạn chat cũ để gửi tin cho người này'
       OR v_p->>'campaign_note_template' IS DISTINCT FROM 'Không mở được đoạn chat cũ để gửi tin cho người này (FB55).' THEN
      RAISE EXCEPTION 'V685 postflight: chính sách % / % (%) ra %', 'err_fb_messenger_old_chat_not_opened', 'fb_message_friend', 'after_send', v_p;
    END IF;
    v_p := public.aka_agent_engine_resolve_policy('err_fb_messenger_old_chat_not_opened', NULL, 'fb_message_stranger', 'facebook_message_uid', 'desktop', 'before_send') - 'policy_ids' - 'revisions';
    IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
       OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
       OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
       OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
       OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
       OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
       OR v_p->>'remaining_steps' IS DISTINCT FROM 'continue'
       OR v_p->>'log_template' IS DISTINCT FROM 'Không mở được đoạn chat cũ để gửi tin cho người này'
       OR v_p->>'campaign_note_template' IS DISTINCT FROM 'Không mở được đoạn chat cũ để gửi tin cho người này (FB55).' THEN
      RAISE EXCEPTION 'V685 postflight: chính sách % / % (%) ra %', 'err_fb_messenger_old_chat_not_opened', 'fb_message_stranger', 'before_send', v_p;
    END IF;
    v_p := public.aka_agent_engine_resolve_policy('err_fb_messenger_old_chat_not_opened', NULL, 'fb_message_stranger', 'facebook_message_uid', 'desktop', 'in_flight') - 'policy_ids' - 'revisions';
    IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
       OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
       OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
       OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
       OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
       OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
       OR v_p->>'remaining_steps' IS DISTINCT FROM 'continue'
       OR v_p->>'log_template' IS DISTINCT FROM 'Không mở được đoạn chat cũ để gửi tin cho người này'
       OR v_p->>'campaign_note_template' IS DISTINCT FROM 'Không mở được đoạn chat cũ để gửi tin cho người này (FB55).' THEN
      RAISE EXCEPTION 'V685 postflight: chính sách % / % (%) ra %', 'err_fb_messenger_old_chat_not_opened', 'fb_message_stranger', 'in_flight', v_p;
    END IF;
    v_p := public.aka_agent_engine_resolve_policy('err_fb_messenger_old_chat_not_opened', NULL, 'fb_message_stranger', 'facebook_message_uid', 'desktop', 'after_send') - 'policy_ids' - 'revisions';
    IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
       OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
       OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
       OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
       OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
       OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
       OR v_p->>'remaining_steps' IS DISTINCT FROM 'continue'
       OR v_p->>'log_template' IS DISTINCT FROM 'Không mở được đoạn chat cũ để gửi tin cho người này'
       OR v_p->>'campaign_note_template' IS DISTINCT FROM 'Không mở được đoạn chat cũ để gửi tin cho người này (FB55).' THEN
      RAISE EXCEPTION 'V685 postflight: chính sách % / % (%) ra %', 'err_fb_messenger_old_chat_not_opened', 'fb_message_stranger', 'after_send', v_p;
    END IF;
    v_p := public.aka_agent_engine_resolve_policy('err_fb_messenger_pin_required', NULL, 'fb_message_friend', 'facebook_message_friend', 'desktop', 'before_send') - 'policy_ids' - 'revisions';
    IF v_p->>'target_effect' IS DISTINCT FROM 'requeue'
       OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
       OR v_p->>'campaign_effect' IS DISTINCT FROM 'pause'
       OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
       OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
       OR v_p->>'run_effect' IS DISTINCT FROM 'end_unit'
       OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
       OR v_p->>'log_template' IS DISTINCT FROM 'Facebook yêu cầu nhập mã PIN của Messenger'
       OR v_p->>'campaign_note_template' IS DISTINCT FROM 'Facebook yêu cầu nhập mã PIN của Messenger (FB56). Mở tab Trình duyệt của tài khoản, nhập mã PIN của Messenger rồi bấm Tiếp tục chiến dịch.' THEN
      RAISE EXCEPTION 'V685 postflight: chính sách % / % (%) ra %', 'err_fb_messenger_pin_required', 'fb_message_friend', 'before_send', v_p;
    END IF;
    v_p := public.aka_agent_engine_resolve_policy('err_fb_messenger_pin_required', NULL, 'fb_message_friend', 'facebook_message_friend', 'desktop', 'in_flight') - 'policy_ids' - 'revisions';
    IF v_p->>'target_effect' IS DISTINCT FROM 'requeue'
       OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
       OR v_p->>'campaign_effect' IS DISTINCT FROM 'pause'
       OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
       OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
       OR v_p->>'run_effect' IS DISTINCT FROM 'end_unit'
       OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
       OR v_p->>'log_template' IS DISTINCT FROM 'Facebook yêu cầu nhập mã PIN của Messenger'
       OR v_p->>'campaign_note_template' IS DISTINCT FROM 'Facebook yêu cầu nhập mã PIN của Messenger (FB56). Mở tab Trình duyệt của tài khoản, nhập mã PIN của Messenger rồi bấm Tiếp tục chiến dịch.' THEN
      RAISE EXCEPTION 'V685 postflight: chính sách % / % (%) ra %', 'err_fb_messenger_pin_required', 'fb_message_friend', 'in_flight', v_p;
    END IF;
    v_p := public.aka_agent_engine_resolve_policy('err_fb_messenger_pin_required', NULL, 'fb_message_friend', 'facebook_message_friend', 'desktop', 'after_send') - 'policy_ids' - 'revisions';
    IF v_p->>'target_effect' IS DISTINCT FROM 'requeue'
       OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
       OR v_p->>'campaign_effect' IS DISTINCT FROM 'pause'
       OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
       OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
       OR v_p->>'run_effect' IS DISTINCT FROM 'end_unit'
       OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
       OR v_p->>'log_template' IS DISTINCT FROM 'Facebook yêu cầu nhập mã PIN của Messenger'
       OR v_p->>'campaign_note_template' IS DISTINCT FROM 'Facebook yêu cầu nhập mã PIN của Messenger (FB56). Mở tab Trình duyệt của tài khoản, nhập mã PIN của Messenger rồi bấm Tiếp tục chiến dịch.' THEN
      RAISE EXCEPTION 'V685 postflight: chính sách % / % (%) ra %', 'err_fb_messenger_pin_required', 'fb_message_friend', 'after_send', v_p;
    END IF;
    v_p := public.aka_agent_engine_resolve_policy('err_fb_messenger_pin_required', NULL, 'fb_message_stranger', 'facebook_message_uid', 'desktop', 'before_send') - 'policy_ids' - 'revisions';
    IF v_p->>'target_effect' IS DISTINCT FROM 'requeue'
       OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
       OR v_p->>'campaign_effect' IS DISTINCT FROM 'pause'
       OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
       OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
       OR v_p->>'run_effect' IS DISTINCT FROM 'end_unit'
       OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
       OR v_p->>'log_template' IS DISTINCT FROM 'Facebook yêu cầu nhập mã PIN của Messenger'
       OR v_p->>'campaign_note_template' IS DISTINCT FROM 'Facebook yêu cầu nhập mã PIN của Messenger (FB56). Mở tab Trình duyệt của tài khoản, nhập mã PIN của Messenger rồi bấm Tiếp tục chiến dịch.' THEN
      RAISE EXCEPTION 'V685 postflight: chính sách % / % (%) ra %', 'err_fb_messenger_pin_required', 'fb_message_stranger', 'before_send', v_p;
    END IF;
    v_p := public.aka_agent_engine_resolve_policy('err_fb_messenger_pin_required', NULL, 'fb_message_stranger', 'facebook_message_uid', 'desktop', 'in_flight') - 'policy_ids' - 'revisions';
    IF v_p->>'target_effect' IS DISTINCT FROM 'requeue'
       OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
       OR v_p->>'campaign_effect' IS DISTINCT FROM 'pause'
       OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
       OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
       OR v_p->>'run_effect' IS DISTINCT FROM 'end_unit'
       OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
       OR v_p->>'log_template' IS DISTINCT FROM 'Facebook yêu cầu nhập mã PIN của Messenger'
       OR v_p->>'campaign_note_template' IS DISTINCT FROM 'Facebook yêu cầu nhập mã PIN của Messenger (FB56). Mở tab Trình duyệt của tài khoản, nhập mã PIN của Messenger rồi bấm Tiếp tục chiến dịch.' THEN
      RAISE EXCEPTION 'V685 postflight: chính sách % / % (%) ra %', 'err_fb_messenger_pin_required', 'fb_message_stranger', 'in_flight', v_p;
    END IF;
    v_p := public.aka_agent_engine_resolve_policy('err_fb_messenger_pin_required', NULL, 'fb_message_stranger', 'facebook_message_uid', 'desktop', 'after_send') - 'policy_ids' - 'revisions';
    IF v_p->>'target_effect' IS DISTINCT FROM 'requeue'
       OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore'
       OR v_p->>'campaign_effect' IS DISTINCT FROM 'pause'
       OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
       OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
       OR v_p->>'run_effect' IS DISTINCT FROM 'end_unit'
       OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
       OR v_p->>'log_template' IS DISTINCT FROM 'Facebook yêu cầu nhập mã PIN của Messenger'
       OR v_p->>'campaign_note_template' IS DISTINCT FROM 'Facebook yêu cầu nhập mã PIN của Messenger (FB56). Mở tab Trình duyệt của tài khoản, nhập mã PIN của Messenger rồi bấm Tiếp tục chiến dịch.' THEN
      RAISE EXCEPTION 'V685 postflight: chính sách % / % (%) ra %', 'err_fb_messenger_pin_required', 'fb_message_stranger', 'after_send', v_p;
    END IF;
    v_p := public.aka_agent_engine_resolve_policy('err_fb_group_post_upload_failed_while_posting', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions';
    IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
       OR v_p->>'target_streak_effect' IS DISTINCT FROM 'increment'
       OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
       OR v_p->>'quota_effect' IS DISTINCT FROM 'count'
       OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
       OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
       OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
       OR v_p->>'log_template' IS DISTINCT FROM '{message}'
       OR v_p->>'streak_threshold' IS DISTINCT FROM NULL THEN
      RAISE EXCEPTION 'V685 postflight: chính sách % / % (%) ra %', 'err_fb_group_post_upload_failed_while_posting', 'fb_post_group', 'before_send', v_p;
    END IF;
    v_p := public.aka_agent_engine_resolve_policy('err_fb_group_post_upload_failed_while_posting', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions';
    IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
       OR v_p->>'target_streak_effect' IS DISTINCT FROM 'increment'
       OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
       OR v_p->>'quota_effect' IS DISTINCT FROM 'count'
       OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
       OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
       OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
       OR v_p->>'log_template' IS DISTINCT FROM '{message}'
       OR v_p->>'streak_threshold' IS DISTINCT FROM NULL THEN
      RAISE EXCEPTION 'V685 postflight: chính sách % / % (%) ra %', 'err_fb_group_post_upload_failed_while_posting', 'fb_post_group', 'in_flight', v_p;
    END IF;
    v_p := public.aka_agent_engine_resolve_policy('err_fb_group_post_upload_failed_while_posting', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions';
    IF v_p->>'target_effect' IS DISTINCT FROM 'complete'
       OR v_p->>'target_streak_effect' IS DISTINCT FROM 'increment'
       OR v_p->>'campaign_effect' IS DISTINCT FROM 'none'
       OR v_p->>'quota_effect' IS DISTINCT FROM 'count'
       OR v_p->>'detail_status_id' IS DISTINCT FROM '21'
       OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
       OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
       OR v_p->>'log_template' IS DISTINCT FROM '{message}'
       OR v_p->>'streak_threshold' IS DISTINCT FROM NULL THEN
      RAISE EXCEPTION 'V685 postflight: chính sách % / % (%) ra %', 'err_fb_group_post_upload_failed_while_posting', 'fb_post_group', 'after_send', v_p;
    END IF;
  END IF;
  IF to_regprocedure('public.aka_agent_engine_classify_signal(text,text,text,jsonb)') IS NOT NULL THEN

    SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_message_friend', 'before_send', '{"kind":"block","code":"err_fb_messenger_old_chat_not_opened","errorCode":"err_fb_messenger_old_chat_not_opened","message":"Lỗi nhắn tin đến Khách Thử: Không mở được đoạn chat cũ để gửi tin cho người này"}'::jsonb) c;
    IF v_text IS DISTINCT FROM 'err_fb_messenger_old_chat_not_opened' THEN RAISE EXCEPTION 'V685 postflight: tín hiệu % ra %', 'err_fb_messenger_old_chat_not_opened', v_text; END IF;
    SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_message_friend', 'before_send', '{"kind":"block","code":"err_fb_messenger_pin_required","errorCode":"err_fb_messenger_pin_required","message":"Lỗi nhắn tin đến Khách Thử: Facebook yêu cầu nhập mã PIN của Messenger"}'::jsonb) c;
    IF v_text IS DISTINCT FROM 'err_fb_messenger_pin_required' THEN RAISE EXCEPTION 'V685 postflight: tín hiệu % ra %', 'err_fb_messenger_pin_required', v_text; END IF;
    SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_message_stranger', 'before_send', '{"kind":"block","code":"err_fb_messenger_old_chat_not_opened","errorCode":"err_fb_messenger_old_chat_not_opened","message":"Lỗi nhắn tin đến Khách Thử: Không mở được đoạn chat cũ để gửi tin cho người này"}'::jsonb) c;
    IF v_text IS DISTINCT FROM 'err_fb_messenger_old_chat_not_opened' THEN RAISE EXCEPTION 'V685 postflight: tín hiệu % ra %', 'err_fb_messenger_old_chat_not_opened', v_text; END IF;
    SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_message_stranger', 'before_send', '{"kind":"block","code":"err_fb_messenger_pin_required","errorCode":"err_fb_messenger_pin_required","message":"Lỗi nhắn tin đến Khách Thử: Facebook yêu cầu nhập mã PIN của Messenger"}'::jsonb) c;
    IF v_text IS DISTINCT FROM 'err_fb_messenger_pin_required' THEN RAISE EXCEPTION 'V685 postflight: tín hiệu % ra %', 'err_fb_messenger_pin_required', v_text; END IF;
    SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'before_send', '{"kind":"block","code":"err_fb_group_post_upload_failed_while_posting","errorCode":"err_fb_group_post_upload_failed_while_posting","message":"Đăng bài thất bại vào Nhóm A: Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm"}'::jsonb) c;
    IF v_text IS DISTINCT FROM 'err_fb_group_post_upload_failed_while_posting' THEN RAISE EXCEPTION 'V685 postflight: tín hiệu % ra %', 'err_fb_group_post_upload_failed_while_posting', v_text; END IF;
  END IF;
END $post$;

COMMIT;
