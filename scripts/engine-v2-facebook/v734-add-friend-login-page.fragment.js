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
