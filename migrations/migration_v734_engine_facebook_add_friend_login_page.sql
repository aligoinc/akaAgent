-- V734: engine v2 Facebook, bản "[engine] fb_add_friend" (block 2856, bước kết bạn của workflow 323 / 324): mở trang cá nhân mà Facebook
-- chuyển sang trang xác minh (/checkpoint/…) thì trả err_fb_checkpoint (FB04), trang đăng nhập (/login) thì err_engine_fb_logged_out (FB43) trước khi
-- bấm gì, thay cho FB22 "không thấy nút kết bạn" (câu 20205 của bộ kiểm lỗi, 08/12/2026; Q6). Chính sách FB04 / FB43 có sẵn (V559): data chưa gửi về
-- hàng đợi, tài khoản đổi trạng thái đăng nhập, dừng tài khoản ở lượt, không cộng chuỗi. Chỉ sửa code block engine và md5 đã duyệt của bước 17;
-- bộ cũ (block 39) và sổ chép block không đổi.
-- SINH TỪ scripts/build-v734-sql.cjs (nguồn guard: scripts/fixtures/engine-v2-facebook/v734-live-20261208.json), không sửa tay.
-- Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST). Desktop đọc code block mỗi lượt. Gỡ: rollback_v734_engine_facebook_add_friend_login_page.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v734_%') THEN
      RAISE EXCEPTION 'V734 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF to_regclass('public.auto_engine_block_copies') IS NULL OR to_regclass('public.auto_engine_block_steps') IS NULL THEN
    RAISE EXCEPTION 'V734 cần V556–V560 (sổ chép block, danh mục bước)';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
   WHERE b.id = 2856 AND b.name = '[engine] fb_add_friend' AND c.source_block_id = 39 AND md5(b.code) = 'e8712f551ee23df11353fca29c15525a';
  IF v_n <> 1 THEN RAISE EXCEPTION 'V734: block 2856 không còn đúng bản production (md5 e8712f551ee23df11353fca29c15525a), đọc lại và sinh lại'; END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = 2856;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V734: block 2856 có % dòng danh mục bước (bản đọc có 1), đọc lại', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = 17 AND block_id = 2856 AND commit_level = 1
                   AND send_ops = '[]'::jsonb AND reviewed_code_md5 = 'e8712f551ee23df11353fca29c15525a') THEN
    RAISE EXCEPTION 'V734: dòng danh mục bước 17 của block 2856 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 39 AND md5(code) = 'e8712f551ee23df11353fca29c15525a') THEN
    RAISE EXCEPTION 'V734: block bộ cũ 39 khác bản đã đọc';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_error WHERE error_code IN ('err_fb_checkpoint', 'err_engine_fb_logged_out') AND is_active AND NOT is_delete;
  IF v_n <> 2 THEN RAISE EXCEPTION 'V734: mã err_fb_checkpoint / err_engine_fb_logged_out chưa có hoặc đang tắt trong auto_error (cần V559)'; END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE error_code IN ('err_fb_checkpoint', 'err_engine_fb_logged_out') AND is_active
     AND action_code IS NULL AND campaign_action_id IS NULL AND target_effect = 'requeue' AND run_effect = 'stop_account';
  IF v_n <> 2 THEN RAISE EXCEPTION 'V734: chính sách chung (về hàng đợi, dừng tài khoản) của err_fb_checkpoint / err_engine_fb_logged_out khác bản đã đọc'; END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE error_code IN ('err_fb_checkpoint', 'err_engine_fb_logged_out') AND is_active
     AND (action_code IS NOT NULL OR campaign_action_id IS NOT NULL);
  IF v_n <> 0 THEN RAISE EXCEPTION 'V734: có % chính sách riêng theo thao tác cho err_fb_checkpoint / err_engine_fb_logged_out (bản đọc không có), đọc lại', v_n; END IF;
END $pre$;

UPDATE public.auto_blocks SET code = replace(replace(replace(code, $v734_add_friend$`, xpath)
let stage = 'inspect'
$v734_add_friend$, $v734_add_friend$`, xpath)
// 08/12/2026 (câu 20205 của bộ kiểm lỗi, Q6): mở trang cá nhân mà Facebook chuyển sang trang xác minh / trang đăng nhập thì không có nút kết bạn,
// block cũ trả FB22 nên data bị đóng, tài khoản vẫn "đã đăng nhập" và nhận hết data này tới data khác (29/11: 328 lượt một tài khoản). Trả đúng mã
// trạng thái đăng nhập (FB04 / FB43, chính sách có sẵn: data chưa gửi về hàng đợi, tài khoản đổi trạng thái đăng nhập, dừng tài khoản ở lượt này),
// chưa bấm gì. Mẫu đường dẫn như bộ lập lịch (facebookPageStateSignal). Chỉ ghi đường dẫn (không query) vào kết quả.
const loginPageState = async () => {
  let url = ''
  try { url = String(await page.evaluate('return String(location.href || "")') || '') } catch (e) { return null }
  const path = (/^https?:\/\/(?:[a-z0-9-]+\.)*facebook\.com(\/[^?#]*)?/i.exec(url) || [])[1] || ''
  const state = /^\/(checkpoint|challenge|two_step_verification|two_factor|recover|confirmemail)(\/|$)/.test(path)
    ? { reason: 'checkpoint', errorCode: 'err_fb_checkpoint', message: 'Facebook yêu cầu xác minh tài khoản (checkpoint)' }
    : /^\/login(?:\.php|\/|$)/.test(path)
      ? { reason: 'logged_out', errorCode: 'err_engine_fb_logged_out', message: 'Tài khoản Facebook đã bị đăng xuất' }
      : null
  if (!state) return null
  helpers.log('⚠️ ' + state.message)
  return {
    ok: false, clicked: false, outcome: state.reason, errorCode: state.errorCode, error: state.message,
    actionResult: {
      actionCode: 'fb_add_friend', statusCode: 'campaign_detail_error', errorCode: state.errorCode,
      inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: state.message,
      data: { reason: state.reason, path: path.slice(0, 120), source: 'fb_add_friend' }
    }
  }
}
let stage = 'inspect'
$v734_add_friend$), $v734_add_friend$  if (signal.aborted) return cancelled()
  const add = await helpers.element('fb_add_friend_button')
$v734_add_friend$, $v734_add_friend$  if (signal.aborted) return cancelled()
  const atStart = await loginPageState()
  if (atStart) return atStart
  const add = await helpers.element('fb_add_friend_button')
$v734_add_friend$), $v734_add_friend$  if (!await exists(add)) {
    return { ok: false, clicked: false, outcome: 'unavailable',
$v734_add_friend$, $v734_add_friend$  if (!await exists(add)) {
    const afterWait = await loginPageState()
    if (afterWait) return afterWait
    return { ok: false, clicked: false, outcome: 'unavailable',
$v734_add_friend$), updated_at = now()
 WHERE id = 2856 AND md5(code) = 'e8712f551ee23df11353fca29c15525a';

UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '472c2019dd3392c5797841157d5ed7ef', updated_at = now()
 WHERE id = 17 AND block_id = 2856 AND reviewed_code_md5 = 'e8712f551ee23df11353fca29c15525a';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2856 AND md5(code) = '472c2019dd3392c5797841157d5ed7ef') THEN
    RAISE EXCEPTION 'V734 postflight: code block 2856 không phải bản mới (md5 472c2019dd3392c5797841157d5ed7ef)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2856 AND reviewed_code_md5 IS DISTINCT FROM '472c2019dd3392c5797841157d5ed7ef') THEN
    RAISE EXCEPTION 'V734 postflight: danh mục bước của block 2856 chưa theo md5 mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 39 AND md5(code) = 'e8712f551ee23df11353fca29c15525a') THEN
    RAISE EXCEPTION 'V734 postflight: block bộ cũ 39 đã đổi (V734 không được đụng bộ cũ)';
  END IF;
END $post$;

COMMIT;
