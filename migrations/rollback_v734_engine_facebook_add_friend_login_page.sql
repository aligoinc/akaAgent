-- Gỡ V734: trả bản "[engine] fb_add_friend" (block 2856) và md5 đã duyệt của bước 17 về bản trước V734 (md5 e8712f551ee23df11353fca29c15525a). Chỉ
-- chạy khi block đang đúng bản V734 (đã ai sửa sau V734 thì dừng, không ghi đè). Bộ cũ không đổi. SINH TỪ scripts/build-v734-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2856 AND md5(code) = '472c2019dd3392c5797841157d5ed7ef') THEN
    RAISE EXCEPTION 'Gỡ V734: block 2856 không phải bản V734 (md5 472c2019dd3392c5797841157d5ed7ef), không ghi đè';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = replace(replace(replace(code, $v734_add_friend$  if (!await exists(add)) {
    const afterWait = await loginPageState()
    if (afterWait) return afterWait
    return { ok: false, clicked: false, outcome: 'unavailable',
$v734_add_friend$, $v734_add_friend$  if (!await exists(add)) {
    return { ok: false, clicked: false, outcome: 'unavailable',
$v734_add_friend$), $v734_add_friend$  if (signal.aborted) return cancelled()
  const atStart = await loginPageState()
  if (atStart) return atStart
  const add = await helpers.element('fb_add_friend_button')
$v734_add_friend$, $v734_add_friend$  if (signal.aborted) return cancelled()
  const add = await helpers.element('fb_add_friend_button')
$v734_add_friend$), $v734_add_friend$`, xpath)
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
$v734_add_friend$, $v734_add_friend$`, xpath)
let stage = 'inspect'
$v734_add_friend$), updated_at = now()
 WHERE id = 2856 AND md5(code) = '472c2019dd3392c5797841157d5ed7ef';

UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = 'e8712f551ee23df11353fca29c15525a', updated_at = now()
 WHERE id = 17 AND block_id = 2856 AND reviewed_code_md5 = '472c2019dd3392c5797841157d5ed7ef';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2856 AND md5(code) = 'e8712f551ee23df11353fca29c15525a') THEN
    RAISE EXCEPTION 'Gỡ V734 postflight: block 2856 chưa về bản trước V734';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2856 AND reviewed_code_md5 IS DISTINCT FROM 'e8712f551ee23df11353fca29c15525a') THEN
    RAISE EXCEPTION 'Gỡ V734 postflight: danh mục bước của block 2856 chưa về md5 cũ';
  END IF;
END $post$;

COMMIT;
